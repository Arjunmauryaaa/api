"""Monitoring engine process: scheduler + check workers + notification dispatcher + retention.

Runs independently of the web API and of any browser session:

    python -m app.workers.runner            # all roles in one process (default)
    python -m app.workers.runner --role scheduler
    python -m app.workers.runner --role checks --concurrency 20
    python -m app.workers.runner --role notifications

Job safety: jobs are claimed with FOR UPDATE SKIP LOCKED and a lease. A partial unique index
guarantees at most one queued/running job per monitor. Expired leases are recovered.
"""
from __future__ import annotations

import argparse
import asyncio
import logging
import os
import socket
import uuid
from datetime import datetime, timedelta, timezone

from sqlalchemy import delete, select, text
from sqlalchemy.dialects.postgresql import insert

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.logging import setup_logging
from app.models import AppMeta, Monitor, MonitorResult, NotificationDelivery, ScheduledJob, WorkerHeartbeat, Workspace
from app.services.check_runner import run_check
from app.services.entitlements import entitlements
from app.services.notifications import claim_due_deliveries, deliver
from app.services.rollups import delete_before as delete_rollups_before

log = logging.getLogger("app.worker")
WORKER_ID = f"{socket.gethostname()}-{os.getpid()}-{uuid.uuid4().hex[:6]}"


def utc() -> datetime:
    return datetime.now(timezone.utc)


def heartbeat(role: str, processed: int = 0) -> None:
    db = SessionLocal()
    try:
        stmt = insert(WorkerHeartbeat).values(
            worker_id=f"{WORKER_ID}:{role}", role=role, last_seen=utc(), started_at=utc(), jobs_processed=processed,
            region=get_settings().check_region,
        )
        stmt = stmt.on_conflict_do_update(
            index_elements=["worker_id"],
            set_={"last_seen": utc(), "jobs_processed": WorkerHeartbeat.jobs_processed + processed},
        )
        db.execute(stmt)
        db.commit()
    finally:
        db.close()


# ---------------------------------------------------------------- scheduler
def schedule_due_checks() -> int:
    """Create one queued job per due monitor. Duplicate jobs are prevented by uq_jobs_active_monitor."""
    db = SessionLocal()
    try:
        res = db.execute(
            text(
                """
                INSERT INTO scheduled_jobs (id, workspace_id, monitor_id, kind, run_at, status, attempts, created_at, region)
                SELECT gen_random_uuid(), m.workspace_id, m.id, 'check', COALESCE(m.next_check_at, now()), 'queued', 0, now(),
                       CASE WHEN m.confirm_pending_result_id IS NOT NULL THEN m.confirm_region END
                FROM monitors m
                WHERE m.is_paused = false AND m.archived_at IS NULL AND m.setup_state = 'ready'
                  AND (m.next_check_at IS NULL OR m.next_check_at <= now())
                  AND (m.allow_writes OR m.method NOT IN ('POST', 'PUT', 'PATCH', 'DELETE'))
                ON CONFLICT DO NOTHING
                """
            )
        )
        # A failure re-check routed to another check location that went quiet: let any worker run it.
        db.execute(
            text(
                """
                UPDATE scheduled_jobs SET region = NULL
                WHERE status = 'queued' AND region IS NOT NULL AND run_at < now() - interval '60 seconds'
                """
            )
        )
        # Recover jobs whose worker died (lease expired).
        db.execute(
            text(
                """
                UPDATE scheduled_jobs SET status = CASE WHEN attempts >= 3 THEN 'failed' ELSE 'queued' END,
                       locked_by = NULL, lease_expires_at = NULL,
                       error = COALESCE(error, 'lease expired'),
                       finished_at = CASE WHEN attempts >= 3 THEN now() ELSE NULL END
                WHERE status = 'running' AND lease_expires_at < now()
                """
            )
        )
        db.commit()
        return res.rowcount or 0
    finally:
        db.close()


def agency_tick() -> None:
    """Repeat alerts for unacknowledged incidents, status-page subscriber emails, scheduled client reports."""
    from app.services import report_schedules, reminders, status_pages

    for name, fn in (("reminders", reminders.enqueue_reminders), ("status emails", status_pages.notify_subscribers),
                     ("scheduled reports", report_schedules.run_due)):
        db = SessionLocal()
        try:
            n = fn(db)
            if n:
                log.info("Agency tick: %s -> %s", name, n)
        except Exception:  # noqa: BLE001
            db.rollback()
            log.exception("Agency tick step %s failed", name)
        finally:
            db.close()


def cleanup_and_retention() -> None:
    db = SessionLocal()
    try:
        db.execute(delete(ScheduledJob).where(ScheduledJob.status.in_(("done", "failed")), ScheduledJob.created_at < utc() - timedelta(days=1)))
        db.execute(text("DELETE FROM import_sessions WHERE expires_at < now()"))  # parsed API imports live 2h
        db.execute(
            delete(NotificationDelivery).where(
                NotificationDelivery.status == "sent", NotificationDelivery.created_at < utc() - timedelta(days=90)
            )
        )
        meta = db.get(AppMeta, "retention_last_run")
        if meta and datetime.fromisoformat(meta.value) > utc() - timedelta(hours=1):
            db.commit()
            return
        for ws_id in db.execute(select(Workspace.id)).scalars():
            days = entitlements(db, ws_id)["limits"]["history_days"]
            db.execute(
                delete(MonitorResult).where(
                    MonitorResult.workspace_id == ws_id, MonitorResult.checked_at < utc() - timedelta(days=days)
                )
            )
            delete_rollups_before(db, ws_id, utc() - timedelta(days=days))
        if meta:
            meta.value = utc().isoformat()
            meta.updated_at = utc()
        else:
            db.add(AppMeta(key="retention_last_run", value=utc().isoformat()))
        db.commit()
        # account / workspace deletions: hard purge once the grace window has passed
        from app.modules.account import purge_deleted

        purged = purge_deleted(db)
        if any(purged.values()):
            log.info("Purged deleted data: %s", purged)
        log.info("Retention pass complete")
    finally:
        db.close()


async def scheduler_loop(stop: asyncio.Event) -> None:
    s = get_settings()
    tick = 0
    while not stop.is_set():
        try:
            n = await asyncio.to_thread(schedule_due_checks)
            if n:
                log.info("Scheduled %s check job(s)", n)
            if tick % 20 == 0:
                await asyncio.to_thread(heartbeat, "scheduler")
            if tick % 200 == 0:
                await asyncio.to_thread(cleanup_and_retention)
            if tick % 10 == 5:  # ~every 30s: reminders, status-page emails, scheduled client reports
                await asyncio.to_thread(agency_tick)
        except Exception:  # noqa: BLE001
            log.exception("Scheduler tick failed")
        tick += 1
        try:
            await asyncio.wait_for(stop.wait(), timeout=s.scheduler_tick_seconds)
        except asyncio.TimeoutError:
            pass


# ---------------------------------------------------------------- check workers
def claim_jobs(limit: int) -> list[tuple[uuid.UUID, uuid.UUID]]:
    s = get_settings()
    db = SessionLocal()
    try:
        rows = db.execute(
            text(
                """
                UPDATE scheduled_jobs SET status='running', locked_by=:w,
                       lease_expires_at = now() + make_interval(secs => :lease), attempts = attempts + 1
                WHERE id IN (
                    SELECT id FROM scheduled_jobs
                    WHERE status='queued' AND run_at <= now() AND (region IS NULL OR region = :region)
                    ORDER BY run_at LIMIT :n FOR UPDATE SKIP LOCKED
                )
                RETURNING id, monitor_id
                """
            ),
            {"w": WORKER_ID, "lease": s.job_lease_seconds, "n": limit, "region": s.check_region},
        ).all()
        db.commit()
        return [(r[0], r[1]) for r in rows]
    finally:
        db.close()


def finish_job(job_id: uuid.UUID, monitor_id: uuid.UUID, error: str | None) -> None:
    db = SessionLocal()
    try:
        job = db.get(ScheduledJob, job_id)
        if job:
            job.status = "failed" if error else "done"
            job.error = error
            job.finished_at = utc()
        if error:
            m = db.get(Monitor, monitor_id)
            if m:  # avoid a hot loop on a monitor whose check keeps crashing
                m.next_check_at = utc() + timedelta(seconds=max(60, m.interval_seconds))
        db.commit()
    finally:
        db.close()


async def execute_job(job_id: uuid.UUID, monitor_id: uuid.UUID) -> None:
    db = SessionLocal()
    error = None
    try:
        await run_check(db, monitor_id, trigger="scheduled")
    except Exception as exc:  # noqa: BLE001
        db.rollback()
        error = f"{exc.__class__.__name__}: {exc}"[:500]
        log.exception("Check for monitor %s failed", monitor_id)
    finally:
        db.close()
    await asyncio.to_thread(finish_job, job_id, monitor_id, error)


async def checks_loop(stop: asyncio.Event, concurrency: int) -> None:
    running: set[asyncio.Task] = set()
    processed = 0
    tick = 0
    while not stop.is_set():
        try:
            free = concurrency - len(running)
            if free > 0:
                jobs = await asyncio.to_thread(claim_jobs, free)
                for job_id, monitor_id in jobs:
                    t = asyncio.create_task(execute_job(job_id, monitor_id))
                    running.add(t)
                    t.add_done_callback(running.discard)
                processed += len(jobs)
            if tick % 20 == 0:
                await asyncio.to_thread(heartbeat, "checks", processed)
                processed = 0
        except Exception:  # noqa: BLE001
            log.exception("Check loop iteration failed")
        tick += 1
        try:
            await asyncio.wait_for(stop.wait(), timeout=1.0)
        except asyncio.TimeoutError:
            pass
    if running:
        await asyncio.gather(*running, return_exceptions=True)


# ---------------------------------------------------------------- notifications
def _claim_deliveries() -> list[uuid.UUID]:
    db = SessionLocal()
    try:
        return claim_due_deliveries(db)
    finally:
        db.close()


async def notifications_loop(stop: asyncio.Event) -> None:
    tick = 0
    while not stop.is_set():
        try:
            ids = await asyncio.to_thread(_claim_deliveries)
            for did in ids:
                db = SessionLocal()
                try:
                    d = db.get(NotificationDelivery, did)
                    if d and d.status == "pending":
                        await deliver(db, d)
                        db.commit()
                except Exception:  # noqa: BLE001
                    db.rollback()
                    log.exception("Delivery %s crashed", did)
                finally:
                    db.close()
            if tick % 20 == 0:
                await asyncio.to_thread(heartbeat, "notifications", len(ids))
        except Exception:  # noqa: BLE001
            log.exception("Notification loop iteration failed")
        tick += 1
        try:
            await asyncio.wait_for(stop.wait(), timeout=2.0)
        except asyncio.TimeoutError:
            pass


async def main(role: str, concurrency: int) -> None:
    stop = asyncio.Event()
    log.info("Worker %s starting (role=%s, concurrency=%s, check location=%s)", WORKER_ID, role, concurrency,
             get_settings().check_region)
    tasks = []
    if role in ("all", "scheduler"):
        tasks.append(scheduler_loop(stop))
    if role in ("all", "checks"):
        tasks.append(checks_loop(stop, concurrency))
    if role in ("all", "notifications"):
        tasks.append(notifications_loop(stop))
    try:
        await asyncio.gather(*tasks)
    except (KeyboardInterrupt, asyncio.CancelledError):
        stop.set()


if __name__ == "__main__":
    setup_logging()
    from app.core.observability import init_sentry

    init_sentry("worker")
    parser = argparse.ArgumentParser()
    parser.add_argument("--role", default="all", choices=["all", "scheduler", "checks", "notifications"])
    parser.add_argument("--concurrency", type=int, default=get_settings().worker_concurrency)
    args = parser.parse_args()
    try:
        asyncio.run(main(args.role, args.concurrency))
    except KeyboardInterrupt:
        pass
