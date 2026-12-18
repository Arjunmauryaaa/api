"""Write requests never run on a schedule without explicit confirmation (A-01/A-02), plus archived
monitor management (A-08), limit copy (A-20), the free owner channel (A-22) and status consistency (A-14)."""
import asyncio
import uuid

from tests.conftest import make_user, make_workspace
from tests.test_imports import H, _chained_session, _run_all, _ws, org_api  # noqa: F401 (fixture)

WRITES = ("Login", "Create Group", "Create Role", "Update Role", "Delete Role")


def _commit(client, ws, c, d, keys, base, extra=None):
    extra = extra or {}
    body = {"client_id": c, "new_project": {"name": "Org"}, "base_url": base, "interval_seconds": 300,
            "endpoints": [{"key": k, "enabled": True, **extra.get(n, {})} for n, k in keys.items()]}
    r = client.post(f"/api/v1/imports/{d['import_id']}/commit", json=body, headers=H(ws))
    assert r.status_code == 201, r.text
    return r.json()["data"]


def _roles_snapshot(mod):
    return {k: dict(v) for k, v in mod.ORG["roles"].items()}, dict(mod.ORG["groups"])


def test_import_creates_no_active_write_monitors_by_default(client, org_api):
    from app.core.database import SessionLocal
    from app.models import Monitor, ScheduledJob
    from app.services.check_runner import run_check
    from app.workers.runner import schedule_due_checks

    base, mod = org_api
    ws, c = _ws(client, plan="agency")
    d, keys = _chained_session(client, ws, base)
    # the user ran the writes once (not DELETE), exactly like the audit repro
    _run_all(client, ws, d["import_id"], list(keys.values()), [keys[n] for n in WRITES if n != "Delete Role"], base)
    out = _commit(client, ws, c, d, keys, base)
    created = {x["name"]: x for x in out["created"]}
    assert set(WRITES) <= set(created)
    assert any("change data" in n and "paused" in n for n in out["notes"])
    roles, groups = _roles_snapshot(mod)
    db = SessionLocal()
    try:
        for n in WRITES:
            m = db.get(Monitor, uuid.UUID(created[n]["monitor_id"]))
            assert m.is_paused and not m.allow_writes and m.next_check_at is None, n
            assert created[n]["changes_data"] and created[n]["allow_writes"] is False
        schedule_due_checks()
        ids = [uuid.UUID(created[n]["monitor_id"]) for n in WRITES]
        assert db.query(ScheduledJob).filter(ScheduledJob.monitor_id.in_(ids)).count() == 0
        # even if something un-pauses it behind our back, the check runner refuses (and parks it again)
        dm = db.get(Monitor, uuid.UUID(created["Delete Role"]["monitor_id"]))
        dm.is_paused, dm.status, dm.setup_state = False, "pending", "ready"
        db.commit()
        schedule_due_checks()
        assert db.query(ScheduledJob).filter(ScheduledJob.monitor_id == dm.id).count() == 0
        for trig in ("scheduled", "manual", "confirmation"):
            assert asyncio.run(run_check(db, dm.id, trigger=trig)) is None
        db.refresh(dm)
        assert dm.is_paused
    finally:
        db.close()
    assert _roles_snapshot(mod) == (roles, groups)  # nothing was created, changed or deleted
    # resume / run-now / bulk resume all refuse an unconfirmed write monitor
    mid = created["Create Group"]["monitor_id"]
    for r in (client.post(f"/api/v1/monitors/{mid}/resume", headers=H(ws)),
              client.post(f"/api/v1/monitors/{mid}/run-now", headers=H(ws)),
              client.post("/api/v1/monitors/bulk", json={"ids": [mid], "action": "resume"}, headers=H(ws))):
        assert r.status_code == 409 and r.json()["error"]["code"] == "WRITES_NOT_CONFIRMED", r.text


def test_explicit_opt_in_and_delete_needs_its_own_confirmation(client, org_api):
    from app.core.database import SessionLocal
    from app.models import Monitor

    base, mod = org_api
    ws, c = _ws(client, plan="agency")
    d, keys = _chained_session(client, ws, base)
    _run_all(client, ws, d["import_id"], list(keys.values()), [keys[n] for n in WRITES if n != "Delete Role"], base)
    out = _commit(client, ws, c, d, keys, base, {
        "Create Group": {"allow_writes": True},
        "Delete Role": {"allow_writes": True},  # no confirm_delete: still held
    })
    created = {x["name"]: x for x in out["created"]}
    db = SessionLocal()
    try:
        cg = db.get(Monitor, uuid.UUID(created["Create Group"]["monitor_id"]))
        assert cg.allow_writes and not cg.is_paused
        dr = db.get(Monitor, uuid.UUID(created["Delete Role"]["monitor_id"]))
        assert not dr.allow_writes and dr.is_paused
    finally:
        db.close()
    dr_id = created["Delete Role"]["monitor_id"]
    r = client.post(f"/api/v1/monitors/{dr_id}/allow-writes", json={"allow": True}, headers=H(ws))
    assert r.status_code == 400 and r.json()["error"]["code"] == "DELETE_CONFIRM_REQUIRED"
    # the Login monitor is a POST too: turning it on explicitly starts it
    li = created["Login"]["monitor_id"]
    r = client.post(f"/api/v1/monitors/{li}/allow-writes", json={"allow": True}, headers=H(ws))
    assert r.status_code == 200 and r.json()["data"]["allow_writes"] and not r.json()["data"]["is_paused"], r.text
    assert client.post(f"/api/v1/monitors/{li}/run-now", headers=H(ws)).status_code == 200
    # turning it off again pauses it
    r = client.post(f"/api/v1/monitors/{li}/allow-writes", json={"allow": False}, headers=H(ws))
    assert r.json()["data"]["is_paused"] and not r.json()["data"]["allow_writes"]


def test_wizard_write_monitor_needs_confirmation(client, mock_api):
    ws, c = _ws(client, plan="agency")
    p = client.post("/api/v1/projects", json={"name": "Web", "client_id": c}, headers=H(ws)).json()["data"]["id"]
    base = {"project_id": p, "url": f"{mock_api}/users/1", "interval_seconds": 300}
    r = client.post("/api/v1/monitors", json={**base, "name": "Post", "method": "POST"}, headers=H(ws))
    assert r.status_code == 201 and r.json()["data"]["is_paused"] and "changes data" in r.json()["message"]
    r = client.post("/api/v1/monitors", json={**base, "name": "Del", "method": "DELETE", "allow_writes": True}, headers=H(ws))
    assert r.json()["data"]["is_paused"]  # DELETE without confirm_delete stays paused
    r = client.post("/api/v1/monitors", json={**base, "name": "Del2", "method": "DELETE", "allow_writes": True, "confirm_delete": True},
                    headers=H(ws))
    assert not r.json()["data"]["is_paused"] and r.json()["data"]["allow_writes"]
    g = client.post("/api/v1/monitors", json={**base, "name": "Get"}, headers=H(ws)).json()["data"]
    assert not g["is_paused"] and not g["changes_data"]
    # switching a confirmed monitor to another write method revokes the confirmation
    r = client.patch(f"/api/v1/monitors/{g['id']}", json={"method": "PUT"}, headers=H(ws))
    assert r.json()["data"]["is_paused"] and not r.json()["data"]["allow_writes"]


def test_archived_monitors_list_restore_and_purge(client, mock_api):
    make_user(client)
    ws = make_workspace(client, "Archive Agency")
    c = client.post("/api/v1/clients", json={"name": "Acme"}, headers=H(ws)).json()["data"]["id"]
    p = client.post("/api/v1/projects", json={"name": "Web", "client_id": c}, headers=H(ws)).json()["data"]["id"]
    ids = [client.post("/api/v1/monitors", json={"project_id": p, "name": f"M{i}", "url": f"{mock_api}/users/1"},
                       headers=H(ws)).json()["data"]["id"] for i in range(2)]
    for i in ids:
        assert client.delete(f"/api/v1/monitors/{i}", headers=H(ws)).status_code == 200
    lst = client.get("/api/v1/monitors-archived", headers=H(ws)).json()["data"]
    assert {m["id"] for m in lst} == set(ids) and all(m["archived_at"] for m in lst)
    assert {m["id"] for m in client.get("/api/v1/monitors?status=archived", headers=H(ws)).json()["data"]} == set(ids)
    assert client.get("/api/v1/monitors", headers=H(ws)).json()["data"] == []
    r = client.post(f"/api/v1/monitors/{ids[0]}/restore", headers=H(ws))
    assert r.status_code == 200 and r.json()["data"]["is_paused"]
    assert client.get(f"/api/v1/monitors/{ids[0]}", headers=H(ws)).status_code == 200
    # only archived monitors can be purged
    assert client.delete(f"/api/v1/monitors/{ids[0]}/permanent", headers=H(ws)).status_code == 404
    assert client.delete(f"/api/v1/monitors/{ids[1]}/permanent", headers=H(ws)).status_code == 200
    assert client.get("/api/v1/monitors-archived", headers=H(ws)).json()["data"] == []
    assert client.post(f"/api/v1/monitors/{ids[1]}/restore", headers=H(ws)).status_code == 404


def test_report_excludes_archived_monitors(client, mock_api):
    from datetime import datetime, timedelta, timezone

    from app.core.database import SessionLocal
    from app.models import Report
    from app.services.report_generator import build_snapshot

    make_user(client)
    ws = make_workspace(client, "Report Agency")
    c = client.post("/api/v1/clients", json={"name": "Acme"}, headers=H(ws)).json()["data"]["id"]
    p = client.post("/api/v1/projects", json={"name": "Web", "client_id": c}, headers=H(ws)).json()["data"]["id"]
    ids = [client.post("/api/v1/monitors", json={"project_id": p, "name": f"M{i}", "url": f"{mock_api}/users/1"},
                       headers=H(ws)).json()["data"]["id"] for i in range(2)]
    client.delete(f"/api/v1/monitors/{ids[1]}", headers=H(ws))
    now = datetime.now(timezone.utc)
    db = SessionLocal()
    try:
        rep = Report(workspace_id=uuid.UUID(ws), kind="monthly", title="t", period_start=now - timedelta(days=7),
                     period_end=now + timedelta(minutes=1))
        snap = build_snapshot(db, rep)
        assert snap["summary"]["monitors"] == 1
        assert "M1" not in str(snap) and "M0" in str(snap)
    finally:
        db.rollback()
        db.close()


def test_limit_copy_is_pluralised_and_owner_channel_is_free(client):
    from app.services.entitlements import every, plural

    assert plural(1, "team member", "team members") == "1 team member"
    assert plural(3, "client", "clients") == "3 clients"
    assert every(60) == "every minute" and every(300) == "every 5 minutes" and every(3600) == "every hour"
    make_user(client)
    ws = make_workspace(client, "Free Agency")
    sub = client.get("/api/v1/billing/subscription", headers=H(ws))
    if sub.status_code == 200 and "usage" in sub.json()["data"]:
        assert sub.json()["data"]["usage"]["notification_channels"] == 0
    from app.core.database import SessionLocal
    from app.services.entitlements import usage

    db = SessionLocal()
    try:
        assert usage(db, uuid.UUID(ws))["notification_channels"] == 0  # the auto "Owner email" is free
    finally:
        db.close()
    # Free allows 2 more channels on top of the owner email
    for i in range(2):
        r = client.post("/api/v1/notification-channels", json={"kind": "email", "name": f"E{i}", "recipients": [f"a{i}@x.io"]},
                        headers=H(ws))
        assert r.status_code == 201, r.text
    r = client.post("/api/v1/notification-channels", json={"kind": "email", "name": "E3", "recipients": ["b@x.io"]},
                    headers=H(ws))
    assert r.status_code == 402 and "2 notification channels" in r.json()["error"]["message"]


def test_unconfirmed_failure_keeps_status_never_degraded():
    from types import SimpleNamespace

    from app.services import incident_engine

    for prev in ("pending", "operational", "down"):
        m = SimpleNamespace(id=uuid.uuid4(), consecutive_failures=0, consecutive_successes=0, failure_threshold=2,
                            degraded_creates_incident=False, status=prev)
        res = SimpleNamespace(outcome="down", checked_at=None, failures=[{"rule": "status"}], diagnosis=None)
        orig = incident_engine.active_incident
        incident_engine.active_incident = lambda db, mid: None
        try:
            assert incident_engine.apply_result(None, m, res, "Expected HTTP 200, got 404") == prev
        finally:
            incident_engine.active_incident = orig


def test_invite_accept_verifies_the_invited_email(client):
    import time

    from tests.conftest import latest_email, token_from

    _ws_id, _ = _ws(client, plan="agency")
    email = f"inv_{int(time.time() * 1000)}@agencymail.io"
    r = client.post(f"/api/v1/workspaces/{_ws_id}/invitations", json={"email": email, "role": "member"}, headers=H(_ws_id))
    assert r.status_code in (200, 201), r.text
    tok = token_from(latest_email(email, "invited"))
    client.cookies.clear()
    client.post("/api/v1/auth/signup", json={"full_name": "New Member", "email": email, "password": "Str0ngPassword!"})
    assert client.get("/api/v1/auth/me").json()["data"]["email_verified"] is False
    r = client.post(f"/api/v1/invitations/{tok}/accept")
    assert r.status_code == 200, r.text
    me = client.get("/api/v1/auth/me").json()["data"]
    assert me["email_verified"] is True and any(w["id"] == _ws_id for w in me["workspaces"])
