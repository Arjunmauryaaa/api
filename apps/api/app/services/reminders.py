"""Repeat alerts ("Still down") for incidents nobody has acknowledged.

An incident that stays `open` (nobody pressed "I'm on it" / Acknowledge, nor marked it investigating)
re-alerts at 30 min, 2 h and 8 h. Acknowledging stops every further reminder for that incident.

Which channels: every email / chat channel that receives `incident.opened` for the monitor, plus any
channel (including signed webhooks) that explicitly subscribes to `incident.reminder`.
"""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models import Incident, Monitor, NotificationDelivery
from app.services.notifications import build_payload, channels_for

REMINDER_AFTER = (timedelta(minutes=30), timedelta(hours=2), timedelta(hours=8))
EVENT = "incident.reminder"


def _utc() -> datetime:
    return datetime.now(timezone.utc)


def due_step(started_at: datetime, now: datetime) -> int:
    """How many reminder thresholds have passed (0 = none yet)."""
    age = now - started_at
    return sum(1 for t in REMINDER_AFTER if age >= t)


def enqueue_reminders(db: Session, now: datetime | None = None) -> int:
    now = now or _utc()
    rows = list(
        db.execute(
            select(Incident).where(
                Incident.status == "open",
                Incident.acknowledged_at.is_(None),
                Incident.started_at <= now - REMINDER_AFTER[0],
                Incident.started_at >= now - timedelta(hours=24),
            )
        ).scalars()
    )
    n = 0
    for inc in rows:
        step = due_step(inc.started_at, now)
        if not step:
            continue
        monitor = db.get(Monitor, inc.monitor_id)
        if monitor is None:
            continue
        chans = {c.id: c for c in channels_for(db, monitor, "incident.opened") if c.kind != "webhook"}
        chans.update({c.id: c for c in channels_for(db, monitor, EVENT) if c.events and EVENT in c.events})
        if not chans:
            continue
        payload = build_payload(db, inc, EVENT)
        payload["open_seconds"] = int((now - inc.started_at).total_seconds())
        payload["reminder"] = step
        for ch in chans.values():
            stmt = (
                insert(NotificationDelivery)
                .values(
                    id=uuid.uuid4(), workspace_id=inc.workspace_id, channel_id=ch.id, incident_id=inc.id, event=EVENT,
                    dedupe_key=f"{inc.id}:{EVENT}:{step}:{ch.id}", payload=payload, status="pending", attempts=0,
                    next_attempt_at=_utc(), created_at=_utc(),
                )
                .on_conflict_do_nothing(index_elements=["dedupe_key"])
            )
            n += db.execute(stmt).rowcount or 0
    db.commit()
    return n
