"""Monitoring engine: scheduling without duplicates, safe claiming, lease recovery, real execution."""
import asyncio
from datetime import datetime, timedelta, timezone

from sqlalchemy import func, select, update

from app.core.database import SessionLocal
from app.models import Monitor, MonitorResult, ScheduledJob
from app.workers import runner
from tests.conftest import make_user, make_workspace


def H(ws):  # noqa: N802
    return {"X-Workspace-Id": ws}


def test_scheduler_claims_and_runs_without_browser(client, mock_api):
    make_user(client)
    ws = make_workspace(client)
    c = client.post("/api/v1/clients", json={"name": "C"}, headers=H(ws)).json()["data"]["id"]
    p = client.post("/api/v1/projects", json={"client_id": c, "name": "P"}, headers=H(ws)).json()["data"]["id"]
    mid = client.post("/api/v1/monitors", json={"name": "Sched", "project_id": p, "url": f"{mock_api}/users/1"}, headers=H(ws)).json()["data"]["id"]
    client.cookies.clear()  # the user "closes the browser"

    db = SessionLocal()
    # Only consider this monitor: push others into the future so the test is deterministic.
    db.execute(update(Monitor).where(Monitor.id != mid).values(next_check_at=datetime.now(timezone.utc) + timedelta(days=1)))
    db.execute(update(ScheduledJob).values(status="done"))
    db.commit()

    assert runner.schedule_due_checks() == 1
    assert runner.schedule_due_checks() == 0  # no duplicate job while one is queued
    jobs = runner.claim_jobs(10)
    assert len(jobs) == 1
    assert runner.claim_jobs(10) == []  # already claimed

    # simulate a crashed worker: lease expires, job is recovered and re-queued
    db.execute(update(ScheduledJob).where(ScheduledJob.id == jobs[0][0]).values(lease_expires_at=datetime.now(timezone.utc) - timedelta(seconds=1)))
    db.commit()
    runner.schedule_due_checks()
    jobs = runner.claim_jobs(10)
    assert len(jobs) == 1

    asyncio.run(runner.execute_job(*jobs[0]))
    db.expire_all()
    job = db.get(ScheduledJob, jobs[0][0])
    assert job.status == "done"
    n = db.execute(select(func.count()).select_from(MonitorResult).where(MonitorResult.monitor_id == mid)).scalar_one()
    assert n == 1
    m = db.get(Monitor, mid)
    assert m.status == "operational" and m.next_check_at > datetime.now(timezone.utc) + timedelta(seconds=200)
    db.close()


def test_notification_loop_claims_with_own_session():
    # Regression: the dispatcher loop must open its own DB session when claiming deliveries.
    assert isinstance(runner._claim_deliveries(), list)
