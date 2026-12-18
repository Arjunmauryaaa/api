"""Exact failure diagnosis: every code path, masking, phase order, older rows, incidents and alerts."""
from __future__ import annotations

import asyncio
import json
import ssl
import uuid
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import httpx
import pytest

from tests.conftest import MOCK_PORT, MockState, latest_email, make_user, make_workspace
from tests.test_e2e_flow import H, deliver_pending, sandbox_upgrade

BASE = f"http://127.0.0.1:{MOCK_PORT}"
HTTPS_BASE = f"https://127.0.0.1:{MOCK_PORT}"


# ------------------------------------------------------------------ helpers
def run_probe(handler=None, url=BASE + "/v1/orders", **kw):
    from app.services.http_probe import ProbeRequest, probe

    t = httpx.MockTransport(handler) if handler else None
    return asyncio.run(probe(ProbeRequest(url=url, **kw), transport=t))


def diagnose(res, exp=None, **kw):
    from app.services.diagnosis import from_probe
    from app.services.response_validator import Expectations, evaluate

    exp = exp or Expectations()
    ev = evaluate(transport_ok=res.ok, error_type=res.error_type, error_message=res.error_message,
                  status_code=res.status_code, latency_ms=res.latency_ms, headers=res.headers, body=res.body,
                  truncated=res.truncated, exp=exp)
    kw.setdefault("url", BASE + "/v1/orders")
    return from_probe(res, ev, max_response_ms=exp.max_response_ms, **kw)


def raising(exc):
    def h(request):
        raise exc

    return h


def chained(exc, cause):
    exc.__cause__ = cause
    return exc


def respond(code, body=None, headers=None, raw=None, ctype=None):
    """A streamed (not pre-read) response, like a real network answer."""
    def h(request):
        if raw is not None:
            data, hd = raw.encode(), {"content-type": ctype or "text/html"}
        else:
            data, hd = json.dumps(body).encode(), {"content-type": "application/json"}
        hd.update(headers or {})
        return httpx.Response(code, headers=hd, stream=httpx.ByteStream(data))

    return h


def cert_error(code, message):
    e = ssl.SSLCertVerificationError(1, f"[SSL: CERTIFICATE_VERIFY_FAILED] certificate verify failed: {message}")
    e.verify_code = code
    e.verify_message = message
    return e


def check_contract(d):
    assert d is not None
    assert set(d) <= {"code", "headline", "explanation", "phase", "who", "suggestions", "details", "evidence"}
    from app.services.diagnosis import CODES

    assert d["code"] in CODES
    assert d["phase"] in ("setup", "dns", "connect", "tls", "request", "response", "validation")
    assert d["who"] in ("api_provider", "your_settings", "network", "unknown")
    assert d["headline"] and d["explanation"] and d["suggestions"]
    assert all(v not in (None, "", [], {}) for v in d["details"].values()), d["details"]
    return d


# ------------------------------------------------------------------ transport failures
def test_dns_nxdomain_real_lookup():
    res = run_probe(url="https://nope-pulseboard-diag.invalid/v1/health")
    d = check_contract(diagnose(res, url="https://nope-pulseboard-diag.invalid/v1/health"))
    assert d["code"] == "dns_not_found" and d["phase"] == "dns"
    assert d["headline"].startswith("Couldn't find the server nope-pulseboard-diag.invalid")
    assert d["details"]["host"] == "nope-pulseboard-diag.invalid" and "evidence" not in d


def test_dns_timeout_and_resolver_failure(monkeypatch):
    import socket

    from app.services import ssrf

    class Loop:
        def __init__(self, exc):
            self.exc = exc

        async def getaddrinfo(self, *a, **k):
            raise self.exc

    for exc, code, words in ((asyncio.TimeoutError(), "dns_failure", "timed out"),
                             (socket.gaierror(-3 if not hasattr(socket, "EAI_AGAIN") else socket.EAI_AGAIN, "again"),
                              "dns_failure", "DNS lookup failed")):
        ns = SimpleNamespace(get_running_loop=lambda e=exc: Loop(e), wait_for=asyncio.wait_for,
                             TimeoutError=asyncio.TimeoutError)
        monkeypatch.setattr(ssrf, "asyncio", ns)
        res = run_probe(url="https://api.northwind-diag.io/v1")
        d = check_contract(diagnose(res, url="https://api.northwind-diag.io/v1"))
        assert d["code"] == code and words in d["headline"] and d["who"] == "network"


def test_connect_refused():
    exc = chained(httpx.ConnectError("All connection attempts failed"), ConnectionRefusedError(10061, "refused"))
    res = run_probe(raising(exc))
    d = check_contract(diagnose(res))
    assert d["code"] == "connect_refused" and d["phase"] == "connect" and d["who"] == "api_provider"
    assert f"refused the connection on port {MOCK_PORT}" in d["headline"]
    assert d["details"]["ip"] == "127.0.0.1"


def test_connect_timeout_and_read_and_write_timeouts():
    d = check_contract(diagnose(run_probe(raising(httpx.ConnectTimeout("")))))
    assert d["code"] == "connect_timeout" and d["phase"] == "connect"

    res = run_probe(raising(httpx.ReadTimeout("")), timeout_ms=10000)
    d = check_contract(diagnose(res))
    assert d["code"] == "read_timeout" and d["phase"] == "response"
    assert d["headline"] == "Connected, but the API didn't send a response within 10 s."
    assert d["details"]["timeout_ms"] == 10000 and d["details"]["elapsed_ms"] >= 0
    assert any("Timeout" in s for s in d["suggestions"])

    d = check_contract(diagnose(run_probe(raising(httpx.WriteTimeout("")))))
    assert d["code"] == "write_timeout" and d["phase"] == "request"


def test_read_timeout_from_slow_api(mock_api):
    """A real slow answer: the async handler sleeps past the timeout."""
    async def slow(request):
        await asyncio.sleep(3)
        return httpx.Response(200, stream=httpx.ByteStream(b"{}"))

    res = run_probe(slow, timeout_ms=500)
    d = check_contract(diagnose(res))
    assert d["code"] == "read_timeout", d


@pytest.mark.parametrize(
    "verify_code,message,code,words",
    [
        (10, "certificate has expired", "tls_expired", "expired"),
        (62, "Hostname mismatch, certificate is not valid for '127.0.0.1'.", "tls_hostname_mismatch", "isn't valid for"),
        (18, "self-signed certificate", "tls_untrusted", "self-signed"),
        (20, "unable to get local issuer certificate", "tls_untrusted", "trusted authority"),
    ],
)
def test_tls_errors(verify_code, message, code, words):
    exc = chained(httpx.ConnectError(f"[SSL: CERTIFICATE_VERIFY_FAILED] {message}"), cert_error(verify_code, message))
    res = run_probe(raising(exc), url=HTTPS_BASE + "/v1")
    d = check_contract(diagnose(res, url=HTTPS_BASE + "/v1"))
    assert d["code"] == code and d["phase"] == "tls" and words in d["headline"]
    assert res.error_type == "tls_error"  # the stored coarse type is unchanged


def test_tls_expired_with_certificate_dates():
    from app.services.diagnosis import build

    d = check_contract(build(outcome="down", error_code="tls_expired", host="api.x.com",
                             cert={"subject": "CN=api.x.com", "issuer": "CN=R3", "not_after": "2026-12-14T00:00:00Z",
                                   "days_left": -3, "hostname_match": True}))
    assert d["headline"] == "The security certificate expired on 14 Dec 2026 (3 days ago)."
    assert d["details"]["cert"]["issuer"] == "CN=R3"


def test_cert_details_captured_on_success():
    from app.services.http_probe import _cert_info

    info = _cert_info({"subject": ((("commonName", "api.x.com"),),), "issuer": ((("commonName", "R3"),),),
                       "notAfter": "Mar  1 20:02:52 2099 GMT", "subjectAltName": (("DNS", "*.x.com"),)}, "api.x.com")
    assert info["subject"] == "CN=api.x.com" and info["issuer"] == "CN=R3"
    assert info["hostname_match"] is True and info["days_left"] > 1000 and info["not_after"].startswith("2099-03-01")


def test_blocked_destination_and_redirect_loop():
    res = run_probe(url="http://169.254.169.254/latest/meta-data/")
    d = check_contract(diagnose(res, url="http://169.254.169.254/latest/meta-data/"))
    assert d["code"] == "blocked_destination" and d["who"] == "your_settings"

    def loop(request):
        loc = BASE + "/v1/orders?token=abc" if "token" not in str(request.url) else BASE + "/v1/orders"
        return httpx.Response(302, headers={"location": loc}, stream=httpx.ByteStream(b""))

    res = run_probe(loop)
    d = check_contract(diagnose(res))
    assert d["code"] == "redirect_loop" and d["details"]["redirects"]
    assert "token=abc" not in json.dumps(d)  # redirect query strings are dropped


# ------------------------------------------------------------------ HTTP status
def test_401_with_www_authenticate():
    res = run_probe(respond(401, {"error": "invalid_token", "error_description": "token expired"},
                            {"WWW-Authenticate": 'Bearer error="invalid_token"'}),
                    headers={"Authorization": "Bearer s3cret-token"})
    d = check_contract(diagnose(res, auth_type="bearer"))
    assert d["code"] == "http_auth" and d["who"] == "your_settings"
    assert d["headline"] == "401: access refused. The API said: 'invalid_token: token expired'."
    assert d["details"]["www_authenticate"] == 'Bearer error="invalid_token"'
    assert d["evidence"]["response_headers"]["www-authenticate"]
    assert "s3cret-token" not in json.dumps(d)  # request auth headers never appear


def test_429_with_retry_after():
    d = check_contract(diagnose(run_probe(respond(429, {"message": "slow down"}, {"Retry-After": "60"}))))
    assert d["code"] == "http_rate_limited"
    assert d["headline"] == "429: too many requests. The API asked us to wait 60 s."
    assert d["details"]["retry_after"] == "60" and d["evidence"]["response_headers"]["retry-after"] == "60"


@pytest.mark.parametrize(
    "status,body,raw,expected_code,expected_msg",
    [
        (500, {"error": "upstream_timeout", "request_id": "req_91f3"}, None, "http_server_error", "upstream_timeout"),
        (500, {"message": "Database connection failed"}, None, "http_server_error", "Database connection failed"),
        (500, {"detail": "Boom"}, None, "http_server_error", "Boom"),
        (500, {"error_description": "Bad thing"}, None, "http_server_error", "Bad thing"),
        (500, {"error": {"message": "Quota exceeded", "code": "quota"}}, None, "http_server_error", "quota: Quota exceeded"),
        (500, {"type": "about:blank", "title": "Service failure", "detail": "DB pool exhausted", "status": 500}, None,
         "http_server_error", "Service failure: DB pool exhausted"),
        (500, {"errors": [{"message": "First error"}, {"message": "second"}]}, None, "http_server_error", "First error"),
        (502, None, "<html><head><title>502 Bad Gateway</title></head><body><h1>Bad Gateway</h1></body></html>",
         "http_bad_gateway", "502 Bad Gateway"),
        (503, None, "<html><body><h1>Down for maintenance</h1></body></html>", "http_unavailable", "Down for maintenance"),
        (504, {"error": "gateway timeout"}, None, "http_gateway_timeout", "gateway timeout"),
    ],
)
def test_5xx_error_shapes(status, body, raw, expected_code, expected_msg):
    d = check_contract(diagnose(run_probe(respond(status, body, raw=raw))))
    assert d["code"] == expected_code and d["who"] == "api_provider" and d["phase"] == "response"
    assert d["details"]["api_error_message"] == expected_msg
    assert d["details"]["status_code"] == status and d["details"]["status_text"]
    assert d["evidence"]["status_code"] == status and d["evidence"]["body_excerpt"]
    if body and body.get("request_id"):
        assert any("req_91f3" in s for s in d["suggestions"])


def test_404_403_and_other_4xx_and_unexpected_status():
    from app.services.response_validator import Expectations

    assert diagnose(run_probe(respond(404, {"error": "not_found"})))["code"] == "http_not_found"
    assert diagnose(run_probe(respond(403, {"error": "forbidden"})))["code"] == "http_forbidden"
    d = diagnose(run_probe(respond(422, {"detail": [{"loc": ["body", "email"], "msg": "field required"}]})))
    assert d["code"] == "http_client_error" and d["details"]["api_error_message"] == "email: field required"
    d = check_contract(diagnose(run_probe(respond(200, {"ok": True})), Expectations(expected_statuses=[201])))
    assert d["code"] == "unexpected_status" and "Expected 201" in d["headline"]


# ------------------------------------------------------------------ response body / validation
def test_invalid_json_with_line_and_column():
    from app.services.response_validator import Expectations

    raw = '{\n  "id": 42 "name": "x"\n}'
    res = run_probe(respond(200, raw=raw, ctype="application/json"))
    d = check_contract(diagnose(res, Expectations(assertions=[{"path": "id", "operator": "exists"}])))
    assert d["code"] == "invalid_json" and d["who"] == "api_provider"
    je = d["details"]["json_error"]
    assert je["line"] == 2 and je["column"] == 12 and "delimiter" in je["message"]
    assert '"id": 42 "name"' in je["snippet"]
    assert "line 2, column 12" in d["headline"]


def test_html_instead_of_json_and_too_large():
    from app.services.diagnosis import build
    from app.services.response_validator import Expectations

    res = run_probe(respond(200, raw="<!doctype html><html><title>Sign in</title></html>"))
    d = diagnose(res, Expectations(assertions=[{"path": "id", "operator": "exists"}]))
    assert d["code"] == "invalid_json" and "HTML page" in d["headline"] and "Sign in" in d["headline"]
    d = check_contract(build(outcome="down", status_code=200, body=b'{"a": [1,2', truncated=True, max_bytes=1048576,
                             failures=[{"rule": "json", "message": "Response is not valid JSON (response was truncated)",
                                        "truncated": True}]))
    assert d["code"] == "response_too_large" and "1 MB" in d["headline"]


def test_assertion_failure_expected_vs_actual():
    from app.services.response_validator import Expectations

    res = run_probe(respond(200, {"age": "34"}))
    d = check_contract(diagnose(res, Expectations(assertions=[{"path": "age", "operator": "type", "expected": "number"}])))
    assert d["code"] == "assertion_failed" and d["phase"] == "validation"
    fc = d["details"]["failed_checks"][0]
    assert fc == {"label": "`age` should be a number", "path": "$.age", "operator": "type", "expected": "number",
                  "actual": 'string "34"'}
    assert d["headline"] == 'Check failed: `age` should be a number, but it\'s string "34".'


def test_schema_error_path():
    from app.services.response_validator import Expectations

    schema = {"type": "object", "required": ["items"], "properties": {"items": {"type": "array", "items": {
        "type": "object", "required": ["price"], "properties": {"price": {"type": "number"}}}}}}
    res = run_probe(respond(200, {"items": [{"name": "x"}]}))
    d = check_contract(diagnose(res, Expectations(json_schema=schema)))
    assert d["code"] == "schema_failed"
    assert d["details"]["schema_errors"][0] == {"path": "$.items[0].price", "message": "is a required property"}


def test_breaking_change_diff():
    from app.services.response_validator import Expectations

    baseline = {"$": "object", "id": "integer", "price": "number"}
    res = run_probe(respond(200, {"id": 1}))
    d = check_contract(diagnose(res, Expectations(baseline_shape=baseline, change_policy="fail")))
    assert d["code"] == "breaking_change" and d["who"] == "api_provider"
    assert d["details"]["changes"] == [{"kind": "removed", "path": "$.price", "from": "number", "to": None}]
    assert d["headline"] == "The response format changed: `price` was removed."


def test_slow_response():
    from app.services.diagnosis import build

    d = check_contract(build(outcome="degraded", status_code=200, latency_ms=2400, latency_limit_ms=800,
                             timings={"dns_ms": 3, "connect_ms": 10, "tls_ms": 20, "ttfb_ms": 2300}))
    assert d["code"] == "slow_response"
    assert d["details"]["latency_ms"] == 2400 and d["details"]["latency_limit_ms"] == 800
    assert "2.4 s" in d["headline"] and "waiting for the server" in d["explanation"]


def test_phase_order_primary_cause_and_rest_in_details():
    from app.services.diagnosis import build
    from app.services.response_validator import Expectations

    # 500 + failing assertion + schema + slow: status wins, the rest stays in details
    res = run_probe(respond(500, {"error": "boom", "age": "x"}))
    exp = Expectations(max_response_ms=1, json_schema={"type": "object", "required": ["id"]},
                       assertions=[{"path": "age", "operator": "type", "expected": "number"}])
    d = diagnose(res, exp)
    assert d["code"] == "http_server_error"
    assert d["details"]["failed_checks"] and d["details"]["schema_errors"]
    # assertion + breaking change: the assertion wins
    d = build(outcome="down", status_code=200, failures=[{"rule": "assertion", "path": "a", "operator": "exists",
                                                          "message": "Missing field: a", "expected": None, "actual": "missing"}],
              changes=[{"kind": "removed", "path": "a", "severity": "breaking", "message": "Field removed: a"}],
              change_severity="breaking", latency_ms=900, latency_limit_ms=100)
    assert d["code"] == "assertion_failed" and d["details"]["changes"] and d["details"]["latency_limit_ms"] == 100
    # setup step beats everything
    d = build(outcome="down", error_code="read_timeout", setup_step={"name": "Login", "status_code": 401})
    assert d["code"] == "setup_step_failed"
    # up -> no diagnosis
    assert build(outcome="up", status_code=200) is None


# ------------------------------------------------------------------ setup step
def test_setup_step_failure_has_no_secrets():
    from app.services.diagnosis import build
    from app.services.setup_step import run_setup_step, seal

    _, enc = seal({"name": "Login", "method": "POST", "url": BASE + "/v1/auth/login",
                   "body": json.dumps({"username": "demo", "password": "hunter2-pass"}),
                   "body_content_type": "application/json", "extract": [{"var": "token", "path": "token"}]})
    info: dict = {}
    values, err = asyncio.run(run_setup_step(enc, httpx.MockTransport(respond(401, {"error": "invalid_credentials"})), info))
    assert values is None and "401" in err
    assert info == {"name": "Login", "status_code": 401, "reason": "invalid_credentials"}
    d = check_contract(build(outcome="down", setup_step=info, host="127.0.0.1", method="GET"))
    assert d["code"] == "setup_step_failed" and d["phase"] == "setup" and d["who"] == "your_settings"
    assert d["headline"] == "The sign-in step “Login” was refused (401): 'invalid_credentials'."
    assert d["details"]["setup_step"] == info and "evidence" not in d
    assert "hunter2" not in json.dumps(d)


# ------------------------------------------------------------------ masking
def test_evidence_is_masked():
    from app.services.diagnosis import body_excerpt, safe_headers

    body = {"error": "boom", "access_token": "tok_LEAK_abcdef123456", "user": {"password": "hunter2", "api_key": "k_99999999"},
            "session": "sess_ABCDEFGHIJ", "note": "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig_abcdef"}
    res = run_probe(respond(500, body, {"Set-Cookie": "sid=SECRETCOOKIE", "X-Request-Id": "req_1",
                                        "X-Internal-Token": "INTERNAL_SECRET"}))
    d = diagnose(res)
    dump = json.dumps(d)
    for secret in ("tok_LEAK_abcdef123456", "hunter2", "k_99999999", "sess_ABCDEFGHIJ", "SECRETCOOKIE", "INTERNAL_SECRET",
                   "eyJhbGciOiJIUzI1NiJ9"):
        assert secret not in dump, secret
    hdrs = d["evidence"]["response_headers"]
    assert "set-cookie" not in hdrs and "x-internal-token" not in hdrs and hdrs["x-request-id"] == "req_1"
    # size cap
    exc, cut = body_excerpt(json.dumps({"items": ["x" * 100] * 100}).encode())
    assert len(exc) <= 2048 and cut is True
    assert safe_headers({"location": "https://x.io/cb?access_token=abc"})["location"] == "https://x.io/cb"


# ------------------------------------------------------------------ older rows
def test_older_rows_are_diagnosed_on_the_fly():
    from app.services.diagnosis import from_stored

    mon = SimpleNamespace(url="https://api.northwind.io/v1/orders", method="GET", timeout_ms=10000, max_response_ms=800,
                          auth_type="none")

    def row(**kw):
        base = dict(outcome="down", error_type=None, error_message=None, status_code=None, failures=[], changes=[],
                    change_severity=None, latency_ms=None, dns_ms=None, connect_ms=None, tls_ms=None, ttfb_ms=None)
        base.update(kw)
        return SimpleNamespace(**base)

    cases = [
        (row(error_type="timeout", error_message="The server did not respond before the timeout."), "read_timeout"),
        (row(error_type="dns_error", error_message="Could not resolve api.northwind.io."), "dns_failure"),
        (row(error_type="tls_error", error_message="TLS handshake failed: certificate has expired"), "tls_expired"),
        (row(error_type="connection_error", error_message="Could not connect: All connection attempts failed"),
         "connect_refused"),
        (row(error_type="setup_failed", error_message="Sign-in step “Login” answered HTTP 401. Check the sign-in details."),
         "setup_step_failed"),
        (row(status_code=500, failures=[{"rule": "status", "message": "Expected a 2xx status, got 500"}]), "http_server_error"),
        (row(status_code=200, failures=[{"rule": "assertion", "path": "age", "operator": "type",
                                         "message": "age should be number, got string"}]), "assertion_failed"),
        (row(outcome="degraded", status_code=200, latency_ms=2000), "slow_response"),
    ]
    for r, code in cases:
        d = check_contract(from_stored(r, mon))
        assert d["code"] == code, (code, d)
    d = from_stored(cases[0][0], mon)
    assert d["details"]["host"] == "api.northwind.io" and "10 s" in d["headline"]
    assert from_stored(row(outcome="up"), mon) is None


# ------------------------------------------------------------------ end to end: API, incidents, alerts
def _setup_workspace(client):
    owner = make_user(client, "Diag Owner")
    ws = make_workspace(client, "Diag Agency")
    sandbox_upgrade(client, ws, "agency")
    c = client.post("/api/v1/clients", json={"name": "Acme"}, headers=H(ws)).json()["data"]["id"]
    p = client.post("/api/v1/projects", json={"client_id": c, "name": "Shop API", "environment": "production"},
                    headers=H(ws)).json()["data"]["id"]
    return owner, ws, c, p


def _run(monitor_id, transport=None):
    from app.core.database import SessionLocal
    from app.services.check_runner import run_check

    db = SessionLocal()
    try:
        r = asyncio.run(run_check(db, uuid.UUID(monitor_id), trigger="manual", transport=transport))
        return r.diagnosis
    finally:
        db.close()


def test_incident_root_cause_latest_cause_alerts_and_masking(client, mock_api):
    owner, ws, client_id, project_id = _setup_workspace(client)
    r = client.post("/api/v1/notification-channels", json={"kind": "webhook", "name": "Hook", "url": f"{mock_api}/webhook"},
                    headers=H(ws))
    assert r.status_code == 201, r.text
    r = client.post("/api/v1/monitors", json={
        "name": "Users API", "project_id": project_id, "url": f"{mock_api}/users/1", "failure_threshold": 2,
        "auth": {"type": "bearer", "token": "s3cret-token"}}, headers=H(ws))
    assert r.status_code == 201, r.text
    mid = r.json()["data"]["id"]

    MockState.mode = "fail500"
    leaky = respond(500, {"error": "internal", "access_token": "tok_LEAK_abcdef123456"})
    d1 = _run(mid, httpx.MockTransport(leaky))
    assert d1["code"] == "http_server_error" and "tok_LEAK" not in json.dumps(d1)
    d2 = _run(mid)  # real mock API: 500 {"error": "internal"} -> opens the incident
    assert d2["code"] == "http_server_error" and d2["details"]["api_error_message"] == "internal"

    inc = client.get("/api/v1/incidents?status=active", headers=H(ws)).json()["data"][0]
    assert inc["root_cause"]["code"] == "http_server_error" and inc["latest_cause"] is None

    # the cause changes: now a read timeout
    d3 = _run(mid, httpx.MockTransport(raising(httpx.ReadTimeout(""))))
    assert d3["code"] == "read_timeout"
    detail = client.get(f"/api/v1/incidents/{inc['id']}", headers=H(ws)).json()["data"]
    assert detail["root_cause"]["code"] == "http_server_error" and detail["latest_cause"]["code"] == "read_timeout"
    changed = [t for t in detail["timeline"] if t["kind"] == "cause_changed"]
    assert changed and changed[0]["message"].startswith("Cause changed: Connected, but the API didn't send a response")
    assert changed[0]["cause"]["code"] == "read_timeout"

    # monitor detail: last failure + streak; results list + detail carry the diagnosis
    m = client.get(f"/api/v1/monitors/{mid}", headers=H(ws)).json()["data"]
    lf = m["last_failure"]
    assert lf["diagnosis"]["code"] == "read_timeout" and lf["consecutive_failures"] == 3 and lf["failing_since"]
    assert m["current_streak"]["state"] == "failing" and m["current_streak"]["count"] == 3
    rows = client.get(f"/api/v1/monitors/{mid}/results", headers=H(ws)).json()["data"]
    assert [x["diagnosis"]["code"] for x in rows] == ["read_timeout", "http_server_error", "http_server_error"]
    one = client.get(f"/api/v1/monitors/{mid}/results/{rows[1]['id']}", headers=H(ws)).json()["data"]
    assert one["diagnosis"]["evidence"]["status_code"] == 500
    assert client.get(f"/api/v1/monitors/{mid}/results/{uuid.uuid4()}", headers=H(ws)).status_code == 404

    # alerts: email leads with the headline, suggestions and times; webhook carries the diagnosis
    deliver_pending()
    body = latest_email(owner["email"], "[Down] Users API")
    assert body.startswith("500: the API failed with an internal error. The API said: 'internal'.")
    assert "What you can do:" in body and "failing since" in body and "/app/incidents/" in body
    hooks = [json.loads(w["body"]) for w in MockState.webhooks]
    opened = next(h for h in hooks if h["event"] == "incident.opened")
    assert opened["diagnosis"]["code"] == "http_server_error" and "evidence" not in opened["diagnosis"]
    assert all("x-pulseboard-signature" in {k.lower() for k in w["headers"]} for w in MockState.webhooks)

    # recovery says what it was
    MockState.mode = "ok"
    _run(mid)
    deliver_pending()
    rec = latest_email(owner["email"], "[Recovered]")
    assert "has recovered after" in rec and "It was failing because: Connected, but the API didn't" in rec
    m = client.get(f"/api/v1/monitors/{mid}", headers=H(ws)).json()["data"]
    assert m["current_streak"]["state"] == "passing" and m["last_failure"]["ongoing"] is False

    # secrets never leave: not in emails, webhooks or any diagnosis
    from app.core.database import SessionLocal
    from app.models import EmailOutbox

    db = SessionLocal()
    try:
        mails = " ".join(e.body_text + e.subject + (e.body_html or "") for e in db.query(EmailOutbox).filter(
            EmailOutbox.to_address == owner["email"]))
    finally:
        db.close()
    everything = mails + json.dumps(MockState.webhooks) + json.dumps(rows)
    assert "s3cret-token" not in everything and "tok_LEAK_abcdef123456" not in everything

    # client-safe report: headline + code only, no evidence
    r = client.post("/api/v1/reports", json={"kind": "client", "client_id": client_id}, headers=H(ws))
    assert r.status_code == 201, r.text
    deep = r.json()["data"]["data"]["deep"]
    di = deep["incidents"][0]
    assert di["code"] == "http_server_error" and di["headline"] == "500: the API failed with an internal error."
    dump = json.dumps(r.json()["data"]["data"])
    assert "evidence" not in dump and "body_excerpt" not in dump and "127.0.0.1" not in dump


def test_older_result_rows_in_api(client, mock_api):
    owner, ws, client_id, project_id = _setup_workspace(client)
    mid = client.post("/api/v1/monitors", json={"name": "Old", "project_id": project_id, "url": f"{mock_api}/users/1",
                                                "failure_threshold": 5}, headers=H(ws)).json()["data"]["id"]
    from app.core.database import SessionLocal
    from app.models import Monitor, MonitorResponseSample, MonitorResult

    db = SessionLocal()
    try:
        m = db.get(Monitor, uuid.UUID(mid))
        r = MonitorResult(workspace_id=m.workspace_id, monitor_id=m.id, client_id=m.client_id, project_id=m.project_id,
                          checked_at=datetime.now(timezone.utc) - timedelta(minutes=5), outcome="down", status_code=503,
                          failures=[{"rule": "status", "message": "Expected a 2xx status, got 503"}], changes=[])
        db.add(r)
        db.flush()
        db.add(MonitorResponseSample(workspace_id=m.workspace_id, monitor_id=m.id, result_id=r.id,
                                     content_type="application/json", headers={"retry-after": "120"},
                                     body_excerpt='{"message": "Scheduled maintenance"}'))
        db.commit()
        rid = str(r.id)
    finally:
        db.close()
    d = client.get(f"/api/v1/monitors/{mid}/results/{rid}", headers=H(ws)).json()["data"]["diagnosis"]
    assert d["code"] == "http_unavailable" and d["details"]["api_error_message"] == "Scheduled maintenance"
    assert "2 min" in d["headline"]
    lf = client.get(f"/api/v1/monitors/{mid}", headers=H(ws)).json()["data"]["last_failure"]
    assert lf["diagnosis"]["code"] == "http_unavailable"


def test_setup_step_failure_through_run_check(client, mock_api):
    owner, ws, client_id, project_id = _setup_workspace(client)
    mid = client.post("/api/v1/monitors", json={"name": "Account", "project_id": project_id, "url": f"{mock_api}/users/1",
                                                "failure_threshold": 5}, headers=H(ws)).json()["data"]["id"]
    from app.core.database import SessionLocal
    from app.models import Monitor
    from app.services.setup_step import seal

    public, enc = seal({"name": "Login", "method": "POST", "url": f"{mock_api}/v1/auth/login",
                        "body": json.dumps({"password": "hunter2-pass"}), "body_content_type": "application/json",
                        "extract": [{"var": "token", "path": "token"}]})
    db = SessionLocal()
    try:
        m = db.get(Monitor, uuid.UUID(mid))
        m.setup_step, m.setup_step_encrypted = public, enc
        db.commit()
    finally:
        db.close()
    d = _run(mid, httpx.MockTransport(respond(401, {"error": "invalid_credentials"})))
    assert d["code"] == "setup_step_failed" and d["details"]["setup_step"]["status_code"] == 401
    assert "hunter2" not in json.dumps(d)


def test_monitor_test_endpoint_returns_diagnosis(client, mock_api):
    owner, ws, *_ = _setup_workspace(client)
    MockState.mode = "fail500"
    r = client.post("/api/v1/monitors/test", json={"url": f"{mock_api}/users/1"}, headers=H(ws))
    assert r.status_code == 200, r.text
    assert r.json()["data"]["diagnosis"]["code"] == "http_server_error"
