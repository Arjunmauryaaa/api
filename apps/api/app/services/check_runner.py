"""Executes one monitor check end to end: probe → validate → record → incidents → schedule."""
from __future__ import annotations

import base64
import logging
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlencode, urlsplit, urlunsplit

import httpx
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import decrypt_json
from app.models import (
    Monitor,
    MonitorAssertion,
    MonitorBaseline,
    MonitorCredential,
    MonitorResponseSample,
    MonitorResult,
    Workspace,
)
from app.services import confirmation
from app.services.dependencies import CATALOG as DEPENDENCY_CATALOG
from app.services.dependencies import read_status, third_party_diagnosis
from app.services.diagnosis import from_probe as diagnose_probe
from app.services.entitlements import has_feature
from app.services.http_probe import ProbeRequest, ProbeResult, probe
from app.services.incident_engine import apply_result
from app.services.response_validator import Expectations, evaluate
from app.services.rollups import record as record_rollup
from app.services.write_safety import WRITE_NOTE, writes_allowed

log = logging.getLogger("app.checks")


def build_url(url: str, params: list[dict[str, str]]) -> str:
    pairs = [(p["name"], p.get("value", "")) for p in params or [] if p.get("name")]
    if not pairs:
        return url
    parts = urlsplit(url)
    q = parts.query + ("&" if parts.query else "") + urlencode(pairs)
    return urlunsplit((parts.scheme, parts.netloc, parts.path, q, parts.fragment))


def auth_headers(auth_type: str, secret: dict[str, Any] | None) -> dict[str, str]:
    if not secret or auth_type == "none":
        return {}
    if auth_type == "bearer":
        return {"Authorization": f"Bearer {secret.get('token', '')}"}
    if auth_type == "basic":
        raw = f"{secret.get('username', '')}:{secret.get('password', '')}".encode()
        return {"Authorization": "Basic " + base64.b64encode(raw).decode()}
    if auth_type == "api_key":
        return {secret.get("header_name") or "X-API-Key": secret.get("api_key", "")}
    return {}


def build_probe_request(
    *,
    url: str,
    method: str,
    headers: list[dict[str, str]],
    query_params: list[dict[str, str]],
    body: str | None,
    body_content_type: str | None,
    timeout_ms: int,
    auth_type: str,
    secret: dict[str, Any] | None,
) -> ProbeRequest:
    hdrs = {h["name"]: h.get("value", "") for h in headers or [] if h.get("name")}
    hdrs.update(auth_headers(auth_type, secret))
    payload = None
    if body and method not in ("GET", "HEAD"):
        payload = body.encode()
        if body_content_type and not any(k.lower() == "content-type" for k in hdrs):
            hdrs["Content-Type"] = body_content_type
    return ProbeRequest(url=build_url(url, query_params), method=method, headers=hdrs, body=payload, timeout_ms=timeout_ms)


def expectations_for(db: Session, monitor: Monitor) -> Expectations:
    assertions = [
        {"source": a.source, "path": a.path, "operator": a.operator, "expected": a.expected}
        for a in db.execute(
            select(MonitorAssertion)
            .where(MonitorAssertion.monitor_id == monitor.id, MonitorAssertion.enabled.is_(True))
            .order_by(MonitorAssertion.position)
        ).scalars()
    ]
    baseline = None
    if monitor.baseline_enabled and has_feature(db, monitor.workspace_id, "response_comparison"):
        b = db.execute(
            select(MonitorBaseline).where(MonitorBaseline.monitor_id == monitor.id, MonitorBaseline.is_active.is_(True))
        ).scalar_one_or_none()
        baseline = b.shape if b else None
    schema = monitor.json_schema if has_feature(db, monitor.workspace_id, "schema_validation") else None
    return Expectations(
        expected_statuses=list(monitor.expected_statuses or []),
        expected_content_type=monitor.expected_content_type,
        max_response_ms=monitor.max_response_ms,
        json_schema=schema,
        assertions=assertions,
        baseline_shape=baseline,
        change_policy=monitor.change_policy,
    )


def load_secret(db: Session, monitor: Monitor) -> dict[str, Any] | None:
    if monitor.auth_type == "none":
        return None
    cred = db.execute(select(MonitorCredential).where(MonitorCredential.monitor_id == monitor.id)).scalar_one_or_none()
    return decrypt_json(cred.encrypted_payload) if cred else None


async def run_check(
    db: Session,
    monitor_id: uuid.UUID,
    trigger: str = "scheduled",
    transport: httpx.AsyncBaseTransport | None = None,
) -> MonitorResult | None:
    s = get_settings()
    monitor = db.get(Monitor, monitor_id)
    if monitor is None or monitor.archived_at is not None:
        return None
    if monitor.is_paused and trigger == "scheduled":
        return None
    if getattr(monitor, "setup_state", "ready") != "ready":
        return None  # waiting for credentials: never probed
    if not writes_allowed(monitor):
        # a write request (POST/PUT/PATCH/DELETE) without an explicit confirmation never runs: park it
        monitor.is_paused, monitor.status, monitor.next_check_at = True, "paused", None
        monitor.confirm_pending_result_id = None
        monitor.setup_note = monitor.setup_note or WRITE_NOTE
        db.commit()
        log.warning("refused unconfirmed write check for monitor %s (%s)", monitor.id, monitor.method)
        return None
    fields = {
        "url": monitor.url,
        "method": monitor.method,
        "headers": monitor.headers,
        "query_params": monitor.query_params,
        "body": monitor.body,
        "body_content_type": monitor.body_content_type,
        "timeout_ms": monitor.timeout_ms,
        "auth_type": monitor.auth_type,
    }
    secret = load_secret(db, monitor)
    step_enc = getattr(monitor, "setup_step_encrypted", None)
    exp = expectations_for(db, monitor)
    db.commit()  # release any snapshot before the network call; no locks are held during the probe

    step_error = None
    step_info: dict[str, Any] = {}
    if step_enc:
        # imported request chaining: e.g. sign in first, inject the fresh token into this check only
        from app.services.setup_step import inject, run_setup_step

        step_values, step_error = await run_setup_step(step_enc, transport, step_info)
        if step_values:
            fields, secret = inject(fields, secret, step_values)
    req = build_probe_request(**fields, secret=secret)
    if step_error:
        res: ProbeResult = ProbeResult(ok=False, error_type="setup_failed", error_message=step_error)
    else:
        res = await probe(req, transport=transport)
    ev = evaluate(
        transport_ok=res.ok,
        error_type=res.error_type,
        error_message=res.error_message,
        status_code=res.status_code,
        latency_ms=res.latency_ms,
        headers=res.headers,
        body=res.body,
        truncated=res.truncated,
        exp=exp,
    )

    dep_diag = None
    dep_entry = DEPENDENCY_CATALOG.get(getattr(monitor, "dependency_key", None) or "")
    if dep_entry and res.ok and res.status_code and 200 <= res.status_code < 300:
        # a third-party service: its own status page decides (working / slow / down)
        st = read_status(dep_entry["format"], res.body)
        if st is not None:
            ev.outcome = st.outcome
            ev.reason = None if st.outcome == "up" else f"{dep_entry['name']} reports: {st.description}"
            ev.failures = [] if st.outcome == "up" else [{"rule": "provider_status", "message": ev.reason}]
            ev.validation_passed = st.outcome == "up"
            dep_diag = None if st.outcome == "up" else third_party_diagnosis(dep_entry, st)

    # ---- record + incident state under a row lock on the monitor
    monitor = db.execute(select(Monitor).where(Monitor.id == monitor_id).with_for_update()).scalar_one_or_none()
    if monitor is None or monitor.archived_at is not None:
        db.rollback()
        return None
    now = datetime.now(timezone.utc)
    ws = db.get(Workspace, monitor.workspace_id)
    keep_body = bool(ws and ws.retain_response_bodies and s.store_response_excerpt)
    diagnosis = None
    if dep_diag is not None:
        diagnosis = dep_diag
    elif ev.outcome != "up":
        try:
            # Error answers (>= 400) are shown masked as evidence even without body retention: they are the
            # API's own error message. Successful bodies follow the workspace's retention setting.
            diagnosis = diagnose_probe(
                res, ev, monitor=monitor, setup_step=step_info if step_error else None,
                include_body=keep_body or (res.status_code or 0) >= 400, timeout_ms=fields["timeout_ms"],
                url=fields["url"],
            )
        except Exception:  # noqa: BLE001 - a diagnosis bug must never break checks
            log.exception("diagnosis failed for monitor %s", monitor.id)
    result = MonitorResult(
        workspace_id=monitor.workspace_id,
        monitor_id=monitor.id,
        client_id=monitor.client_id,
        project_id=monitor.project_id,
        checked_at=now,
        trigger=trigger,
        outcome=ev.outcome,
        status_code=res.status_code,
        latency_ms=res.latency_ms if res.ok else None,
        dns_ms=res.dns_ms,
        connect_ms=res.connect_ms,
        tls_ms=res.tls_ms,
        ttfb_ms=res.ttfb_ms,
        response_bytes=res.response_bytes,
        error_type=res.error_type,
        error_message=res.error_message,
        validation_passed=ev.validation_passed,
        failures=ev.failures,
        change_severity=ev.change_severity,
        changes=ev.changes[:100],
        region=s.check_region,
        diagnosis=diagnosis,
    )
    db.add(result)
    db.flush()
    record_rollup(db, result, monitor.max_response_ms)  # hourly analytics rollup, same transaction

    if res.ok:
        excerpt = None
        if keep_body and res.body:
            excerpt = res.body[: s.response_excerpt_bytes].decode("utf-8", errors="replace")
        safe_headers = {
            k: v
            for k, v in res.headers.items()
            if k in ("content-type", "content-length", "cache-control", "server", "date", "etag", "x-request-id", "retry-after")
        }
        db.add(
            MonitorResponseSample(
                workspace_id=monitor.workspace_id,
                monitor_id=monitor.id,
                result_id=result.id,
                captured_at=now,
                content_type=res.content_type,
                headers=safe_headers,
                body_excerpt=excerpt,
                shape=ev.shape,
                truncated=bool(res.body and len(res.body) > s.response_excerpt_bytes),
            )
        )

    reason = ev.reason
    conf = confirmation.prepare(db, monitor, result, now)
    new_status = apply_result(db, monitor, result, reason, hold=conf.hold, note=conf.note)
    monitor.status = "paused" if monitor.is_paused else new_status
    monitor.last_checked_at = now
    monitor.last_latency_ms = result.latency_ms
    monitor.last_status_code = res.status_code
    monitor.last_error = reason if ev.outcome != "up" else None
    unconfirmed = ev.outcome == "down" and 0 < monitor.consecutive_failures < monitor.failure_threshold
    if conf.recheck_at is not None and not monitor.is_paused:
        # failure confirmation: re-check soon (another location right away, or locally after a short wait)
        monitor.next_check_at = conf.recheck_at
    elif unconfirmed and not monitor.is_paused:
        # retry policy: confirm the failure quickly instead of waiting a full interval
        monitor.next_check_at = now + timedelta(seconds=min(s.retry_delay_seconds, monitor.interval_seconds))
    elif trigger == "scheduled" or monitor.next_check_at is None:
        monitor.next_check_at = now + timedelta(seconds=monitor.interval_seconds)
    db.commit()
    return result
