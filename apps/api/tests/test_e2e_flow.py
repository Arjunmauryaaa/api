"""Acceptance journey (blueprint Part 26.5), run against real PostgreSQL and a real HTTP target.

signup → verify → workspace → client → project → monitor → successful check → API fails →
incident opened → email delivered → API recovers → incident resolved → report → share link →
unauthorised users blocked.
"""
import asyncio
import uuid

from sqlalchemy import select

from tests.conftest import MockState, latest_email, make_user, make_workspace


def H(ws):  # noqa: N802
    return {"X-Workspace-Id": ws}


def deliver_pending():
    """Run the notification dispatcher once (what the worker does every 2s)."""
    from app.core.database import SessionLocal
    from app.models import NotificationDelivery
    from app.services.notifications import claim_due_deliveries, deliver

    db = SessionLocal()
    try:
        for did in claim_due_deliveries(db):
            d = db.get(NotificationDelivery, did)
            asyncio.run(deliver(db, d))
            db.commit()
    finally:
        db.close()


def sandbox_upgrade(client, ws, plan="agency"):
    r = client.post("/api/v1/billing/checkout", json={"plan_code": plan}, headers=H(ws))
    assert r.status_code == 201, r.text
    cid = r.json()["data"]["checkout_id"]
    r = client.post(f"/api/v1/billing/sandbox/checkout/{cid}/complete", json={"outcome": "success"}, headers=H(ws))
    assert r.status_code == 200, r.text
    assert r.json()["data"]["subscription"]["effective_plan"] == plan


def test_full_acceptance_journey(client, mock_api):
    # 1-2. signup, verify, workspace
    owner = make_user(client, "Asha Rao")
    me = client.get("/api/v1/auth/me").json()["data"]
    assert me["email_verified"] and me["email"] == owner["email"]
    ws = make_workspace(client, "Northwind Digital")

    # 3-4. client + project
    r = client.post("/api/v1/clients", json={"name": "Acme Retail", "website": "https://acme.example"}, headers=H(ws))
    assert r.status_code == 201, r.text
    client_id = r.json()["data"]["id"]
    r = client.post("/api/v1/projects", json={"client_id": client_id, "name": "Storefront API", "environment": "production"}, headers=H(ws))
    assert r.status_code == 201, r.text
    project_id = r.json()["data"]["id"]

    # wizard step 6: test request before saving
    r = client.post("/api/v1/monitors/test", json={"url": f"{mock_api}/users/1",
                    "assertions": [{"path": "userId", "operator": "type", "expected": "integer"}]}, headers=H(ws))
    assert r.status_code == 200, r.text
    assert r.json()["data"]["validation_passed"] is True

    # 5. monitor with an assertion
    r = client.post(
        "/api/v1/monitors",
        json={
            "name": "Users API",
            "project_id": project_id,
            "url": f"{mock_api}/users/1",
            "interval_seconds": 300,
            "failure_threshold": 2,
            "assertions": [{"path": "userId", "operator": "exists"}, {"path": "email", "operator": "is_email"}],
        },
        headers=H(ws),
    )
    assert r.status_code == 201, r.text
    mon = r.json()["data"]
    assert mon["status"] == "pending" and len(mon["assertions"]) == 2

    # 6-7. a successful check appears in the dashboard
    r = client.post(f"/api/v1/monitors/{mon['id']}/run-now", headers=H(ws))
    assert r.status_code == 200, r.text
    assert r.json()["data"]["outcome"] == "up"
    ov = client.get("/api/v1/overview", headers=H(ws)).json()["data"]
    assert ov["counts"]["monitors"] == 1 and ov["counts"]["operational"] == 1
    assert ov["uptime_pct"] == 100.0 and ov["total_checks"] == 1

    # 8-9. API fails; first failure is unconfirmed, second opens one incident
    MockState.mode = "fail500"
    r = client.post(f"/api/v1/monitors/{mon['id']}/run-now", headers=H(ws)).json()["data"]
    assert r["outcome"] == "down" and "Expected a 2xx status, got 500" in r["failures"][0]["message"]
    assert client.get("/api/v1/incidents?status=active", headers=H(ws)).json()["meta"]["total"] == 0
    client.post(f"/api/v1/monitors/{mon['id']}/run-now", headers=H(ws))
    inc = client.get("/api/v1/incidents?status=active", headers=H(ws)).json()
    assert inc["meta"]["total"] == 1
    incident_id = inc["data"][0]["id"]
    # deduplication: a third failure updates the same incident
    client.post(f"/api/v1/monitors/{mon['id']}/run-now", headers=H(ws))
    inc = client.get("/api/v1/incidents?status=active", headers=H(ws)).json()
    assert inc["meta"]["total"] == 1 and inc["data"][0]["failure_count"] >= 3
    assert client.get(f"/api/v1/monitors/{mon['id']}", headers=H(ws)).json()["data"]["status"] == "down"

    # 10. email notification delivered
    deliver_pending()
    body = latest_email(owner["email"], "[Down] Users API")
    assert "Expected a 2xx status, got 500" in body

    # 11-12. recovery resolves the incident and notifies
    MockState.mode = "ok"
    client.post(f"/api/v1/monitors/{mon['id']}/run-now", headers=H(ws))
    detail = client.get(f"/api/v1/incidents/{incident_id}", headers=H(ws)).json()["data"]
    assert detail["status"] == "resolved" and detail["duration_seconds"] >= 0
    kinds = [t["kind"] for t in detail["timeline"]]
    assert "opened" in kinds and "resolved" in kinds
    deliver_pending()
    assert "has recovered" in latest_email(owner["email"], "[Recovered]")

    # 13. reports need a paid feature: free plan is refused, then upgrade via verified webhook
    r = client.post("/api/v1/reports", json={"kind": "client", "client_id": client_id}, headers=H(ws))
    assert r.status_code == 402 and r.json()["error"]["code"] == "FEATURE_NOT_IN_PLAN"
    sandbox_upgrade(client, ws, "agency")
    r = client.post("/api/v1/reports", json={"kind": "client", "client_id": client_id}, headers=H(ws))
    assert r.status_code == 201, r.text
    rep = r.json()["data"]
    s = rep["data"]["summary"]
    assert s["monitors"] == 1 and s["incidents"] == 1 and s["total_checks"] == 5 and s["uptime_pct"] == 40.0
    pdf = client.get(f"/api/v1/reports/{rep['id']}/pdf", headers=H(ws))
    assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF"

    # 14. read-only share link works without auth and exposes no URLs/credentials
    r = client.post(f"/api/v1/reports/{rep['id']}/share", json={"expires_in_days": 7}, headers=H(ws))
    assert r.status_code == 201, r.text
    share = r.json()["data"]
    token = share["url"].rsplit("/", 1)[1]
    client.cookies.clear()
    pub = client.get(f"/api/v1/public/reports/{token}")
    assert pub.status_code == 200
    assert mock_api not in pub.text and "userId" not in pub.text
    assert client.get(f"/api/v1/public/reports/{token}/pdf").content[:4] == b"%PDF"

    # 15. unauthorised users cannot access the workspace
    assert client.get("/api/v1/clients", headers=H(ws)).status_code == 401
    make_user(client, "Mallory")
    for path in ("/api/v1/clients", f"/api/v1/monitors/{mon['id']}", f"/api/v1/incidents/{incident_id}", f"/api/v1/reports/{rep['id']}"):
        assert client.get(path, headers=H(ws)).status_code == 404, path
    other_ws = make_workspace(client, "Mallory Co")
    # changing the id inside another workspace context must not leak data
    assert client.get(f"/api/v1/monitors/{mon['id']}", headers=H(other_ws)).status_code == 404
    assert client.patch(f"/api/v1/clients/{client_id}", json={"name": "pwned"}, headers=H(other_ws)).status_code == 404

    # revoked share link stops working
    from app.core.database import SessionLocal
    from app.models import ReportShare

    db = SessionLocal()
    share_id = db.execute(select(ReportShare.id).where(ReportShare.workspace_id == uuid.UUID(ws))).scalars().first()
    db.close()
    # log back in as owner to revoke
    _lr = client.post("/api/v1/auth/login", json={"email": owner["email"], "password": "Str0ngPassword!"}); print("LOGIN", _lr.status_code, _lr.text[:300])
    assert client.delete(f"/api/v1/report-shares/{share_id}", headers=H(ws)).status_code == 200
    client.cookies.clear()
    assert client.get(f"/api/v1/public/reports/{token}").status_code == 404


def test_unverified_user_is_blocked(client):
    r = client.post("/api/v1/auth/signup", json={"full_name": "New", "email": "new_unverified@agencymail.io", "password": "Str0ngPassword!"})
    assert r.status_code == 200
    r = client.post("/api/v1/workspaces", json={"name": "X Agency"})
    assert r.status_code == 403 and r.json()["error"]["code"] == "EMAIL_NOT_VERIFIED"
    assert client.get("/api/v1/auth/me").status_code == 200


def test_signup_validation_and_login_errors(client):
    r = client.post("/api/v1/auth/signup", json={"full_name": "A", "email": "weak@agencymail.io", "password": "short"})
    assert r.status_code == 422 and r.json()["error"]["code"] == "VALIDATION_ERROR"
    r = client.post("/api/v1/auth/login", json={"email": "nobody@agencymail.io", "password": "Whatever123"})
    assert r.status_code == 401 and r.json()["error"]["code"] == "INVALID_CREDENTIALS"


def test_password_reset_flow(client):
    u = make_user(client)
    client.cookies.clear()
    assert client.post("/api/v1/auth/forgot-password", json={"email": u["email"]}).status_code == 200
    from tests.conftest import token_from

    tok = token_from(latest_email(u["email"], "Reset"))
    assert client.post("/api/v1/auth/reset-password", json={"token": tok, "password": "N3wPassword!!"}).status_code == 200
    assert client.post("/api/v1/auth/reset-password", json={"token": tok, "password": "N3wPassword!!"}).status_code == 400
    assert client.post("/api/v1/auth/login", json={"email": u["email"], "password": "N3wPassword!!"}).status_code == 200
