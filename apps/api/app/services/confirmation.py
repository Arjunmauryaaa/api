"""No false alarms: re-check a failure before it can open an incident or send an alert.

The first failed check of a streak is recorded as `confirmation="pending"` and never alerts. The
re-check runs from another check location when a worker there is healthy (it claims the job by
region), otherwise locally after a short delay with a fresh connection (every probe opens a new
connection). Then:

- re-check fails  -> both results are "confirmed" (from <region>); the incident engine may open an incident
- re-check passes -> the first result is "flaky", the re-check is "recovered"; the monitor's flaky count grows

Monitors with `confirm_failures = False` skip this and alert on `failure_threshold` raw failures.
"""
from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import Incident, Monitor, MonitorResult, WorkerHeartbeat

HEALTHY_SECONDS = 90  # check workers heartbeat every ~20 s
ACTIVE = ("open", "acknowledged", "investigating")


@dataclass
class Confirmation:
    hold: bool = False  # the failure is not confirmed yet: no incident, no alert
    note: str | None = None  # e.g. "confirmed from eu-west (a second check location)"
    recheck_at: datetime | None = None


def healthy_regions(db: Session) -> list[str]:
    """Check locations with a check worker seen recently."""
    since = func.now() - timedelta(seconds=HEALTHY_SECONDS)
    rows = db.execute(
        select(WorkerHeartbeat.region)
        .where(WorkerHeartbeat.role.in_(("checks", "all")), WorkerHeartbeat.last_seen > since)
        .group_by(WorkerHeartbeat.region)
        .order_by(func.max(WorkerHeartbeat.last_seen).desc())
    ).scalars()
    return [r for r in rows if r]


def pick_other_region(db: Session, own: str) -> str | None:
    return next((r for r in healthy_regions(db) if r != own), None)


def _pending_is_fresh(m: Monitor, now: datetime) -> bool:
    if m.confirm_pending_result_id is None or m.confirm_pending_at is None:
        return False
    # a lost re-check (e.g. the other location went away) must not hang forever
    return m.confirm_pending_at > now - timedelta(seconds=max(900, 3 * m.interval_seconds))


def _clear(m: Monitor) -> None:
    m.confirm_pending_result_id = None
    m.confirm_pending_at = None
    m.confirm_region = None


def prepare(db: Session, monitor: Monitor, result: MonitorResult, now: datetime) -> Confirmation:
    """Decide how this result takes part in failure confirmation. Caller holds the monitor row lock."""
    s = get_settings()
    region = result.region
    failing = result.outcome == "down" or (result.outcome == "degraded" and monitor.degraded_creates_incident)

    if _pending_is_fresh(monitor, now):
        # this run is the re-check of an earlier failure
        orig = db.get(MonitorResult, monitor.confirm_pending_result_id)
        _clear(monitor)
        if result.trigger == "scheduled":
            result.trigger = "confirm"
        elsewhere = orig is not None and orig.region != region
        result.confirmation_region = region
        if orig is not None:
            orig.confirmation_region = region
        if failing:
            result.confirmation = "confirmed"
            if orig is not None:
                orig.confirmation = "confirmed"
            how = "a second check location" if elsewhere else "a fresh connection after a short wait"
            return Confirmation(note=f"confirmed from {region} ({how})")
        result.confirmation = "recovered"
        if orig is not None:
            orig.confirmation = "flaky"
        monitor.flaky_count = (monitor.flaky_count or 0) + 1
        monitor.last_flaky_at = now
        return Confirmation()

    if monitor.confirm_pending_result_id is not None:
        _clear(monitor)  # stale

    if not (failing and monitor.confirm_failures and monitor.consecutive_failures == 0):
        return Confirmation()
    open_incident = db.execute(
        select(Incident.id).where(Incident.monitor_id == monitor.id, Incident.status.in_(ACTIVE))
    ).first()
    if open_incident:
        return Confirmation()  # already confirmed and alerted

    other = pick_other_region(db, region)
    result.confirmation = "pending"
    monitor.confirm_pending_result_id = result.id
    monitor.confirm_pending_at = now
    monitor.confirm_region = other or region
    delay = 0 if other else min(s.confirm_delay_seconds, monitor.interval_seconds)
    return Confirmation(hold=True, recheck_at=now + timedelta(seconds=delay))


def flaky_summary(db: Session, monitor: Monitor, days: int = 7) -> dict:
    """How often the first try failed but the re-check passed, recently."""
    since = func.now() - timedelta(days=days)
    n = db.execute(
        select(func.count()).select_from(MonitorResult).where(
            MonitorResult.monitor_id == monitor.id, MonitorResult.confirmation == "flaky", MonitorResult.checked_at > since
        )
    ).scalar_one()
    return {
        "flaky": n > 0,
        "recent_count": int(n),
        "days": days,
        "total_count": monitor.flaky_count or 0,
        "last_flaky_at": monitor.last_flaky_at.isoformat() if monitor.last_flaky_at else None,
    }


def locations_summary(db: Session, monitor: Monitor) -> dict:
    """Check locations that actually checked this monitor in the last 24 hours (never claims more)."""
    since = func.now() - timedelta(hours=24)
    regions = sorted(
        r for r in db.execute(
            select(MonitorResult.region).where(MonitorResult.monitor_id == monitor.id, MonitorResult.checked_at > since)
            .group_by(MonitorResult.region)
        ).scalars() if r
    )
    if not regions:
        regions = [get_settings().check_region]
    return {"count": len(regions), "regions": regions, "available": healthy_regions(db)}
