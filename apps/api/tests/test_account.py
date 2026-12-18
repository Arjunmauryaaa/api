"""TOTP two-factor auth, sessions, data export and account/workspace deletion."""
import base64
import json
import time
import uuid
from datetime import datetime, timedelta, timezone

import pytest

from app.core import totp
from tests.conftest import make_user, make_workspace

PW = "Str0ngPassword!"


def H(ws):  # noqa: N802
    return {"X-Workspace-Id": ws}


# ---------------------------------------------------------------- TOTP core
RFC_SECRET = base64.b32encode(b"12345678901234567890").decode()


@pytest.mark.parametrize("t,code8", [(59, "94287082"), (1111111109, "07081804"), (1234567890, "89005924"), (2000000000, "69279037")])
def test_totp_matches_rfc6238_vectors(t, code8):
    assert totp.hotp(RFC_SECRET, t // 30, digits=8) == code8
    assert totp.totp(RFC_SECRET, t) == code8[-6:]


def test_totp_window_and_replay():
    t = 1_700_000_000
    now = totp.totp(RFC_SECRET, t)
    assert totp.verify(RFC_SECRET, now, ts=t) == t // 30
    assert totp.verify(RFC_SECRET, totp.totp(RFC_SECRET, t - 30), ts=t) is not None  # one step of drift
    assert totp.verify(RFC_SECRET, totp.totp(RFC_SECRET, t + 30), ts=t) is not None
    assert totp.verify(RFC_SECRET, totp.totp(RFC_SECRET, t - 90), ts=t) is None  # too old
    assert totp.verify(RFC_SECRET, now, ts=t, last_step=t // 30) is None  # already used
    for bad in ("", "12345", "abcdef", "1234567"):
        assert totp.verify(RFC_SECRET, bad, ts=t) is None
    uri = totp.provisioning_uri(RFC_SECRET, "a@b.co", "Pulseboard")
    assert uri.startswith("otpauth://totp/Pulseboard:a@b.co?") and f"secret={RFC_SECRET}" in uri


def test_recovery_codes_format():
    codes = totp.new_recovery_codes()
    assert len(codes) == 10 and len(set(codes)) == 10
    assert all(len(totp.normalize_recovery_code(c)) == 10 for c in codes)
    assert totp.hash_recovery_code(codes[0].upper()) == totp.hash_recovery_code(codes[0].replace("-", ""))


# ---------------------------------------------------------------- 2FA flow
def _enable_2fa(client):
    r = client.post("/api/v1/account/2fa/setup", json={"password": "wrong-password"})
    assert r.status_code == 400
    r = client.post("/api/v1/account/2fa/setup", json={"password": PW})
    assert r.status_code == 200, r.text
    secret = r.json()["data"]["secret"]
    assert r.json()["data"]["otpauth_uri"].startswith("otpauth://totp/")
    assert client.post("/api/v1/account/2fa/enable", json={"code": "000000" if totp.totp(secret) != "000000" else "111111"}).status_code == 400
    r = client.post("/api/v1/account/2fa/enable", json={"code": totp.totp(secret)})
    assert r.status_code == 200, r.text
    codes = r.json()["data"]["recovery_codes"]
    assert len(codes) == 10
    return secret, codes


def _wait_next_step():
    time.sleep(30 - time.time() % 30 + 0.2)


def test_two_factor_enable_login_disable(client):
    from sqlalchemy import select

    from app.core.database import SessionLocal
    from app.models import User, UserRecoveryCode

    user = make_user(client)
    secret, codes = _enable_2fa(client)
    me = client.get("/api/v1/auth/me").json()["data"]
    assert me["two_factor_enabled"] is True
    # stored encrypted; recovery codes stored hashed
    db = SessionLocal()
    u = db.execute(select(User).where(User.email == user["email"])).scalar_one()
    assert secret not in (u.totp_secret_encrypted or "")
    hashes = list(db.execute(select(UserRecoveryCode.code_hash).where(UserRecoveryCode.user_id == u.id)).scalars())
    assert len(hashes) == 10 and not any(c in hashes for c in codes)
    db.close()

    # login: password alone gives no session, only a challenge
    client.cookies.clear()
    r = client.post("/api/v1/auth/login", json={"email": user["email"], "password": PW})
    assert r.status_code == 200 and r.json()["data"]["two_factor_required"] is True
    assert "pb_session" not in r.cookies
    assert client.get("/api/v1/auth/me").status_code == 401
    challenge = r.json()["data"]["challenge"]
    r = client.post("/api/v1/auth/login/2fa", json={"challenge": challenge, "code": "123456" if totp.totp(secret) != "123456" else "654321"})
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_CODE"
    r = client.post("/api/v1/auth/login/2fa", json={"challenge": challenge + "x", "code": totp.totp(secret)})
    assert r.status_code == 401
    # (the enable step already used the current time step, so this code is only valid from the next step)
    _wait_next_step()
    code = totp.totp(secret)
    r = client.post("/api/v1/auth/login/2fa", json={"challenge": challenge, "code": code})
    assert r.status_code == 200, r.text
    assert client.get("/api/v1/auth/me").status_code == 200
    # the same code can't be replayed for another sign-in
    client.cookies.clear()
    ch = client.post("/api/v1/auth/login", json={"email": user["email"], "password": PW}).json()["data"]["challenge"]
    assert client.post("/api/v1/auth/login/2fa", json={"challenge": ch, "code": code}).status_code == 400
    from app.core import ratelimit

    ratelimit.reset()  # attempts above count toward the per-user limit (tested separately)
    # a recovery code works exactly once
    assert client.post("/api/v1/auth/login/2fa", json={"challenge": ch, "code": codes[0].upper()}).status_code == 200
    client.cookies.clear()
    ch = client.post("/api/v1/auth/login", json={"email": user["email"], "password": PW}).json()["data"]["challenge"]
    assert client.post("/api/v1/auth/login/2fa", json={"challenge": ch, "code": codes[0]}).status_code == 400
    assert client.post("/api/v1/auth/login/2fa", json={"challenge": ch, "code": codes[1]}).status_code == 200
    assert client.get("/api/v1/account/security").json()["data"]["recovery_codes_remaining"] == 8

    # disable needs password AND a code
    r = client.post("/api/v1/account/2fa/disable", json={"password": "Wrong0Password!", "code": codes[2]})
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_PASSWORD"
    r = client.post("/api/v1/account/2fa/disable", json={"password": PW, "code": "nope-nope1"})
    assert r.status_code == 400
    r = client.post("/api/v1/account/2fa/disable", json={"password": PW, "code": codes[2]})
    assert r.status_code == 200, r.text
    client.cookies.clear()
    r = client.post("/api/v1/auth/login", json={"email": user["email"], "password": PW})
    assert r.json()["data"].get("two_factor_required") is None and r.json()["data"]["email"] == user["email"]


def test_two_factor_attempts_are_rate_limited(client):
    user = make_user(client)
    secret, _ = _enable_2fa(client)
    client.cookies.clear()
    ch = client.post("/api/v1/auth/login", json={"email": user["email"], "password": PW}).json()["data"]["challenge"]
    wrong = "000000" if totp.totp(secret) != "000000" else "999999"
    statuses = [client.post("/api/v1/auth/login/2fa", json={"challenge": ch, "code": wrong}).status_code for _ in range(7)]
    assert 429 in statuses
    # even a correct code is refused while limited
    assert client.post("/api/v1/auth/login/2fa", json={"challenge": ch, "code": totp.totp(secret)}).status_code == 429


# ---------------------------------------------------------------- sessions
def test_sessions_list_and_sign_out_others(client):
    from fastapi.testclient import TestClient

    from app.main import create_app

    user = make_user(client)
    with TestClient(create_app()) as other:
        assert other.post("/api/v1/auth/login", json={"email": user["email"], "password": PW}).status_code == 200
        assert other.get("/api/v1/auth/me").status_code == 200
        rows = client.get("/api/v1/account/sessions").json()["data"]
        assert len(rows) == 2 and sum(r["current"] for r in rows) == 1
        current = next(r for r in rows if r["current"])
        assert client.delete(f"/api/v1/account/sessions/{current['id']}").status_code == 400
        r = client.post("/api/v1/account/sessions/revoke-others")
        assert r.status_code == 200 and r.json()["data"]["revoked"] == 1
        assert other.get("/api/v1/auth/me").status_code == 401
        assert client.get("/api/v1/auth/me").status_code == 200


# ---------------------------------------------------------------- export
def test_export_is_owner_only_and_has_no_secrets(client, mock_api):
    make_user(client)
    ws = make_workspace(client)
    c = client.post("/api/v1/clients", json={"name": "Acme"}, headers=H(ws)).json()["data"]["id"]
    p = client.post("/api/v1/projects", json={"client_id": c, "name": "API"}, headers=H(ws)).json()["data"]["id"]
    m = client.post("/api/v1/monitors", json={"name": "Auth", "project_id": p, "url": f"{mock_api}/auth-check",
                                              "auth": {"type": "bearer", "token": "s3cret-token"},
                                              "headers": [{"name": "X-Api-Key", "value": "hdr-secret-123"}, {"name": "Accept", "value": "application/json"}]},
                    headers=H(ws))
    assert m.status_code == 201, m.text
    client.post(f"/api/v1/monitors/{m.json()['data']['id']}/run-now", headers=H(ws))
    r = client.get("/api/v1/account/export", headers=H(ws))
    assert r.status_code == 200 and "attachment" in r.headers["content-disposition"]
    body = r.text
    data = json.loads(body)
    assert data["clients"][0]["name"] == "Acme" and data["monitors"][0]["results_summary"]["checks"] >= 1
    assert "s3cret-token" not in body and "hdr-secret-123" not in body
    hdrs = {h["name"]: h["value"] for h in data["monitors"][0]["headers"]}
    assert hdrs == {"X-Api-Key": "[redacted]", "Accept": "application/json"}

    # a non-owner can't export
    from tests.conftest import latest_email, token_from

    r = client.post("/api/v1/billing/checkout", json={"plan_code": "agency"}, headers=H(ws))  # team seats
    client.post(f"/api/v1/billing/sandbox/checkout/{r.json()['data']['checkout_id']}/complete", json={"outcome": "success"}, headers=H(ws))
    invitee = f"admin_{uuid.uuid4().hex[:6]}@agencymail.io"
    r = client.post(f"/api/v1/workspaces/{ws}/invitations", json={"email": invitee, "role": "admin"}, headers=H(ws))
    assert r.status_code == 201, r.text
    tok = token_from(latest_email(invitee, "invit"))
    client.cookies.clear()
    client.post("/api/v1/auth/signup", json={"full_name": "Ad Min", "email": invitee, "password": PW})
    client.post("/api/v1/auth/verify-email", json={"token": token_from(latest_email(invitee, "Verify"))})
    client.post(f"/api/v1/invitations/{tok}/accept")
    assert client.get("/api/v1/account/export", headers=H(ws)).status_code == 403


# ---------------------------------------------------------------- deletion
def _age_out(model):
    from sqlalchemy import update

    from app.core.database import SessionLocal

    db = SessionLocal()
    db.execute(update(model).where(model.purge_after.is_not(None)).values(purge_after=datetime.now(timezone.utc) - timedelta(minutes=1)))
    db.commit()
    db.close()


def test_delete_workspace_soft_then_purged(client):
    from app.core.database import SessionLocal
    from app.models import Subscription, Workspace
    from app.modules.account import purge_deleted

    make_user(client)
    ws = make_workspace(client, "Doomed Agency")
    r = client.post("/api/v1/billing/checkout", json={"plan_code": "developer"}, headers=H(ws))
    client.post(f"/api/v1/billing/sandbox/checkout/{r.json()['data']['checkout_id']}/complete", json={"outcome": "success"}, headers=H(ws))

    r = client.post("/api/v1/account/workspace/delete", json={"password": PW, "confirm_name": "Wrong"}, headers=H(ws))
    assert r.status_code == 400
    r = client.post("/api/v1/account/workspace/delete", json={"password": "Nope0Nope!!", "confirm_name": "Doomed Agency"}, headers=H(ws))
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_PASSWORD"
    r = client.post("/api/v1/account/workspace/delete", json={"password": PW, "confirm_name": "Doomed Agency"}, headers=H(ws))
    assert r.status_code == 200, r.text

    assert client.get("/api/v1/clients", headers=H(ws)).status_code == 404
    assert all(w["id"] != ws for w in client.get("/api/v1/workspaces").json()["data"])
    db = SessionLocal()
    sub = db.query(Subscription).filter(Subscription.workspace_id == uuid.UUID(ws)).one()
    assert sub.status == "canceled" and sub.plan_code == "free"
    db.close()
    # a new workspace can be created right away (the deleted one no longer counts)
    assert client.post("/api/v1/workspaces", json={"name": "Fresh Start"}).status_code == 201

    db = SessionLocal()
    assert purge_deleted(db)["workspaces"] == 0  # not before the grace window
    db.close()
    _age_out(Workspace)
    db = SessionLocal()
    assert purge_deleted(db)["workspaces"] >= 1
    assert db.get(Workspace, uuid.UUID(ws)) is None
    db.close()


def test_delete_account(client):
    from app.core.database import SessionLocal
    from app.models import User, Workspace
    from app.modules.account import purge_deleted

    user = make_user(client)
    ws = make_workspace(client)
    prev = client.get("/api/v1/account/deletion-preview").json()["data"]
    assert [w["id"] for w in prev["workspaces_deleted"]] == [ws]
    r = client.post("/api/v1/account/delete", json={"password": PW, "confirm": "nope"})
    assert r.status_code == 400
    r = client.post("/api/v1/account/delete", json={"password": PW, "confirm": "DELETE"})
    assert r.status_code == 200, r.text
    assert client.get("/api/v1/auth/me").status_code == 401
    client.cookies.clear()
    r = client.post("/api/v1/auth/login", json={"email": user["email"], "password": PW})
    assert r.status_code == 401

    _age_out(User)
    _age_out(Workspace)
    db = SessionLocal()
    out = purge_deleted(db)
    assert out["users"] >= 1
    assert db.query(User).filter(User.email == user["email"]).count() == 0
    db.close()
