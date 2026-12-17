"""Roles, invitations, client-scoped access, plan limits, credential secrecy, billing webhooks."""
import json
import time

from tests.conftest import latest_email, make_user, make_workspace, token_from


def H(ws):  # noqa: N802
    return {"X-Workspace-Id": ws}


def setup_ws(client, mock_api):
    owner = make_user(client, "Owner One")
    ws = make_workspace(client)
    c1 = client.post("/api/v1/clients", json={"name": "Client A"}, headers=H(ws)).json()["data"]["id"]
    c2 = client.post("/api/v1/clients", json={"name": "Client B"}, headers=H(ws)).json()["data"]["id"]
    p1 = client.post("/api/v1/projects", json={"client_id": c1, "name": "API"}, headers=H(ws)).json()["data"]["id"]
    return owner, ws, c1, c2, p1


def test_free_plan_limits_enforced_on_backend(client, mock_api):
    _, ws, c1, _, p1 = setup_ws(client, mock_api)
    for i in range(3):
        r = client.post("/api/v1/monitors", json={"name": f"M{i}", "project_id": p1, "url": f"{mock_api}/users/1"}, headers=H(ws))
        assert r.status_code == 201, r.text
    r = client.post("/api/v1/monitors", json={"name": "M4", "project_id": p1, "url": f"{mock_api}/users/1"}, headers=H(ws))
    assert r.status_code == 402 and r.json()["error"]["code"] == "MONITORS_LIMIT_REACHED"
    # 1-minute checks are not in the free plan
    mid = client.get("/api/v1/monitors", headers=H(ws)).json()["data"][0]["id"]
    r = client.patch(f"/api/v1/monitors/{mid}", json={"interval_seconds": 60}, headers=H(ws))
    assert r.status_code == 402 and r.json()["error"]["code"] == "INTERVAL_NOT_IN_PLAN"
    # JSON schema and webhooks are paid features
    r = client.patch(f"/api/v1/monitors/{mid}", json={"json_schema": {"type": "object"}}, headers=H(ws))
    assert r.status_code == 402
    r = client.post("/api/v1/notification-channels", json={"kind": "webhook", "name": "Hook", "url": "https://example.com/h"}, headers=H(ws))
    assert r.status_code == 402
    # bulk actions cannot bypass limits / permissions
    r = client.post("/api/v1/monitors/bulk", json={"ids": [mid], "action": "pause"}, headers=H(ws))
    assert r.status_code == 200
    usage = client.get(f"/api/v1/workspaces/{ws}/usage", headers=H(ws)).json()["data"]
    assert usage["usage"]["monitors"] == 3 and usage["limits"]["monitors"] == 3


def test_blocked_destinations_rejected_at_creation(client, mock_api):
    _, ws, _, _, p1 = setup_ws(client, mock_api)
    for url in ("http://169.254.169.254/latest", "http://localhost:8000/", "http://10.0.0.5/", "ftp://example.com/x"):
        r = client.post("/api/v1/monitors", json={"name": "bad", "project_id": p1, "url": url}, headers=H(ws))
        assert r.status_code in (400, 422), (url, r.text)
        if r.status_code == 400:
            assert r.json()["error"]["code"] == "BLOCKED_DESTINATION"


def test_credentials_are_encrypted_and_never_returned(client, mock_api):
    _, ws, _, _, p1 = setup_ws(client, mock_api)
    r = client.post(
        "/api/v1/monitors",
        json={"name": "Auth", "project_id": p1, "url": f"{mock_api}/auth-check", "auth": {"type": "bearer", "token": "s3cret-token"}},
        headers=H(ws),
    )
    assert r.status_code == 201, r.text
    m = r.json()["data"]
    assert "s3cret-token" not in json.dumps(m)
    assert m["auth"]["configured"] and m["auth"]["hint"].startswith("Bearer s3c")
    # the check uses the decrypted secret
    assert client.post(f"/api/v1/monitors/{m['id']}/run-now", headers=H(ws)).json()["data"]["outcome"] == "up"
    # editing other fields keeps the stored secret without the browser ever seeing it
    r = client.patch(f"/api/v1/monitors/{m['id']}", json={"name": "Auth 2", "auth": {"type": "bearer"}}, headers=H(ws))
    assert r.status_code == 200 and "s3cret-token" not in r.text
    assert client.post(f"/api/v1/monitors/{m['id']}/run-now", headers=H(ws)).json()["data"]["outcome"] == "up"
    from sqlalchemy import text

    from app.core.database import SessionLocal

    db = SessionLocal()
    raw = db.execute(text("SELECT encrypted_payload FROM monitor_auth_credentials")).scalars().all()
    db.close()
    assert raw and all("s3cret" not in x for x in raw)
    # plaintext Authorization headers are refused
    r = client.post("/api/v1/monitors", json={"name": "x", "project_id": p1, "url": f"{mock_api}/users/1",
                    "headers": [{"name": "Authorization", "value": "Bearer abc"}]}, headers=H(ws))
    assert r.status_code == 422


def test_roles_invitations_and_client_scoping(client, mock_api):
    owner, ws, c1, c2, p1 = setup_ws(client, mock_api)
    # upgrade so the team has seats
    r = client.post("/api/v1/billing/checkout", json={"plan_code": "agency"}, headers=H(ws))
    client.post(f"/api/v1/billing/sandbox/checkout/{r.json()['data']['checkout_id']}/complete", json={"outcome": "success"}, headers=H(ws))
    client.post("/api/v1/monitors", json={"name": "A-mon", "project_id": p1, "url": f"{mock_api}/users/1"}, headers=H(ws))

    member_email = f"member_{int(time.time()*1000)}@agencymail.io"
    r = client.post(f"/api/v1/workspaces/{ws}/invitations", json={"email": member_email, "role": "member"}, headers=H(ws))
    assert r.status_code == 201, r.text
    invite_token = token_from(latest_email(member_email, "invited"))
    # owner cannot be granted by an invitation through the API schema
    assert client.post(f"/api/v1/workspaces/{ws}/invitations", json={"email": "x@agencymail.io", "role": "owner"}, headers=H(ws)).status_code == 422

    # new user accepts
    client.cookies.clear()
    r = client.post("/api/v1/auth/signup", json={"full_name": "Mem Ber", "email": member_email, "password": "Str0ngPassword!"})
    vt = token_from(latest_email(member_email, "Verify"))
    client.post("/api/v1/auth/verify-email", json={"token": vt})
    assert client.post(f"/api/v1/invitations/{invite_token}/accept").status_code == 200

    # member can read but cannot manage
    assert client.get("/api/v1/clients", headers=H(ws)).json()["meta"]["total"] == 2
    assert client.post("/api/v1/clients", json={"name": "Nope"}, headers=H(ws)).status_code == 403
    # member cannot escalate themselves
    members = client.get(f"/api/v1/workspaces/{ws}/members", headers=H(ws)).json()["data"]["members"]
    me = next(m for m in members if m["email"] == member_email)
    assert client.patch(f"/api/v1/workspaces/{ws}/members/{me['id']}", json={"role": "owner"}, headers=H(ws)).status_code == 403

    # owner restricts the member to Client B only
    client.cookies.clear()
    client.post("/api/v1/auth/login", json={"email": owner["email"], "password": "Str0ngPassword!"})
    r = client.patch(f"/api/v1/workspaces/{ws}/members/{me['id']}", json={"all_clients": False, "client_ids": [c2]}, headers=H(ws))
    assert r.status_code == 200, r.text
    client.cookies.clear()
    client.post("/api/v1/auth/login", json={"email": member_email, "password": "Str0ngPassword!"})
    names = [c["name"] for c in client.get("/api/v1/clients", headers=H(ws)).json()["data"]]
    assert names == ["Client B"]
    assert client.get(f"/api/v1/clients/{c1}", headers=H(ws)).status_code == 404
    assert client.get("/api/v1/monitors", headers=H(ws)).json()["meta"]["total"] == 0
    assert client.get("/api/v1/search?q=A-mon", headers=H(ws)).json()["data"] == []


def test_payment_webhook_signature_and_idempotency(client, mock_api):
    from app.core.security import sign_payload

    _, ws, *_ = setup_ws(client, mock_api)
    evt = {"id": "evt_test_1", "type": "checkout.completed", "data": {"workspace_id": ws, "plan_code": "developer",
           "billing_cycle": "monthly", "amount": 49900, "subscription_id": "sub_1"}}
    raw = json.dumps(evt).encode()
    # browser-style "success redirect" or forged webhook does nothing
    r = client.post("/api/v1/billing/webhooks/provider", content=raw, headers={"X-Provider-Signature": "t=1,v1=deadbeef"})
    assert r.status_code == 400
    assert client.get("/api/v1/billing/subscription", headers=H(ws)).json()["data"]["effective_plan"] == "free"
    sig = sign_payload("whsec_test", int(time.time()), raw)
    r = client.post("/api/v1/billing/webhooks/provider", content=raw, headers={"X-Provider-Signature": sig})
    assert r.status_code == 200 and r.json()["data"]["duplicate"] is False
    r = client.post("/api/v1/billing/webhooks/provider", content=raw, headers={"X-Provider-Signature": sig})
    assert r.json()["data"]["duplicate"] is True
    sub = client.get("/api/v1/billing/subscription", headers=H(ws)).json()["data"]
    assert sub["effective_plan"] == "developer"
    assert len(client.get("/api/v1/billing/invoices", headers=H(ws)).json()["data"]) == 1
    # payment failure -> past_due with grace (still developer), cancellation -> free
    r = client.post("/api/v1/billing/sandbox/simulate", json={"event": "invoice.payment_failed"}, headers=H(ws))
    assert r.json()["data"]["subscription"]["status"] == "past_due"
    assert r.json()["data"]["subscription"]["effective_plan"] == "developer"
    r = client.post("/api/v1/billing/sandbox/simulate", json={"event": "subscription.canceled"}, headers=H(ws))
    assert r.json()["data"]["subscription"]["effective_plan"] == "free"


def test_baseline_requires_explicit_approval(client, mock_api):
    from tests.conftest import MockState

    _, ws, _, _, p1 = setup_ws(client, mock_api)
    r = client.post("/api/v1/billing/checkout", json={"plan_code": "developer"}, headers=H(ws))
    client.post(f"/api/v1/billing/sandbox/checkout/{r.json()['data']['checkout_id']}/complete", json={"outcome": "success"}, headers=H(ws))
    m = client.post("/api/v1/monitors", json={"name": "Users", "project_id": p1, "url": f"{mock_api}/users/1", "change_policy": "warn"},
                    headers=H(ws)).json()["data"]
    client.post(f"/api/v1/monitors/{m['id']}/run-now", headers=H(ws))
    r = client.post(f"/api/v1/monitors/{m['id']}/update-baseline", json={}, headers=H(ws))
    assert r.status_code == 400 and r.json()["error"]["code"] == "CONFIRMATION_REQUIRED"
    r = client.post(f"/api/v1/monitors/{m['id']}/update-baseline", json={"confirm": True}, headers=H(ws))
    assert r.status_code == 200, r.text
    MockState.mode = "changed"
    res = client.post(f"/api/v1/monitors/{m['id']}/run-now", headers=H(ws)).json()["data"]
    assert res["outcome"] == "degraded" and res["change_severity"] == "breaking"
    paths = {(c["kind"], c["path"]) for c in res["changes"]}
    assert ("removed", "userId") in paths and ("added", "id") in paths
    # baseline was NOT silently replaced
    cmp_ = client.post(f"/api/v1/monitors/{m['id']}/compare-baseline", json={}, headers=H(ws)).json()["data"]
    assert cmp_["severity"] == "breaking"
