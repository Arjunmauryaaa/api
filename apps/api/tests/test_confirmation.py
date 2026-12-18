"""No false alarms: failures are re-checked (another location when healthy) before an incident opens."""
import asyncio
import json
import uuid
from datetime import datetime, timedelta, timezone

import httpx
from sqlalchemy import delete, select, update

from tests.conftest import MockState, make_user, make_workspace


def H(ws):  # noqa: N802
    return {"X-Workspace-Id": ws}


def _setup(client, mock_api, **monitor):
    make_user(client)
    ws = make_workspace(client)
    c = client.post("/api/v1/clients", json={"name": "Acme"}, headers=H(ws)).json()["data"]["id"]
    p = client.post("/api/v1/projects", json={"client_id": c, "name": "Shop"}, headers=H(ws)).json()["data"]["id"]
    r = client.post("/api/v1/monitors", json={"name": "Users", "project_id": p, "url": f"{mock_api}/users/1", **monitor},
                    headers=H(ws))
    assert r.status_code == 201, r.text
    return ws, c, p, r.json()["data"]["id"]


def _run(mid, transport=None, trigger="scheduled"):
    from app.core.database import SessionLocal
    from app.services.check_runner import run_check

    db = SessionLocal()
    try:
        r = asyncio.run(run_check(db, uuid.UUID(mid), trigger=trigger, transport=transport))
        return {"id": r.id, "outcome": r.outcome, "region": r.region, "confirmation": r.confirmation,
                "trigger": r.trigger, "diagnosis": r.diagnosis}
    finally:
        db.close()


def _db():
    from app.core.database import SessionLocal

    return SessionLocal()


def _active(client, ws):
    return client.get("/api/v1/incidents?status=active", headers=H(ws)).json()["meta"]["total"]


def _clear_heartbeats():
    from app.models import WorkerHeartbeat

    db = _db()
    db.execute(delete(WorkerHeartbeat))
    db.commit()
    db.close()


def test_failure_then_successful_retry_is_flaky_and_opens_nothing(client, mock_api):
    _clear_heartbeats()
    ws, _, _, mid = _setup(client, mock_api)
    assert client.get(f"/api/v1/monitors/{mid}", headers=H(ws)).json()["data"]["confirm_failures"] is True

    MockState.mode = "fail500"
    first = _run(mid)
    assert first["outcome"] == "down" and first["confirmation"] == "pending" and first["region"] == "primary"
    assert _active(client, ws) == 0
    from app.models import Monitor, MonitorResult

    db = _db()
    m = db.get(Monitor, uuid.UUID(mid))
    # no other location is healthy: re-check locally after a short delay
    assert m.confirm_region == "primary" and m.next_check_at > datetime.now(timezone.utc) + timedelta(seconds=10)
    db.close()

    MockState.mode = "ok"
    second = _run(mid)
    assert second["outcome"] == "up" and second["confirmation"] == "recovered" and second["trigger"] == "confirm"
    assert _active(client, ws) == 0
    db = _db()
    assert db.get(MonitorResult, first["id"]).confirmation == "flaky"
    m = db.get(Monitor, uuid.UUID(mid))
    assert m.flaky_count == 1 and m.confirm_pending_result_id is None and m.status == "operational"
    db.close()

    d = client.get(f"/api/v1/monitors/{mid}", headers=H(ws)).json()["data"]
    assert d["flaky"]["flaky"] is True and d["flaky"]["recent_count"] == 1
    assert d["check_locations"]["count"] == 1 and d["check_locations"]["regions"] == ["primary"]
    rows = client.get(f"/api/v1/monitors/{mid}/results", headers=H(ws)).json()["data"]
    assert {r["confirmation"] for r in rows} == {"flaky", "recovered"}
    assert all(r["region"] == "primary" for r in rows)


def test_failure_then_failure_opens_one_confirmed_incident(client, mock_api):
    _clear_heartbeats()
    ws, _, _, mid = _setup(client, mock_api)
    MockState.mode = "fail500"
    assert _run(mid)["confirmation"] == "pending"
    assert _active(client, ws) == 0
    second = _run(mid)
    assert second["confirmation"] == "confirmed"
    inc = client.get("/api/v1/incidents?status=active", headers=H(ws)).json()
    assert inc["meta"]["total"] == 1
    detail = client.get(f"/api/v1/incidents/{inc['data'][0]['id']}", headers=H(ws)).json()["data"]
    opened = next(t for t in detail["timeline"] if t["kind"] == "opened")
    assert "confirmed from primary" in opened["message"]
    # later failures update the same incident without another re-check
    third = _run(mid)
    assert third["confirmation"] is None and _active(client, ws) == 1


def test_confirmation_off_alerts_on_first_failure(client, mock_api):
    _clear_heartbeats()
    ws, _, _, mid = _setup(client, mock_api, confirm_failures=False, failure_threshold=1)
    MockState.mode = "fail500"
    assert _run(mid)["confirmation"] is None
    assert _active(client, ws) == 1


def test_alert_after_n_failed_checks(client, mock_api):
    _clear_heartbeats()
    ws, _, _, mid = _setup(client, mock_api, failure_threshold=3)
    MockState.mode = "fail500"
    _run(mid)
    _run(mid)  # confirmed, but only 2 in a row
    assert _active(client, ws) == 0
    _run(mid)
    assert _active(client, ws) == 1
    r = client.patch(f"/api/v1/monitors/{mid}", json={"confirm_failures": False, "failure_threshold": 2}, headers=H(ws))
    assert r.status_code == 200 and r.json()["data"]["confirm_failures"] is False
    assert r.json()["data"]["failure_threshold"] == 2


def test_recheck_goes_to_another_healthy_location(client, mock_api, monkeypatch):
    from app.core.config import get_settings
    from app.models import Monitor, MonitorResult, ScheduledJob, WorkerHeartbeat
    from app.workers import runner

    _clear_heartbeats()
    ws, _, _, mid = _setup(client, mock_api)
    db = _db()
    now = datetime.now(timezone.utc)
    db.add(WorkerHeartbeat(worker_id="eu-1:checks", role="checks", last_seen=now, started_at=now, region="eu-west"))
    db.add(WorkerHeartbeat(worker_id="old:checks", role="checks", last_seen=now - timedelta(hours=1), started_at=now,
                           region="ap-south"))  # not healthy: never chosen
    db.execute(update(Monitor).where(Monitor.id != uuid.UUID(mid)).values(next_check_at=now + timedelta(days=1)))
    db.execute(update(ScheduledJob).values(status="done"))
    db.commit()

    MockState.mode = "fail500"
    first = _run(mid)
    assert first["confirmation"] == "pending"
    db.expire_all()
    m = db.get(Monitor, uuid.UUID(mid))
    assert m.confirm_region == "eu-west" and m.next_check_at <= datetime.now(timezone.utc)

    # the scheduler routes the re-check to eu-west; a primary worker can't claim it
    assert runner.schedule_due_checks() == 1
    job = db.execute(select(ScheduledJob).where(ScheduledJob.monitor_id == uuid.UUID(mid), ScheduledJob.status == "queued")).scalar_one()
    assert job.region == "eu-west"
    assert runner.claim_jobs(10) == []
    monkeypatch.setenv("CHECK_REGION", "eu-west")
    get_settings.cache_clear()
    try:
        claimed = runner.claim_jobs(10)
        assert [c[1] for c in claimed] == [uuid.UUID(mid)]
        asyncio.run(runner.execute_job(*claimed[0]))
    finally:
        monkeypatch.delenv("CHECK_REGION")
        get_settings.cache_clear()
    db.expire_all()
    rows = list(db.execute(select(MonitorResult).where(MonitorResult.monitor_id == uuid.UUID(mid))
                           .order_by(MonitorResult.checked_at)).scalars())
    assert [r.region for r in rows] == ["primary", "eu-west"]
    assert [r.confirmation for r in rows] == ["confirmed", "confirmed"] and rows[0].confirmation_region == "eu-west"
    db.close()
    inc = client.get("/api/v1/incidents?status=active", headers=H(ws)).json()["data"][0]
    detail = client.get(f"/api/v1/incidents/{inc['id']}", headers=H(ws)).json()["data"]
    assert "confirmed from eu-west (a second check location)" in detail["timeline"][0]["message"] or any(
        "confirmed from eu-west" in t["message"] for t in detail["timeline"])
    d = client.get(f"/api/v1/monitors/{mid}", headers=H(ws)).json()["data"]
    assert d["check_locations"]["count"] == 2
    _clear_heartbeats()


def test_lost_remote_recheck_falls_back_to_any_worker(client, mock_api):
    from app.models import Monitor, ScheduledJob
    from app.workers import runner

    _clear_heartbeats()
    ws, _, _, mid = _setup(client, mock_api)
    db = _db()
    old = datetime.now(timezone.utc) - timedelta(minutes=5)
    db.execute(update(ScheduledJob).values(status="done"))
    db.add(ScheduledJob(workspace_id=db.get(Monitor, uuid.UUID(mid)).workspace_id, monitor_id=uuid.UUID(mid), kind="check",
                        run_at=old, status="queued", region="gone-region"))
    db.commit()
    runner.schedule_due_checks()
    db.expire_all()
    job = db.execute(select(ScheduledJob).where(ScheduledJob.monitor_id == uuid.UUID(mid), ScheduledJob.status == "queued")).scalar_one()
    assert job.region is None
    db.close()


# ---------------------------------------------------------------- third-party dependencies
def _statuspage(indicator: str, description: str):
    def handler(request: httpx.Request) -> httpx.Response:
        data = json.dumps({"page": {"name": "Twilio"}, "status": {"indicator": indicator, "description": description}}).encode()
        return httpx.Response(200, headers={"content-type": "application/json"}, stream=httpx.ByteStream(data))

    return httpx.MockTransport(handler)


def test_dependency_catalog_and_third_party_status(client, mock_api, monkeypatch):
    from app.modules import monitors as monitors_module
    from app.services.dependencies import CATALOG

    async def no_dns(url):
        return None

    monkeypatch.setattr(monitors_module, "_check_destination", no_dns)
    _clear_heartbeats()
    make_user(client)
    ws = make_workspace(client)
    c = client.post("/api/v1/clients", json={"name": "Acme"}, headers=H(ws)).json()["data"]["id"]

    cat = client.get("/api/v1/dependencies/catalog", headers=H(ws)).json()
    assert 25 <= cat["meta"]["total"] <= 40
    assert all(e["verified"] is True and e["url"].startswith("https://") for e in cat["data"])
    assert len({e["key"] for e in cat["data"]}) == len(cat["data"])

    r = client.post("/api/v1/dependencies", json={"key": "twilio", "client_id": c}, headers=H(ws))
    assert r.status_code == 201, r.text
    m = r.json()["data"]
    assert m["kind"] == "dependency" and m["dependency_key"] == "twilio" and m["project_name"] == "Third-party services"
    assert client.post("/api/v1/dependencies", json={"key": "twilio", "client_id": c}, headers=H(ws)).status_code == 409
    assert client.post("/api/v1/dependencies", json={"key": "nope", "client_id": c}, headers=H(ws)).status_code == 400
    watched = next(e for e in client.get("/api/v1/dependencies/catalog", headers=H(ws)).json()["data"] if e["key"] == "twilio")
    assert watched["watched_by"][0]["client_id"] == c

    from app.models import Monitor

    db = _db()
    db.execute(update(Monitor).where(Monitor.id == uuid.UUID(m["id"])).values(url=f"{mock_api}/api/v2/status.json"))
    db.commit()
    db.close()

    up = _run(m["id"], _statuspage("none", "All Systems Operational"))
    assert up["outcome"] == "up", up["diagnosis"]
    assert up["diagnosis"] is None
    slow = _run(m["id"], _statuspage("minor", "Partially Degraded Service"))
    assert slow["outcome"] == "degraded"
    assert slow["diagnosis"]["code"] == "third_party_incident" and slow["diagnosis"]["who"] == "third_party"
    assert slow["diagnosis"]["headline"] == "Twilio reports: Partially Degraded Service"
    down = _run(m["id"], _statuspage("major", "Partial System Outage"))
    assert down["outcome"] == "down" and down["confirmation"] == "pending"
    down2 = _run(m["id"], _statuspage("critical", "Major Outage"))
    assert down2["confirmation"] == "confirmed" and "not yours" in down2["diagnosis"]["explanation"]
    d = client.get(f"/api/v1/monitors/{m['id']}", headers=H(ws)).json()["data"]
    assert d["dependency"]["name"] == CATALOG["twilio"]["name"] and d["status"] == "down"


def test_read_status_formats():
    from app.services.dependencies import read_status

    assert read_status("statuspage", b'{"status":{"indicator":"none","description":"ok"}}').outcome == "up"
    assert read_status("statuspage", b"<html>") is None
    assert read_status("slack", json.dumps({"status": "ok", "active_incidents": []})).outcome == "up"
    s = read_status("slack", json.dumps({"status": "active", "active_incidents": [{"type": "outage", "title": "Messages failing"}]}))
    assert s.outcome == "down" and s.description == "Messages failing"
    g = read_status("gcp_incidents", json.dumps([{"end": "2026-01-01"}, {"severity": "medium", "external_desc": "BigQuery errors"}]))
    assert g.outcome == "degraded" and g.description == "BigQuery errors"
    assert read_status("gcp_incidents", "[]").outcome == "up"
