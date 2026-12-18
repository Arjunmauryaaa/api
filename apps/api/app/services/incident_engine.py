"""Incident detection with confirmation thresholds, deduplication and recovery."""
from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Incident, IncidentEvent, Monitor, MonitorResult
from app.services.diagnosis import same_cause, summary
from app.services.notifications import enqueue_incident_event

ACTIVE = ("open", "acknowledged", "investigating")


def active_incident(db: Session, monitor_id) -> Incident | None:
    return db.execute(
        select(Incident).where(Incident.monitor_id == monitor_id, Incident.status.in_(ACTIVE)).with_for_update()
    ).scalar_one_or_none()


def _event(db: Session, inc: Incident, kind: str, message: str, actor=None, data: dict | None = None) -> None:
    db.add(IncidentEvent(workspace_id=inc.workspace_id, incident_id=inc.id, kind=kind, message=message, actor_user_id=actor,
                         data=data))


def _cause(result: MonitorResult) -> str:
    if result.error_type:
        return result.error_type
    rules = {f.get("rule") for f in result.failures}
    if "status" in rules:
        return "unexpected_status"
    if rules & {"schema", "assertion", "json", "content_type"}:
        return "validation_failed"
    if result.change_severity == "breaking":
        return "breaking_change"
    if result.outcome == "degraded":
        return "degraded"
    return "failure"


def apply_result(db: Session, monitor: Monitor, result: MonitorResult, reason: str | None, *, hold: bool = False,
                 note: str | None = None) -> str:
    """Update counters, monitor status and incident state. Returns the new monitor status.

    Caller must hold a row lock on the monitor (SELECT ... FOR UPDATE). `hold` = the failure awaits its
    confirmation re-check (never opens an incident); `note` (e.g. "confirmed from eu-west") goes in the timeline.
    """
    now = result.checked_at
    diag = getattr(result, "diagnosis", None)
    failing = result.outcome == "down" or (result.outcome == "degraded" and monitor.degraded_creates_incident)
    inc = active_incident(db, monitor.id)

    if failing:
        monitor.consecutive_failures += 1
        monitor.consecutive_successes = 0
        confirmed = monitor.consecutive_failures >= max(1, monitor.failure_threshold) and not hold
        if confirmed:
            if inc is None:
                inc = Incident(
                    workspace_id=monitor.workspace_id,
                    client_id=monitor.client_id,
                    project_id=monitor.project_id,
                    monitor_id=monitor.id,
                    title=f"{monitor.name} is {'down' if result.outcome == 'down' else 'degraded'}",
                    severity="major" if result.outcome == "down" else "minor",
                    cause=_cause(result),
                    started_at=_first_failure_time(db, monitor, now),
                    failure_count=monitor.consecutive_failures,
                    last_failure_reason=reason,
                    failed_rules=result.failures[:20],
                    root_cause=diag,
                    latest_cause=diag,
                )
                db.add(inc)
                db.flush()
                _event(
                    db,
                    inc,
                    "opened",
                    f"Incident opened after {monitor.consecutive_failures} consecutive failed check(s)"
                    f"{f' ({note})' if note else ''}: "
                    f"{diag['headline'] if diag else reason}",
                    data={"cause": summary(diag), "result_id": str(result.id)} if diag else None,
                )
                enqueue_incident_event(db, inc, monitor, "incident.opened")
            else:
                inc.failure_count += 1
                if diag and not same_cause(diag, inc.latest_cause or inc.root_cause):
                    prev = (inc.latest_cause or inc.root_cause or {}).get("headline")
                    _event(db, inc, "cause_changed", f"Cause changed: {diag['headline']}",
                           data={"cause": summary(diag), "previous": prev, "result_id": str(result.id)})
                    inc.latest_cause = diag
                    inc.last_failure_reason = reason
                    inc.failed_rules = result.failures[:20]
                elif diag:
                    inc.latest_cause = diag  # same cause, freshest facts
                if reason and reason != inc.last_failure_reason:
                    _event(db, inc, "failure_changed", f"Failure reason changed: {reason}")
                    inc.last_failure_reason = reason
                    inc.failed_rules = result.failures[:20]
            return "down" if result.outcome == "down" else "degraded"
        # unconfirmed failure: keep the current status while the re-check confirms it. "Degraded" means slow or
        # changed responses only, so the same failure (e.g. a 404) never shows as Degraded on one monitor and
        # Down on another; the detail page shows "awaiting confirmation" meanwhile.
        return monitor.status if monitor.status in ("operational", "pending", "degraded", "down") else "pending"

    # success (up, or degraded that does not create incidents)
    monitor.consecutive_failures = 0
    monitor.consecutive_successes += 1
    if inc is not None:
        inc.status = "resolved"
        inc.resolved_at = now
        inc.duration_seconds = int((now - inc.started_at).total_seconds())
        cause = inc.latest_cause or inc.root_cause
        mins = max(1, round((now - inc.started_at).total_seconds() / 60))
        because = f" It was failing because: {cause['headline']}" if cause else ""
        _event(db, inc, "resolved", f"Monitor recovered after {mins} min; incident resolved automatically.{because}")
        enqueue_incident_event(db, inc, monitor, "incident.resolved")
    return "degraded" if result.outcome == "degraded" else "operational"


def _first_failure_time(db: Session, monitor: Monitor, fallback: datetime) -> datetime:
    """Start the incident at the first failed check of the current failure streak."""
    rows = list(
        db.execute(
            select(MonitorResult.checked_at, MonitorResult.outcome)
            .where(MonitorResult.monitor_id == monitor.id)
            .order_by(MonitorResult.checked_at.desc())
            .limit(max(1, monitor.consecutive_failures))
        )
    )
    first = fallback
    for checked_at, outcome in rows:
        if outcome == "up":
            break
        first = checked_at
    return first or datetime.now(timezone.utc)


def manual_event(db: Session, inc: Incident, kind: str, message: str, actor) -> None:
    _event(db, inc, kind, message, actor)
