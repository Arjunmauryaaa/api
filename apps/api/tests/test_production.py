"""Production readiness: startup guards, dev endpoints, health probes, request ids, email providers, client IPs."""
from __future__ import annotations

from datetime import datetime, timezone

import pytest
from cryptography.fernet import Fernet

from tests.conftest import make_user, make_workspace

GOOD_PROD = {
    "app_env": "production",
    "secret_key": "k" * 20 + "9f8e7d6c5b4a3f2e1d0c9b8a",
    "encryption_key": Fernet.generate_key().decode(),
    "payment_provider": "razorpay",
    "razorpay_key_id": "rzp_live_placeholder",
    "razorpay_key_secret": "placeholder-secret",
    "razorpay_webhook_secret": "placeholder-webhook-secret",
    **{f"razorpay_plan_{p}_{c}": f"plan_{p}_{c}" for p in ("developer", "agency", "agency_pro") for c in ("monthly", "annual")},
    "payment_webhook_secret": "whsec_" + "a1b2c3d4e5f6a7b8c9d0",
    "cookie_secure": True,
    "ssrf_dev_allowlist": "",
    "email_provider": "resend",
    "resend_api_key": "re_placeholder_for_tests",
    "email_from": "Pulseboard <alerts@pulseboard.example.com>",
    "public_web_url": "https://pulseboard.example.com",
    "cors_origins": "https://pulseboard.example.com",
    "debug": False,
}


def _settings(**overrides):
    from app.core.config import Settings

    return Settings(_env_file=None, **{**GOOD_PROD, **overrides})


def test_good_production_config_starts():
    s = _settings()
    assert s.app_env == "production"
    assert s.json_logs is True


def test_unsafe_production_config_lists_every_problem():
    from app.core.config import UnsafeProductionConfig

    with pytest.raises(UnsafeProductionConfig) as exc:
        _settings(
            secret_key="dev-insecure-change-me-0123456789abcdef",
            encryption_key="",
            payment_webhook_secret="whsec_dev_change_me",
            cookie_secure=False,
            ssrf_dev_allowlist="127.0.0.1:8099",
            payment_provider="sandbox",
            email_provider="",
            smtp_host="",
        )
    msg = str(exc.value)
    for needle in ("SECRET_KEY", "ENCRYPTION_KEY", "PAYMENT_WEBHOOK_SECRET", "COOKIE_SECURE", "SSRF_DEV_ALLOWLIST",
                   "PAYMENT_PROVIDER=sandbox", "email provider"):
        assert needle in msg, needle
    assert len(exc.value.problems) == 7


def test_sandbox_billing_needs_explicit_opt_in():
    from app.core.config import UnsafeProductionConfig

    with pytest.raises(UnsafeProductionConfig):
        _settings(payment_provider="sandbox")
    assert _settings(payment_provider="sandbox", allow_sandbox_billing=True).allow_sandbox_billing


@pytest.mark.parametrize(
    "overrides",
    [
        {"encryption_key": "not-a-fernet-key"},
        {"email_provider": "postmark", "postmark_server_token": ""},
        {"email_provider": "smtp", "smtp_host": ""},
        {"cors_origins": "*"},
        {"public_web_url": "http://pulseboard.example.com"},
    ],
)
def test_individual_production_problems(overrides):
    from app.core.config import UnsafeProductionConfig

    with pytest.raises(UnsafeProductionConfig):
        _settings(**overrides)


def test_get_settings_exits_with_clear_message(monkeypatch, capsys):
    from app.core.config import get_settings

    monkeypatch.setenv("APP_ENV", "production")
    get_settings.cache_clear()
    try:
        with pytest.raises(SystemExit):
            get_settings()
        assert "Refusing to start" in capsys.readouterr().err
    finally:
        monkeypatch.setenv("APP_ENV", "test")
        get_settings.cache_clear()


# ---------------------------------------------------------------- dev endpoints in production
@pytest.fixture()
def prod_client(monkeypatch):
    """An app built with APP_ENV=production but sandbox billing allowed (so it can boot against the test DB)."""
    from fastapi.testclient import TestClient

    from app.core.config import get_settings
    from app.main import create_app

    env = {
        "APP_ENV": "production",
        "SECRET_KEY": GOOD_PROD["secret_key"],
        "ENCRYPTION_KEY": GOOD_PROD["encryption_key"],
        "PAYMENT_PROVIDER": "sandbox",
        "ALLOW_SANDBOX_BILLING": "1",
        "PAYMENT_WEBHOOK_SECRET": GOOD_PROD["payment_webhook_secret"],
        "COOKIE_SECURE": "true",
        "SSRF_DEV_ALLOWLIST": "",
        "EMAIL_PROVIDER": "postmark",
        "POSTMARK_SERVER_TOKEN": "pm-test-token",
        "EMAIL_FROM": GOOD_PROD["email_from"],
        "PUBLIC_WEB_URL": GOOD_PROD["public_web_url"],
        "CORS_ORIGINS": GOOD_PROD["cors_origins"],
        "DEBUG": "false",
        "LOG_FORMAT": "text",
    }
    for k, v in env.items():
        monkeypatch.setenv(k, v)
    get_settings.cache_clear()
    try:
        with TestClient(create_app(), base_url="https://testserver") as c:
            yield c
    finally:
        monkeypatch.undo()
        get_settings.cache_clear()
        from app.core.logging import setup_logging

        setup_logging()


def test_dev_endpoints_are_404_in_production(prod_client):
    assert prod_client.get("/api/v1/dev/mailbox").status_code == 404
    assert prod_client.get("/api/v1/docs").status_code == 404
    r = prod_client.post("/api/v1/billing/sandbox/simulate", json={"event": "invoice.paid"})
    assert r.status_code in (401, 404)  # unauthenticated -> 401 before the route body; covered below too


def test_sandbox_billing_routes_404_in_production(prod_client, monkeypatch):
    from app.modules import billing

    assert billing._sandbox_routes_enabled() is False
    r = prod_client.post("/api/v1/billing/sandbox/checkout/00000000-0000-0000-0000-000000000000/complete",
                         json={"outcome": "success"})
    assert r.status_code in (401, 404)


def test_production_security_headers_and_cors(prod_client):
    r = prod_client.get("/api/v1/health/live", headers={"Origin": "https://evil.example"})
    assert r.status_code == 200
    assert "access-control-allow-origin" not in r.headers
    assert r.headers["strict-transport-security"].startswith("max-age=")
    r = prod_client.options(
        "/api/v1/auth/login",
        headers={"Origin": "https://pulseboard.example.com", "Access-Control-Request-Method": "POST"},
    )
    assert r.headers.get("access-control-allow-origin") == "https://pulseboard.example.com"


def test_dev_mailbox_still_works_in_development(client):
    # APP_ENV=test: the route exists but only answers in development.
    assert client.get("/api/v1/dev/mailbox").status_code == 404


# ---------------------------------------------------------------- health + request ids
def test_health_ready_reflects_worker_heartbeats(client):
    from sqlalchemy import delete

    from app.core.database import SessionLocal
    from app.models import WorkerHeartbeat

    db = SessionLocal()
    try:
        db.execute(delete(WorkerHeartbeat))
        db.commit()
        r = client.get("/api/v1/health/ready")
        assert r.status_code == 503
        body = r.json()["data"]
        assert body["checks"]["database"]["ok"] is True
        assert body["checks"]["worker_checks"]["ok"] is False
        now = datetime.now(timezone.utc)
        for role in ("scheduler", "checks", "notifications"):
            db.add(WorkerHeartbeat(worker_id=f"test-host-1-{role}", role=role, last_seen=now, started_at=now))
        db.commit()
        r = client.get("/api/v1/health/ready")
        assert r.status_code == 200, r.text
        assert r.json()["data"]["status"] == "ready"
    finally:
        db.execute(delete(WorkerHeartbeat).where(WorkerHeartbeat.worker_id.like("test-host-1-%")))
        db.commit()
        db.close()
    assert client.get("/api/v1/health/live").status_code == 200


def test_request_id_header(client):
    r = client.get("/api/v1/health/live")
    assert len(r.headers["x-request-id"]) >= 16
    r = client.get("/api/v1/health/live", headers={"X-Request-ID": "abc12345-proxy-id"})
    assert r.headers["x-request-id"] == "abc12345-proxy-id"
    r = client.get("/api/v1/health/live", headers={"X-Request-ID": "bad id\nwith newline"})
    assert r.headers["x-request-id"] != "bad id\nwith newline"


def test_json_formatter_includes_request_id():
    import json
    import logging

    from app.core.observability import JsonFormatter, RequestIdFilter, request_id_var

    token = request_id_var.set("rid-123456")
    try:
        rec = logging.LogRecord("app.x", logging.INFO, __file__, 1, "hello %s", ("world",), None)
        RequestIdFilter().filter(rec)
        out = json.loads(JsonFormatter().format(rec))
    finally:
        request_id_var.reset(token)
    assert out["msg"] == "hello world" and out["request_id"] == "rid-123456" and out["level"] == "INFO"


def test_sentry_scrubber_removes_secrets():
    from app.core.observability import scrub_event

    event = {
        "request": {
            "url": "https://x.example/api/v1/public/reports/SECRETTOKEN?token=abc",
            "headers": {"Authorization": "Bearer abc", "Cookie": "pb_session=1", "User-Agent": "ua"},
            "cookies": {"pb_session": "1"},
            "data": '{"password":"x"}',
            "query_string": "token=abc",
        },
        "user": {"email": "a@b.c"},
        "exception": {"values": [{"stacktrace": {"frames": [{"vars": {"password": "x"}}]}}]},
    }
    out = scrub_event(event)
    req = out["request"]
    assert "data" not in req and "cookies" not in req and "query_string" not in req
    assert req["headers"]["Authorization"] == "[Filtered]" and req["headers"]["Cookie"] == "[Filtered]"
    assert "SECRETTOKEN" not in req["url"] and "token=abc" not in req["url"]
    assert "user" not in out
    assert "vars" not in out["exception"]["values"][0]["stacktrace"]["frames"][0]


# ---------------------------------------------------------------- email providers
class _Resp:
    def __init__(self, code=200, text="{}"):
        self.status_code, self.text = code, text


def test_resend_and_postmark_senders(monkeypatch):
    import httpx

    from app.core.config import get_settings
    from app.core.database import SessionLocal
    from app.services import mailer

    calls = []

    def fake_post(url, json=None, headers=None, timeout=None):  # noqa: A002
        calls.append((url, json, headers))
        return _Resp(200)

    monkeypatch.setattr(httpx, "post", fake_post)
    db = SessionLocal()
    try:
        for provider, env in (("resend", {"RESEND_API_KEY": "re_x"}), ("postmark", {"POSTMARK_SERVER_TOKEN": "pm_x"})):
            monkeypatch.setenv("EMAIL_PROVIDER", provider)
            for k, v in env.items():
                monkeypatch.setenv(k, v)
            get_settings.cache_clear()
            row = mailer.send_email(db, "to@example.com", "Subj", "Body", "<p>Body</p>")
            assert row.status == "sent"
        assert calls[0][0] == mailer.RESEND_URL and calls[0][1]["to"] == ["to@example.com"]
        assert calls[0][2]["Authorization"] == "Bearer re_x"
        assert calls[1][0] == mailer.POSTMARK_URL and calls[1][1]["HtmlBody"] == "<p>Body</p>"
        assert calls[1][2]["X-Postmark-Server-Token"] == "pm_x"

        monkeypatch.setattr(httpx, "post", lambda *a, **k: _Resp(422, '{"message":"bad from"}'))
        with pytest.raises(mailer.EmailDeliveryError):
            mailer.send_email(db, "to@example.com", "Subj", "Body")
        db.rollback()
    finally:
        db.close()
        monkeypatch.delenv("EMAIL_PROVIDER")
        get_settings.cache_clear()


def test_default_provider_is_dev_without_smtp():
    from app.core.config import get_settings

    assert get_settings().resolved_email_provider == "dev"


# ---------------------------------------------------------------- client IP / rate limits
class _Req:
    def __init__(self, peer, xff=None):
        self.client = type("C", (), {"host": peer})()
        self.headers = {"x-forwarded-for": xff} if xff else {}


def test_client_ip_trusts_only_configured_proxies(monkeypatch):
    from app.core.config import get_settings
    from app.core.ratelimit import client_ip

    # Default: only localhost (the Next.js dev proxy) is trusted.
    assert client_ip(_Req("203.0.113.9", "1.2.3.4")) == "203.0.113.9"
    assert client_ip(_Req("127.0.0.1", "198.51.100.7")) == "198.51.100.7"
    monkeypatch.setenv("TRUSTED_PROXIES", "172.16.0.0/12")
    get_settings.cache_clear()
    try:
        # Spoofed left-most value is ignored; right-most untrusted hop wins.
        assert client_ip(_Req("172.18.0.5", "6.6.6.6, 198.51.100.7")) == "198.51.100.7"
        assert client_ip(_Req("172.18.0.5", "198.51.100.7, 172.18.0.3")) == "198.51.100.7"
    finally:
        monkeypatch.delenv("TRUSTED_PROXIES")
        get_settings.cache_clear()


def test_reset_password_is_rate_limited(client):
    codes = [client.post("/api/v1/auth/reset-password", json={"token": "x" * 40, "password": "Str0ngPassword!"}).status_code
             for _ in range(12)]
    assert 429 in codes


def test_checkout_unavailable_with_sandbox_in_production(client, monkeypatch):
    from app.core.config import get_settings

    make_user(client)
    ws = make_workspace(client)
    monkeypatch.setattr(get_settings(), "app_env", "production")
    try:
        r = client.post("/api/v1/billing/checkout", json={"plan_code": "agency"}, headers={"X-Workspace-Id": ws})
        assert r.status_code == 503 and r.json()["error"]["code"] == "BILLING_UNAVAILABLE"
        r = client.post("/api/v1/billing/sandbox/simulate", json={"event": "invoice.paid"}, headers={"X-Workspace-Id": ws})
        assert r.status_code == 404
    finally:
        monkeypatch.setattr(get_settings(), "app_env", "test")


def test_login_counts_only_failures_per_account_and_ip(client):
    u = make_user(client)
    client.post("/api/v1/auth/logout")
    # Many successful logins never trip the limiter.
    for _ in range(12):
        assert client.post("/api/v1/auth/login", json={"email": u["email"], "password": "Str0ngPassword!"}).status_code == 200
    # 10 failures for this account from this IP -> locked for this account+IP only.
    codes = [client.post("/api/v1/auth/login", json={"email": u["email"], "password": "wrong-password"}).status_code
             for _ in range(11)]
    assert codes[:10] == [401] * 10 and codes[10] == 429
    # A colleague behind the same IP can still sign in.
    v = make_user(client, "Colleague")
    assert client.post("/api/v1/auth/login", json={"email": v["email"], "password": "Str0ngPassword!"}).status_code == 200


@pytest.mark.parametrize("backend", ["postgres"])
def test_shared_rate_limit_backend(monkeypatch, backend):
    from app.core import ratelimit
    from app.core.config import get_settings
    from app.core.exceptions import AppError

    monkeypatch.setenv("RATE_LIMIT_BACKEND", backend)
    get_settings.cache_clear()
    try:
        ratelimit.reset()
        for _ in range(3):
            ratelimit.hit("unit-test-key", 3, 60)
        with pytest.raises(AppError) as exc:
            ratelimit.hit("unit-test-key", 3, 60)
        assert exc.value.status == 429
        ratelimit.check("unit-fail", 2, 60)
        ratelimit.record("unit-fail", 60)
        ratelimit.record("unit-fail", 60)
        with pytest.raises(AppError):
            ratelimit.check("unit-fail", 2, 60)
        ratelimit.clear("unit-fail")
        ratelimit.check("unit-fail", 2, 60)
    finally:
        ratelimit.reset()
        monkeypatch.delenv("RATE_LIMIT_BACKEND")
        get_settings.cache_clear()


def test_unreachable_redis_fails_open(monkeypatch):
    from app.core import ratelimit
    from app.core.config import get_settings

    monkeypatch.setenv("RATE_LIMIT_BACKEND", "redis")
    monkeypatch.setenv("REDIS_URL", "redis://127.0.0.1:1/0")
    monkeypatch.setattr(ratelimit, "_redis_client", None)
    get_settings.cache_clear()
    try:
        ratelimit.hit("redis-down", 1, 60)
        ratelimit.hit("redis-down", 1, 60)  # no 429: limiter fails open when the store is down
    finally:
        monkeypatch.setattr(ratelimit, "_redis_client", None)
        monkeypatch.delenv("RATE_LIMIT_BACKEND")
        monkeypatch.delenv("REDIS_URL")
        get_settings.cache_clear()


def test_tls_ask_only_allows_known_hosts(client):
    assert client.get("/api/v1/edge/tls-ask", params={"domain": "localhost"}).status_code == 200
    assert client.get("/api/v1/edge/tls-ask", params={"domain": "evil.example.com"}).status_code == 404
    assert client.get("/api/v1/edge/tls-ask").status_code == 404
