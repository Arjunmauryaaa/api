"""Notification fan-out (enqueue) and delivery (dispatcher with retries, signing and logs)."""
from __future__ import annotations

import json
import logging
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import decrypt_json, sign_payload
from app.models import (
    Client,
    Incident,
    Monitor,
    NotificationChannel,
    NotificationDelivery,
    Project,
)
from app.services.http_probe import ProbeRequest, probe
from app.services.mailer import send_email, simple_html

log = logging.getLogger("app.notifications")

WEBHOOK_VERSION = "2026-12-01"
EVENTS = ("incident.opened", "incident.resolved", "incident.updated")
MAX_ATTEMPTS = 6
SIGNATURE_HEADER = "X-Pulseboard-Signature"


def _utc() -> datetime:
    return datetime.now(timezone.utc)


def build_payload(db: Session, incident: Incident, event: str) -> dict[str, Any]:
    monitor = db.get(Monitor, incident.monitor_id)
    client = db.get(Client, incident.client_id)
    project = db.get(Project, incident.project_id)
    return {
        "version": WEBHOOK_VERSION,
        "event": event,
        "incident_id": str(incident.id),
        "monitor_id": str(incident.monitor_id),
        "monitor_name": monitor.name if monitor else None,
        "client_id": str(incident.client_id),
        "client_name": client.name if client else None,
        "project_id": str(incident.project_id),
        "project_name": project.name if project else None,
        "status": "down" if event == "incident.opened" else ("up" if event == "incident.resolved" else incident.status),
        "severity": incident.severity,
        "reason": incident.last_failure_reason,
        "started_at": incident.started_at.isoformat(),
        "resolved_at": incident.resolved_at.isoformat() if incident.resolved_at else None,
        "duration_seconds": incident.duration_seconds,
        "timestamp": _utc().isoformat(),
        "url": f"{get_settings().public_web_url}/app/incidents/{incident.id}",
    }


def channels_for(db: Session, monitor: Monitor, event: str) -> list[NotificationChannel]:
    stmt = select(NotificationChannel).where(
        NotificationChannel.workspace_id == monitor.workspace_id,
        NotificationChannel.enabled.is_(True),
        or_(NotificationChannel.client_id.is_(None), NotificationChannel.client_id == monitor.client_id),
    )
    rows = list(db.execute(stmt).scalars())
    if monitor.notification_channel_ids:
        wanted = {str(x) for x in monitor.notification_channel_ids}
        rows = [c for c in rows if str(c.id) in wanted]
    else:
        rows = [c for c in rows if c.is_default]
    return [c for c in rows if not c.events or event in c.events]


def enqueue_incident_event(db: Session, incident: Incident, monitor: Monitor, event: str) -> int:
    """Create one delivery per channel. The dedupe key makes this idempotent (no notification storms)."""
    payload = build_payload(db, incident, event)
    n = 0
    for ch in channels_for(db, monitor, event):
        stmt = (
            insert(NotificationDelivery)
            .values(
                id=uuid.uuid4(),
                workspace_id=monitor.workspace_id,
                channel_id=ch.id,
                incident_id=incident.id,
                event=event,
                dedupe_key=f"{incident.id}:{event}:{ch.id}",
                payload=payload,
                status="pending",
                attempts=0,
                next_attempt_at=_utc(),
                created_at=_utc(),
            )
            .on_conflict_do_nothing(index_elements=["dedupe_key"])
        )
        n += db.execute(stmt).rowcount or 0
    return n


def enqueue_test(db: Session, channel: NotificationChannel) -> NotificationDelivery:
    payload = {
        "version": WEBHOOK_VERSION,
        "event": "test",
        "message": "This is a test notification. Your channel is configured correctly.",
        "timestamp": _utc().isoformat(),
    }
    d = NotificationDelivery(
        workspace_id=channel.workspace_id,
        channel_id=channel.id,
        event="test",
        dedupe_key=f"test:{channel.id}:{uuid.uuid4()}",
        payload=payload,
    )
    db.add(d)
    db.flush()
    return d


# ---------------------------------------------------------------- delivery
def _email_content(payload: dict[str, Any]) -> tuple[str, str, str]:
    event = payload["event"]
    name = payload.get("monitor_name") or "Monitor"
    client = payload.get("client_name") or ""
    if event == "incident.opened":
        subject = f"[Down] {name}{f' ({client})' if client else ''}"
        lines = [
            f"{name} is failing and an incident has been opened.",
            f"Reason: {payload.get('reason') or 'unknown'}",
            f"Client: {client} · Project: {payload.get('project_name') or ''}",
            f"Started: {payload.get('started_at')}",
        ]
        title = "Incident opened"
    elif event == "incident.resolved":
        subject = f"[Recovered] {name}{f' ({client})' if client else ''}"
        mins = round((payload.get("duration_seconds") or 0) / 60, 1)
        lines = [f"{name} has recovered.", f"Total downtime: {mins} minutes.", f"Resolved: {payload.get('resolved_at')}"]
        title = "Incident resolved"
    elif event == "test":
        subject = "Test notification"
        lines = [payload["message"]]
        title = "Test notification"
    else:
        subject = f"[Update] {name}"
        lines = [f"Incident update: {payload.get('reason') or ''}"]
        title = "Incident update"
    text = "\n".join(lines) + (f"\n\nView: {payload['url']}" if payload.get("url") else "")
    html = simple_html(title, lines, ("View incident", payload["url"]) if payload.get("url") else None)
    return subject, text, html


async def deliver(db: Session, delivery: NotificationDelivery) -> None:
    ch = db.get(NotificationChannel, delivery.channel_id)
    delivery.attempts += 1
    try:
        if ch is None or not ch.enabled:
            raise RuntimeError("Channel was removed or disabled")
        if ch.kind == "email":
            subject, text, html = _email_content(delivery.payload)
            for to in ch.config.get("recipients", []):
                send_email(db, to, subject, text, html, category="alert")
            delivery.response_code = None
        elif ch.kind == "webhook":
            body = json.dumps(delivery.payload, separators=(",", ":")).encode()
            secret = decrypt_json(ch.secret_encrypted)["secret"] if ch.secret_encrypted else ""
            ts = int(time.time())
            res = await probe(
                ProbeRequest(
                    url=ch.config["url"],
                    method="POST",
                    headers={
                        "Content-Type": "application/json",
                        SIGNATURE_HEADER: sign_payload(secret, ts, body),
                        "X-Pulseboard-Event": delivery.payload.get("event", ""),
                        "X-Pulseboard-Delivery": str(delivery.id),
                    },
                    body=body,
                    timeout_ms=10000,
                    max_bytes=16384,
                    follow_redirects=False,
                )
            )
            delivery.response_code = res.status_code
            if not res.ok:
                raise RuntimeError(res.error_message or "Webhook request failed")
            if not (200 <= (res.status_code or 0) < 300):
                raise RuntimeError(f"Webhook endpoint returned HTTP {res.status_code}")
        else:
            raise RuntimeError(f"Unsupported channel kind {ch.kind}")
        delivery.status = "sent"
        delivery.sent_at = _utc()
        delivery.last_error = None
    except Exception as exc:  # noqa: BLE001
        delivery.last_error = str(exc)[:500]
        if delivery.attempts >= MAX_ATTEMPTS:
            delivery.status = "failed"
        else:
            # exponential backoff: 30s, 1m, 2m, 4m, 8m
            delivery.next_attempt_at = _utc() + timedelta(seconds=30 * 2 ** (delivery.attempts - 1))
        log.info("Delivery %s attempt %s failed: %s", delivery.id, delivery.attempts, exc)


def claim_due_deliveries(db: Session, limit: int = 20) -> list[uuid.UUID]:
    """Claim pending deliveries by bumping next_attempt_at (a lease) so parallel dispatchers don't double-send."""
    ids = list(
        db.execute(
            select(NotificationDelivery.id)
            .where(NotificationDelivery.status == "pending", NotificationDelivery.next_attempt_at <= _utc())
            .order_by(NotificationDelivery.next_attempt_at)
            .limit(limit)
            .with_for_update(skip_locked=True)
        ).scalars()
    )
    if ids:
        db.execute(
            update(NotificationDelivery)
            .where(NotificationDelivery.id.in_(ids))
            .values(next_attempt_at=_utc() + timedelta(minutes=2))
        )
    db.commit()
    return ids
