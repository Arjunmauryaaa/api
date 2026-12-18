"""Universal API import: parsers, secrecy, commit, limits, credential hand-off, isolation."""
import asyncio
import json
import uuid
from pathlib import Path

import pytest

from tests.conftest import latest_email, make_user, make_workspace

FIX = Path(__file__).parent / "fixtures" / "imports"
SAMPLE = "http://127.0.0.1:8099"


def H(ws):  # noqa: N802
    return {"X-Workspace-Id": ws}


def fx(name: str) -> bytes:
    return (FIX / name).read_bytes()


def parse(raw, filename=None, env=None):
    from app.services.importers import parse_any

    return parse_any(raw, filename, env)


# ====================================================================== parsers
def test_postman_folders_variables_and_auth_inheritance():
    r = parse(fx("postman_collection.json"), "postman_collection.json")
    assert r.format == "postman" and r.title == "Sample Shop API"
    by = {c.name: c for c in r.candidates}
    assert set(by) == {"List orders", "Get order", "Create order", "My account", "List products", "Health check"}
    assert by["List orders"].folder == ["Orders"]
    assert by["My account"].auth_scheme_id == "postman:collection" and by["My account"].auth_type == "bearer"
    assert by["List products"].auth_scheme_id == "postman:folder:Catalog" and by["List products"].auth_type == "api_key"
    assert by["Health check"].auth_scheme_id is None  # noauth wins over the folder
    assert r.auth_schemes["postman:folder:Catalog"].header_name == "X-API-Key"
    assert by["Get order"].resolved_url == f"{SAMPLE}/v1/orders/1"
    assert by["List products"].query == [{"name": "limit", "value": "3"}]
    assert by["List orders"].example_response and by["Create order"].expected_status == 201
    assert by["Create order"].content_type == "application/json"
    assert r.auth_schemes["postman:collection"].value_found is False
    assert r.auth_schemes["postman:folder:Catalog"].value_found is False


def test_postman_environment_file_fills_variables():
    r = parse(fx("postman_collection.json"), "c.json", fx("postman_environment.json"))
    assert r.variables["apiKey"]["value"] == "demo-key" and r.variables["apiKey"]["secret"]
    assert r.auth_schemes["postman:folder:Catalog"].value_found is True


def test_postman_v20_auth_dict_form():
    doc = {"info": {"name": "v2.0", "schema": "https://schema.getpostman.com/json/collection/v2.0.0/collection.json"},
           "auth": {"type": "basic", "basic": {"username": "u", "password": "p"}},
           "item": [{"name": "Ping", "request": {"url": "https://api.example.com/ping", "method": "GET"}}]}
    r = parse(json.dumps(doc))
    c = r.candidates[0]
    assert c.auth_type == "basic" and r.secrets["auth"][c.auth_scheme_id] == {"username": "u", "password": "p"}


def test_openapi_31_yaml_servers_params_refs_and_remote_refs_not_fetched(monkeypatch):
    import httpx

    def boom(*a, **k):
        raise AssertionError("remote $ref must never be fetched")

    monkeypatch.setattr(httpx.Client, "send", boom)
    monkeypatch.setattr(httpx.AsyncClient, "send", boom)
    r = parse(fx("openapi31.yaml"), "openapi31.yaml")
    assert r.format == "openapi" and r.title == "Weather Partner API"
    assert r.base_urls == ["https://eu.weather.example.com/v2"]
    by = {c.name: c for c in r.candidates}
    assert "ignored" not in by  # OPTIONS is not monitored
    f = by["City forecast"]
    assert f.resolved_url == "https://eu.weather.example.com/v2/forecast/Pune" and f.query == [{"name": "days", "value": "3"}]
    assert f.folder == ["Forecasts"] and f.auth_type == "bearer" and f.expected_status == 200
    schema = f.response_schema
    assert schema["required"] == ["city", "days"] and schema["properties"]["days"]["items"]["required"] == ["date", "high"]
    assert schema["properties"]["next"] == {}  # self-reference cut
    st = by["Station details"]
    assert "{{stationId}}" in st.url_template and r.variables["stationId"]["value"] is None
    assert any("stationId" in w for w in st.warnings)
    assert st.expected_status == 200  # lowest 2xx of {204, 200}
    assert st.response_schema is None  # remote $ref not fetched
    assert any("other files or websites" in w for w in r.warnings)
    assert by["Ping"].auth_scheme_id is None  # security: [] overrides global


def test_swagger2_host_basepath_security_and_cycles():
    r = parse(fx("swagger2.json"), "swagger2.json")
    assert r.format == "swagger"
    by = {c.name: c for c in r.candidates}
    assert by["List invoices"].resolved_url == "https://billing.example.com/api/invoices"
    assert by["List invoices"].query == [{"name": "page", "value": "1"}]
    assert by["List invoices"].auth_type == "api_key" and r.auth_schemes["spec:key"].header_name == "X-Billing-Key"
    assert by["Pay invoice"].resolved_url.endswith("/invoices/inv_42/pay") and by["Pay invoice"].expected_status == 201
    assert json.loads(by["Pay invoice"].body) == {"amount": 12.5}
    inv = by["Get invoice"].response_schema
    assert inv["required"] == ["id", "amount"] and inv["properties"]["lines"]["items"]["properties"]["invoice"] == {}
    assert by["Status"].auth_scheme_id is None and by["Status"].response_schema is None


def test_ref_cycle_direct_does_not_hang():
    doc = {"openapi": "3.0.3", "info": {"title": "Loop"}, "servers": [{"url": "https://x.example.com"}],
           "components": {"schemas": {"A": {"$ref": "#/components/schemas/B"}, "B": {"$ref": "#/components/schemas/A"}}},
           "paths": {"/a": {"get": {"responses": {"200": {"description": "ok", "content": {"application/json": {"schema": {"$ref": "#/components/schemas/A"}}}}}}}}}
    r = parse(json.dumps(doc))
    assert r.candidates[0].response_schema is None


def test_yaml_safety():
    from app.services.importers import ImportFailed

    evil = "openapi: 3.0.0\ninfo: !!python/object/apply:os.system ['echo pwned']\npaths: {}\n"
    with pytest.raises(ImportFailed) as e:
        parse(evil, "x.yaml")
    assert e.value.code == "UNSAFE_YAML"
    lines = ["openapi: 3.0.0", "n0: &n0 [x, x, x, x, x, x, x, x, x]"]
    for i in range(1, 30):  # "billion laughs": 9^29 nodes if expanded
        lines.append(f"n{i}: &n{i} [" + ", ".join([f"*n{i - 1}"] * 9) + "]")
    lines.append("paths: {}")
    with pytest.raises(ImportFailed) as e:
        parse("\n".join(lines), "bomb.yaml")
    assert e.value.code == "UNSAFE_YAML"


def test_har_dedupes_skips_static_and_strips_cookies():
    r = parse(fx("recording.har"), "recording.har")
    assert r.format == "har"
    urls = [(c.method, c.resolved_url) for c in r.candidates]
    assert urls == [("GET", f"{SAMPLE}/v1/account"), ("GET", f"{SAMPLE}/v1/orders/1"), ("POST", f"{SAMPLE}/v1/orders")]
    acct = r.candidates[0]
    assert acct.auth_type == "bearer" and r.secrets["auth"][acct.auth_scheme_id] == {"token": "demo-token"}
    dumped = json.dumps([c.to_dict() for c in r.candidates])
    assert "s3cr3t-cookie-value" not in dumped and "demo-token" not in dumped
    assert [h["name"] for h in acct.headers] == ["Accept"]
    assert any("Skipped 3" in w for w in r.warnings)


def test_curl_many_commands_and_continuations():
    r = parse(fx("commands.curl.txt"), "commands.curl.txt")
    assert r.format == "curl" and len(r.candidates) == 4
    health, products, create, me = r.candidates
    assert health.method == "GET" and health.resolved_url == f"{SAMPLE}/v1/health"
    assert products.query == [{"name": "limit", "value": "2"}] and products.auth_type == "api_key"
    assert [h["name"] for h in products.headers] == ["Accept"]
    assert create.method == "POST" and json.loads(create.body) == {"total": 12, "customer": "Ops"}
    assert me.auth_type == "basic" and r.secrets["auth"][me.auth_scheme_id] == {"username": "alice", "password": "wonderland"}


def test_curl_mixed_with_pasted_links():
    text = (
        'curl -X GET "http://127.0.0.1:8099/v1/orders"\n'
        "curl http://127.0.0.1:8099/v1/products \\\n  -H 'X-API-Key: demo-key'\n"
        "\nLinks from the doc:\n- Health -> http://127.0.0.1:8099/v1/health\nGET http://127.0.0.1:8099/v1/orders\n"
    )
    r = parse(text)
    assert r.format == "curl"
    assert [(c.method, c.resolved_url) for c in r.candidates] == [
        ("GET", f"{SAMPLE}/v1/orders"),
        ("GET", f"{SAMPLE}/v1/products"),
        ("GET", f"{SAMPLE}/v1/health"),
    ]
    assert r.candidates[1].auth_type == "api_key" and r.candidates[2].name == "Health"


def test_insomnia_export():
    doc = {
        "_type": "export",
        "__export_format": 4,
        "resources": [
            {"_id": "wrk_1", "_type": "workspace", "name": "Shop"},
            {"_id": "env_1", "_type": "environment", "parentId": "wrk_1", "data": {"base": "http://127.0.0.1:8099", "tok": "demo-token"}},
            {"_id": "fld_1", "_type": "request_group", "parentId": "wrk_1", "name": "Account",
             "authentication": {"type": "bearer", "token": "{{ _.tok }}"}},
            {"_id": "req_1", "_type": "request", "parentId": "fld_1", "name": "Me", "method": "GET", "url": "{{ _.base }}/v1/account", "headers": []},
            {"_id": "req_2", "_type": "request", "parentId": "wrk_1", "name": "Health", "method": "GET", "url": "{{ _.base }}/v1/health",
             "authentication": {}, "headers": []},
        ],
    }
    r = parse(json.dumps(doc), "insomnia.json")
    assert r.format == "insomnia"
    by = {c.name: c for c in r.candidates}
    assert by["Me"].resolved_url == f"{SAMPLE}/v1/account" and by["Me"].auth_type == "bearer"
    assert by["Health"].auth_type in (None, "none")
    assert "demo-token" not in json.dumps([c.__dict__ for c in r.candidates], default=str)


def test_csv_with_and_without_header_row():
    r = parse(fx("endpoints.csv"), "endpoints.csv")
    assert r.format == "csv" and [c.name for c in r.candidates] == ["Health", "Orders list", "First order", "Products"]
    assert r.candidates[0].max_latency_ms == 800 and r.candidates[0].headers == [{"name": "Accept", "value": "application/json"}]
    assert r.candidates[3].auth_type == "api_key"
    assert any("Row 5" in w for w in r.warnings)
    r2 = parse("Billing ping;https://api.example.com/ping;201\nOrders;https://api.example.com/orders;200\n", "sheet.csv")
    assert [(c.name, c.expected_status) for c in r2.candidates] == [("Billing ping", 201), ("Orders", 200)]


def test_plain_text_urls_and_method_prefixes():
    r = parse(fx("pasted.txt"), "pasted.txt")
    assert r.format == "text"
    got = [(c.method, c.resolved_url, c.name) for c in r.candidates]
    assert ("POST", f"{SAMPLE}/v1/orders", "Create order, used by checkout") in got
    assert ("GET", f"{SAMPLE}/v1/orders", "Orders list") in got
    assert ("GET", "https://status.example.com/api/v2/summary.json", "Status page") in got
    assert len(got) == 5  # duplicate merged, mailto ignored


def test_autodetect_ignores_extension():
    assert parse(fx("swagger2.json"), "notes.txt").format == "swagger"
    assert parse(fx("postman_collection.json"), "export.yaml").format == "postman"
    assert parse(fx("commands.curl.txt"), "data.json").format == "curl"
    assert parse(fx("openapi31.yaml"), "spec.txt").format == "openapi"
    assert parse(fx("recording.har"), "x.json").format == "har"


def test_limits_and_friendly_errors():
    from app.services.importers import ImportFailed

    with pytest.raises(ImportFailed) as e:
        parse(b"x" * (5 * 1024 * 1024 + 1))
    assert e.value.code == "FILE_TOO_LARGE"
    many = "\n".join(f"https://api.example.com/e{i}" for i in range(501))
    with pytest.raises(ImportFailed) as e:
        parse(many)
    assert e.value.code == "TOO_MANY_ENDPOINTS" and "500" in e.value.message
    with pytest.raises(ImportFailed) as e:
        parse(fx("postman_environment.json"))
    assert e.value.code == "ENVIRONMENT_ONLY"
    with pytest.raises(ImportFailed) as e:
        parse("just some words, no links at all")
    assert e.value.code == "NO_ENDPOINTS"


def test_secrets_lifted_out_of_query_and_body():
    r = parse("curl 'https://api.example.com/login?api_key=abcdef123456' -d '{\"user\":\"a\",\"password\":\"hunter2\"}'")
    dumped = json.dumps([c.to_dict() for c in r.candidates])
    assert "abcdef123456" not in dumped and "hunter2" not in dumped
    assert r.variables["body_password"]["secret"] and r.variables["query_api_key"]["value"] == "abcdef123456"


def test_suggestions_use_validator_format():
    from app.services.import_checks import checks_for, latency_budget, suggest
    from app.services.response_validator import Expectations, evaluate

    assert latency_budget(120) == 800 and latency_budget(300) == 900 and latency_budget(301) == 1000
    cand = {"expected_status": 200, "response_schema": None, "example_response": None, "max_latency_ms": None}
    sample = {"status": 200, "latency_ms": 300, "content_type": "application/json", "keys": {"id": "integer", "name": "string"},
              "json": True, "inferred_schema": {"type": "object", "required": ["id"], "properties": {"id": {"type": "number"}}}}
    items = suggest(cand, sample, schema_allowed=True)
    labels = [i["label"] for i in items]
    assert "Responds with status 200" in labels and "Responds within 900 ms" in labels and "Response includes `id` (number)" in labels
    basic, rec, strict = (checks_for(items, p) for p in ("basic", "recommended", "strict"))
    assert basic["expected_statuses"] == [200] and basic["max_response_ms"] is None and not basic["assertions"]
    assert rec["max_response_ms"] == 900 and len(rec["assertions"]) == 2 and rec["json_schema"] is None
    assert strict["json_schema"] and strict["expected_content_type"] == "application/json"
    ev = evaluate(transport_ok=True, error_type=None, error_message=None, status_code=200, latency_ms=50,
                  headers={"content-type": "application/json"}, body=b'{"id": 1, "name": "x"}', truncated=False,
                  exp=Expectations(**strict))
    assert ev.outcome == "up", ev.failures


# ====================================================================== API
def _ws(client, plan=None):
    make_user(client, "Bea Analyst")
    ws = make_workspace(client, "Import Agency")
    c = client.post("/api/v1/clients", json={"name": "Acme"}, headers=H(ws)).json()["data"]["id"]
    if plan:
        r = client.post("/api/v1/billing/checkout", json={"plan_code": plan}, headers=H(ws))
        client.post(f"/api/v1/billing/sandbox/checkout/{r.json()['data']['checkout_id']}/complete", json={"outcome": "success"}, headers=H(ws))
    return ws, c


def _mock_collection(mock_api):
    """Targets the test mock API: /users/1 (open) and /auth-check (needs Bearer s3cret-token)."""
    return json.dumps({
        "info": {"name": "Mock", "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json"},
        "variable": [{"key": "base", "value": mock_api}, {"key": "token", "value": ""}],
        "item": [
            {"name": "Users", "item": [{"name": "User one", "request": {"method": "GET", "url": "{{base}}/users/1"}}]},
            {"name": "Secure", "auth": {"type": "bearer", "bearer": [{"key": "token", "value": "{{token}}"}]},
             "item": [{"name": "Auth check", "request": {"method": "GET", "url": "{{base}}/auth-check"}},
                      {"name": "Auth check 2", "request": {"method": "GET", "url": "{{base}}/auth-check?x=2"}}]},
            {"name": "Internal", "request": {"method": "GET", "url": "http://10.0.0.5/admin"}},
            {"name": "Needs id", "request": {"method": "GET", "url": "{{base}}/users/{{userId}}"}},
        ],
    }).encode()


def _upload(client, ws, raw: bytes, name="collection.json", env: bytes | None = None):
    files = {"file": (name, raw, "application/json")}
    if env:
        files["environment"] = ("env.json", env, "application/json")
    return client.post("/api/v1/imports/parse", files=files, headers=H(ws))


def test_parse_endpoint_hides_secrets(client, mock_api):
    ws, _ = _ws(client)
    r = _upload(client, ws, fx("recording.har"), "recording.har")
    assert r.status_code == 201, r.text
    assert "demo-token" not in r.text and "s3cr3t-cookie-value" not in r.text
    d = r.json()["data"]
    assert d["format"] == "har" and d["stats"]["endpoints"] == 3
    assert d["auth_schemes"][0]["value_found"] is True and d["auth_schemes"][0]["type"] == "bearer"
    r = _upload(client, ws, fx("postman_collection.json"), env=fx("postman_environment.json"))
    assert r.status_code == 201 and "demo-key" not in r.text
    var = next(v for v in r.json()["data"]["variables"] if v["name"] == "apiKey")
    assert var["secret"] and var["value"] is None and var["value_preview"] and var["value_preview"] != "demo-key"
    from sqlalchemy import text

    from app.core.database import SessionLocal

    db = SessionLocal()
    rows = db.execute(text("SELECT candidates::text, meta::text, coalesce(secrets_encrypted, '') FROM import_sessions")).all()
    db.close()
    assert rows and all("demo-key" not in a + b + c and "demo-token" not in a + b + c for a, b, c in rows)
    r = client.post("/api/v1/imports/parse", json={"text": fx("commands.curl.txt").decode()}, headers=H(ws))
    assert r.status_code == 201 and r.json()["data"]["format"] == "curl" and "wonderland" not in r.text
    r = client.post("/api/v1/imports/parse", json={"text": "nothing to see"}, headers=H(ws))
    assert r.status_code == 400 and r.json()["error"]["code"] == "NO_ENDPOINTS"
    r = _upload(client, ws, b"x" * (5 * 1024 * 1024 + 10), "big.txt")
    assert r.status_code == 413 and r.json()["error"]["code"] == "FILE_TOO_LARGE"


def test_parse_from_url_is_ssrf_safe(client, mock_api):
    ws, _ = _ws(client)
    r = client.post("/api/v1/imports/parse", json={"url": "http://169.254.169.254/latest/openapi.json"}, headers=H(ws))
    assert r.status_code == 400 and r.json()["error"]["code"] == "BLOCKED_DESTINATION"
    r = client.post("/api/v1/imports/parse", json={"url": f"{mock_api}/users/1"}, headers=H(ws))
    assert r.status_code == 400 and r.json()["error"]["code"] in ("UNKNOWN_FORMAT", "NO_ENDPOINTS")


def test_commit_creates_monitors_with_credentials_and_skips(client, mock_api):
    ws, c = _ws(client, plan="agency")
    d = _upload(client, ws, _mock_collection(mock_api)).json()["data"]
    keys = {x["name"]: x["key"] for x in d["candidates"]}
    secure = next(s for s in d["auth_schemes"] if s["type"] == "bearer")
    assert secure["count"] == 2 and not secure["value_found"]
    r = client.post(f"/api/v1/imports/{d['import_id']}/sample", json={"keys": [keys["User one"], keys["Auth check"], keys["Internal"]]}, headers=H(ws))
    assert r.status_code == 200, r.text
    res = {x["key"]: x for x in r.json()["data"]["results"]}
    assert res[keys["User one"]]["state"] == "ok" and res[keys["User one"]]["status_code"] == 200
    assert "Responds with status 200" in [s["label"] for s in res[keys["User one"]]["suggestions"]]
    assert res[keys["Auth check"]]["state"] == "needs_credentials"
    assert res[keys["Internal"]]["state"] == "blocked"
    body = {
        "client_id": c, "new_project": {"name": "Mock API"}, "preset": "recommended", "interval_seconds": 300,
        "credentials": {secure["id"]: {"token": "s3cret-token"}},
        "endpoints": [{"key": k, "enabled": True} for k in keys.values()],
    }
    r = client.post(f"/api/v1/imports/{d['import_id']}/commit", json=body, headers=H(ws))
    assert r.status_code == 201, r.text
    out = r.json()["data"]
    assert sorted(x["name"] for x in out["created"]) == ["Auth check", "Auth check 2", "Needs id", "User one"]
    reasons = {x["name"]: x["reason"] for x in out["skipped"]}
    assert "Blocked" in reasons["Internal"] and "Needs id" not in reasons
    # an unknown value never blocks: the endpoint waits in "Needs details" (paused, never scheduled)
    waiting = {x["name"]: x for x in out["needs_credentials"]}
    assert list(waiting) == ["Needs id"] and waiting["Needs id"]["missing_values"] == ["userId"]
    assert waiting["Needs id"]["setup_state"] == "needs_input"
    assert "s3cret-token" not in r.text
    mons = client.get("/api/v1/monitors", headers=H(ws)).json()["data"]
    user_one = next(m for m in mons if m["name"] == "User one")
    detail = client.get(f"/api/v1/monitors/{user_one['id']}", headers=H(ws)).json()["data"]
    assert detail["expected_statuses"] == [200] and detail["max_response_ms"] >= 800
    assert {a["path"] for a in detail["assertions"]} >= {"userId", "name"}
    assert client.post(f"/api/v1/monitors/{user_one['id']}/run-now", headers=H(ws)).json()["data"]["outcome"] == "up"
    auth_m = next(m for m in mons if m["name"] == "Auth check")
    assert client.post(f"/api/v1/monitors/{auth_m['id']}/run-now", headers=H(ws)).json()["data"]["outcome"] == "up"
    r = client.post(f"/api/v1/imports/{d['import_id']}/commit", json=body, headers=H(ws))
    assert r.status_code == 201 and r.json()["data"]["created"] == []  # no duplicates
    from app.core.database import SessionLocal
    from app.models import AuditLog

    db = SessionLocal()
    assert db.query(AuditLog).filter(AuditLog.action == "monitors.imported", AuditLog.workspace_id == uuid.UUID(ws)).count() >= 1
    db.close()


def test_entitlement_402_and_partial(client, mock_api):
    ws, c = _ws(client)  # free plan: 3 monitors
    text = "\n".join(f"{mock_api}/users/1?n={i}" for i in range(5))
    d = client.post("/api/v1/imports/parse", json={"text": text}, headers=H(ws)).json()["data"]
    assert d["plan"]["remaining"] == 3 and len(d["candidates"]) == 5
    p = client.post("/api/v1/projects", json={"client_id": c, "name": "P"}, headers=H(ws)).json()["data"]["id"]
    body = {"client_id": c, "project_id": p, "preset": "basic", "interval_seconds": 60,
            "endpoints": [{"key": x["key"], "enabled": True} for x in d["candidates"]]}
    r = client.post(f"/api/v1/imports/{d['import_id']}/commit", json=body, headers=H(ws))
    assert r.status_code == 402 and r.json()["error"]["details"]["remaining"] == 3
    r = client.post(f"/api/v1/imports/{d['import_id']}/commit", json={**body, "partial": True}, headers=H(ws))
    assert r.status_code == 201, r.text
    out = r.json()["data"]
    assert len(out["created"]) == 3 and len(out["skipped"]) == 2 and "limit" in out["skipped"][0]["reason"]
    assert out["interval_seconds"] == 300  # clamped to the free plan's minimum


def test_needs_credentials_never_scheduled_then_flips_ready(client, mock_api):
    from app.core.database import SessionLocal
    from app.models import Monitor, ScheduledJob
    from app.services.check_runner import run_check
    from app.workers.runner import schedule_due_checks

    ws, c = _ws(client, plan="developer")
    me = client.get("/api/v1/auth/me").json()["data"]
    d = _upload(client, ws, _mock_collection(mock_api)).json()["data"]
    secure = next(s for s in d["auth_schemes"] if s["type"] == "bearer")
    keys = [x["key"] for x in d["candidates"] if x["auth_scheme_id"] == secure["id"]]
    body = {"client_id": c, "new_project": {"name": "Secure"}, "credentials": {secure["id"]: "ask_developer"},
            "endpoints": [{"key": k, "enabled": True} for k in keys]}
    out = client.post(f"/api/v1/imports/{d['import_id']}/commit", json=body, headers=H(ws)).json()["data"]
    assert len(out["needs_credentials"]) == 2
    ids = [x["monitor_id"] for x in out["needs_credentials"]]
    pending = client.get("/api/v1/monitors", params={"setup_state": "needs_credentials"}, headers=H(ws)).json()
    assert pending["meta"]["total"] == 2 and pending["data"][0]["setup_auth"]["type"] == "bearer"
    assert client.get("/api/v1/monitors-setup/summary", headers=H(ws)).json()["data"]["needs_credentials"] == 2
    # even if forced due, the scheduler and all check paths refuse it
    db = SessionLocal()
    for m in db.query(Monitor).filter(Monitor.id.in_([uuid.UUID(i) for i in ids])):
        m.is_paused = False
        m.next_check_at = None
    db.commit()
    schedule_due_checks()
    assert db.query(ScheduledJob).filter(ScheduledJob.monitor_id.in_([uuid.UUID(i) for i in ids])).count() == 0
    assert asyncio.run(run_check(db, uuid.UUID(ids[0]), trigger="manual")) is None
    db.close()
    r = client.post(f"/api/v1/monitors/{ids[0]}/run-now", headers=H(ws))
    assert r.status_code == 409 and r.json()["error"]["code"] == "NEEDS_CREDENTIALS"
    assert client.post(f"/api/v1/monitors/{ids[0]}/resume", headers=H(ws)).status_code == 409
    # hand-off email: link to the credentials page, never secrets
    r = client.post("/api/v1/monitors/credential-requests",
                    json={"monitor_ids": ids, "emails": [me["email"]], "message": "Token is in 1Password"}, headers=H(ws))
    assert r.status_code == 200, r.text
    mail = latest_email(me["email"], "Sign-in details")
    assert "/app/monitors/credentials?ids=" in mail and "Auth check" in mail and "s3cret" not in mail
    r = client.post("/api/v1/monitors/credential-requests", json={"monitor_ids": ids, "emails": ["stranger@nowhere.io"]}, headers=H(ws))
    assert r.status_code == 400 and r.json()["error"]["code"] == "NOT_A_MEMBER"
    # bulk fill flips both to ready and schedules them
    r = client.post("/api/v1/monitors/credentials/bulk", json={"monitor_ids": ids, "auth": {"type": "bearer", "token": "s3cret-token"}},
                    headers=H(ws))
    assert r.status_code == 200 and r.json()["data"]["started"] == 2 and "s3cret-token" not in r.text
    detail = client.get(f"/api/v1/monitors/{ids[0]}", headers=H(ws)).json()["data"]
    assert detail["setup_state"] == "ready" and not detail["is_paused"] and detail["auth"]["configured"]
    schedule_due_checks()
    db = SessionLocal()
    assert db.query(ScheduledJob).filter(ScheduledJob.monitor_id.in_([uuid.UUID(i) for i in ids])).count() == 2
    db.close()
    assert client.post(f"/api/v1/monitors/{ids[0]}/run-now", headers=H(ws)).json()["data"]["outcome"] == "up"


def test_single_credentials_patch(client, mock_api):
    ws, c = _ws(client)
    d = _upload(client, ws, _mock_collection(mock_api)).json()["data"]
    secure = next(s for s in d["auth_schemes"] if s["type"] == "bearer")
    key = next(x["key"] for x in d["candidates"] if x["auth_scheme_id"] == secure["id"])
    out = client.post(f"/api/v1/imports/{d['import_id']}/commit", json={"client_id": c, "new_project": {"name": "S"},
                      "endpoints": [{"key": key, "enabled": True}]}, headers=H(ws)).json()["data"]
    mid = out["needs_credentials"][0]["monitor_id"]  # no value given = waits for a developer
    r = client.patch(f"/api/v1/monitors/{mid}/credentials", json={"auth": {"type": "bearer", "token": ""}}, headers=H(ws))
    assert r.status_code == 400
    r = client.patch(f"/api/v1/monitors/{mid}/credentials", json={"auth": {"type": "bearer", "token": "s3cret-token"}}, headers=H(ws))
    assert r.status_code == 200 and r.json()["data"]["setup_state"] == "ready" and r.json()["data"]["status"] == "pending"


def test_cross_workspace_404_and_viewer_forbidden(client, mock_api):
    ws, c = _ws(client)
    owner = client.get("/api/v1/auth/me").json()["data"]["email"]
    d = client.post("/api/v1/imports/parse", json={"text": f"{mock_api}/users/1"}, headers=H(ws)).json()["data"]
    key = d["candidates"][0]["key"]
    client.cookies.clear()
    make_user(client, "Other Owner")
    ws2 = make_workspace(client, "Other Agency")
    c2 = client.post("/api/v1/clients", json={"name": "B"}, headers=H(ws2)).json()["data"]["id"]
    assert client.get(f"/api/v1/imports/{d['import_id']}", headers=H(ws2)).status_code == 404
    r = client.post(f"/api/v1/imports/{d['import_id']}/commit", json={"client_id": c2, "new_project": {"name": "x"}, "endpoints": [{"key": key}]},
                    headers=H(ws2))
    assert r.status_code == 404
    client.cookies.clear()
    client.post("/api/v1/auth/login", json={"email": owner, "password": "Str0ngPassword!"})
    r = client.post(f"/api/v1/imports/{d['import_id']}/commit", json={"client_id": c2, "new_project": {"name": "x"}, "endpoints": [{"key": key}]},
                    headers=H(ws))
    assert r.status_code == 404  # client from another workspace
    from app.core.database import SessionLocal
    from app.models import WorkspaceMember

    db = SessionLocal()
    m = db.query(WorkspaceMember).filter(WorkspaceMember.workspace_id == uuid.UUID(ws)).one()
    m.role = "viewer"
    db.commit()
    db.close()
    assert client.post("/api/v1/imports/parse", json={"text": f"{mock_api}/users/1"}, headers=H(ws)).status_code == 403
    assert client.post(f"/api/v1/imports/{d['import_id']}/sample", json={"keys": [key]}, headers=H(ws)).status_code == 403
    assert client.post(f"/api/v1/imports/{d['import_id']}/commit", json={"client_id": c, "new_project": {"name": "x"}, "endpoints": [{"key": key}]},
                       headers=H(ws)).status_code == 403


def test_expired_session_is_gone(client, mock_api):
    from datetime import datetime, timedelta, timezone

    from app.core.database import SessionLocal
    from app.models import ImportSession

    ws, _ = _ws(client)
    d = client.post("/api/v1/imports/parse", json={"text": f"{mock_api}/users/1"}, headers=H(ws)).json()["data"]
    db = SessionLocal()
    s = db.get(ImportSession, uuid.UUID(d["import_id"]))
    s.expires_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    db.commit()
    db.close()
    assert client.get(f"/api/v1/imports/{d['import_id']}", headers=H(ws)).status_code == 410


# ====================================================================== request chaining
@pytest.fixture()
def org_api():
    """The sample API (scripts/sample_api.py) on a spare port: login -> token, groups, roles."""
    import importlib.util
    import sys
    import threading
    import time
    from http.server import ThreadingHTTPServer

    path = Path(__file__).resolve().parents[3] / "scripts" / "sample_api.py"
    spec = importlib.util.spec_from_file_location("sample_api_for_tests", path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules["sample_api_for_tests"] = mod
    spec.loader.exec_module(mod)
    mod.ORG.update({"tokens": {}, "groups": {}, "roles": {}, "next": 1})
    from app.core.config import get_settings

    srv = ThreadingHTTPServer(("127.0.0.1", 0), mod.Handler)
    st = get_settings()
    old_allow = st.ssrf_dev_allowlist
    st.ssrf_dev_allowlist = f"{old_allow},127.0.0.1:{srv.server_address[1]}".strip(",")
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    time.sleep(0.05)
    yield f"http://127.0.0.1:{srv.server_address[1]}", mod
    st.ssrf_dev_allowlist = old_allow
    srv.shutdown()


def test_script_parsing_patterns():
    from app.services.importers.chaining import parse_script

    rules = parse_script([
        "var jsonData = pm.response.json();",
        'pm.environment.set("token", jsonData.data.token);',
        "pm.collectionVariables.set('group_id', pm.response.json().data.items[0].id);",
        "const res = JSON.parse(responseBody);",
        'postman.setEnvironmentVariable("role_id", res["data"]["id"]);',
        'pm.globals.set("req", pm.response.headers.get("X-Request-Id"));',
        'let first = jsonData.data.list[2];',
        'pm.variables.set("third", first.name);',
        'postman.setGlobalVariable("plain", "fixed");',
        '// pm.environment.set("commented", jsonData.nope);',
        'pm.environment.set("computed", Date.now());',
        'pm.environment.set("str_id", String(jsonData.data.id));',
    ])
    got = {r["var"]: r for r in rules}
    assert got["token"] == {"var": "token", "source": "body", "path": "data.token"}
    assert got["group_id"]["path"] == "data.items[0].id"
    assert got["role_id"]["path"] == "data.id"
    assert got["req"] == {"var": "req", "source": "header", "header": "X-Request-Id"}
    assert got["third"]["path"] == "data.list[2].name"
    assert got["plain"] == {"var": "plain", "source": "literal", "value": "fixed"}
    assert got["str_id"]["path"] == "data.id"
    assert "commented" not in got and "computed" not in got


def test_chained_fixture_dependencies_and_inference():
    from app.services.importers.chaining import run_order

    r = parse(fx("chained_collection.json"), "chained_collection.json")
    by = {c.name: c for c in r.candidates}
    assert by["Login"].produces[0]["var"] == "token" and by["Create Group"].produces[0]["path"] == "data.id"
    assert by["Get Group"].inferred == {"group_id": "1"}  # from the saved example's original URL
    cands = [c.to_dict() for c in r.candidates]
    order, deps = run_order([by["Get Role"].key, by["Get Group"].key], cands, known={"baseUrl", "email", "password", "group_name", "role_name"})
    names = [next(c["name"] for c in cands if c["key"] == k) for k in order]
    # producers are pulled in and come first; Login before everything that needs the token
    assert names[0] == "Login" and names.index("Create Group") < names.index("Get Group")
    assert names.index("Create Role") < names.index("Get Role") and names.index("Create Group") < names.index("Create Role")
    assert ("role_id", by["Create Role"].key) in deps[by["Get Role"].key]


def test_insomnia_response_tag_chaining():
    import base64

    jp = base64.b64encode(b"$.data.token").decode()
    doc = {"_type": "export", "__export_format": 4, "resources": [
        {"_id": "wrk_1", "_type": "workspace", "name": "W"},
        {"_id": "req_login1", "_type": "request", "parentId": "wrk_1", "name": "Login", "method": "POST", "url": "https://api.x.io/login"},
        {"_id": "req_me", "_type": "request", "parentId": "wrk_1", "name": "Me", "method": "GET", "url": "https://api.x.io/me",
         "authentication": {"type": "bearer", "token": f"{{% response 'body', 'req_login1', 'b64::{jp}::46b', 'never', 60 %}}"}},
    ]}
    r = parse(json.dumps(doc), "i.json")
    by = {c.name: c for c in r.candidates}
    assert by["Login"].produces and by["Login"].produces[0]["path"] == "data.token"
    var = by["Login"].produces[0]["var"]
    assert by["Me"].auth_templates == ["{{" + var + "}}"]


def _chained_session(client, ws, base):
    d = _upload(client, ws, fx("chained_collection.json"), "chained_collection.json").json()["data"]
    keys = {x["name"]: x["key"] for x in d["candidates"]}
    return d, keys


def _run_all(client, ws, iid, keys, allow, base):
    r = client.post(f"/api/v1/imports/{iid}/run", json={"keys": keys, "allow_writes": allow, "base_url": base}, headers=H(ws))
    assert r.status_code == 200, r.text
    plan = r.json()["data"]
    for _ in range(50):
        r = client.post(f"/api/v1/imports/{iid}/run/next", json={"count": 3}, headers=H(ws))
        assert r.status_code == 200, r.text
        if r.json()["data"]["done"]:
            return plan, r.json()["data"]
    raise AssertionError("run never finished")


def test_parse_marks_chained_values_and_auto_sign_in(client, org_api):
    ws, c = _ws(client, plan="agency")
    d, keys = _chained_session(client, ws, org_api[0])
    v = {x["name"]: x for x in d["variables"]}
    assert v["group_id"]["resolution"] == "chained" and v["group_id"]["produced_by"]["name"] == "Create Group"
    assert v["group_id"]["produced_by"]["path"] == "data.id"
    assert v["token"]["resolution"] == "chained" and v["token"]["produced_by"]["runtime"] is True
    assert v["duplicate_role_id"]["resolution"] == "unknown" and v["duplicate_role_id"]["missing"]
    assert v["group_name"]["resolution"] == "filled" and not any(x["required"] for x in d["variables"])
    bearer = next(s for s in d["auth_schemes"] if s["type"] == "bearer")
    assert bearer["auto"]["from_name"] == "Login"
    assert "demo-pass" not in json.dumps(d)


def test_run_never_sends_writes_without_confirmation(client, org_api):
    base, mod = org_api
    ws, c = _ws(client, plan="agency")
    d, keys = _chained_session(client, ws, base)
    plan, out = _run_all(client, ws, d["import_id"], list(keys.values()), [], base)
    res = {x["name"]: x for x in out["results"]}
    for name in ("Login", "Create Group", "Create Role", "Update Role", "Delete Role"):
        assert res[name]["outcome"] == "skipped" and "change data" in res[name]["message"]
    assert mod.ORG["groups"] == {} and mod.ORG["roles"] == {} and mod.ORG["tokens"] == {}
    # reads that need the token are skipped because Login didn't run
    assert res["List Groups"]["outcome"] == "skipped" and "Login" in res["List Groups"]["message"]
    assert not any(p["will_run"] for p in plan["plan"] if not p["safe"])


def test_run_collection_chains_values_and_skips_failed_dependencies(client, org_api):
    base, mod = org_api
    ws, c = _ws(client, plan="agency")
    d, keys = _chained_session(client, ws, base)
    allow = [keys[n] for n in ("Login", "Create Group", "Create Role", "Update Role")]
    plan, out = _run_all(client, ws, d["import_id"], list(keys.values()), allow, base)
    res = {x["name"]: x for x in out["results"]}
    order = [x["name"] for x in out["results"]]
    assert order[0] == "Login"
    for name in ("Login", "Create Group", "List Groups", "Get Group", "Create Role", "Get Role", "Update Role"):
        assert res[name]["outcome"] == "passed", (name, res[name])
    gid = str(next(iter(mod.ORG["groups"].values()))["id"])
    assert {"var": "group_id", "value": gid, "from": "data.id"} in res["Create Group"]["captured"]
    tok = next(x for x in res["Login"]["captured"] if x["var"] == "token")
    assert tok["value"] != next(iter(mod.ORG["tokens"])) and "•" in tok["value"] or "*" in tok["value"]
    assert res["Delete Role"]["outcome"] == "skipped"  # never by default
    assert res["Get Duplicate Role"]["outcome"] == "skipped" and "duplicate_role_id" in res["Get Duplicate Role"]["message"]
    assert out["summary"]["passed"] == 7
    raw_tokens = list(mod.ORG["tokens"])
    sess = client.get(f"/api/v1/imports/{d['import_id']}", headers=H(ws)).text
    assert not any(t in sess for t in raw_tokens) and "demo-pass" not in sess
    # a failing producer makes its consumers skip with a reason
    mod.ORG["tokens"].clear()
    d2, keys2 = _chained_session(client, ws, base)
    r = client.post(f"/api/v1/imports/{d2['import_id']}/run",
                    json={"keys": [keys2["Create Group"], keys2["Get Group"]], "allow_writes": [keys2["Login"], keys2["Create Group"]],
                          "base_url": base, "variables": {"password": "wrong"}}, headers=H(ws))
    assert r.status_code == 200
    while True:
        o = client.post(f"/api/v1/imports/{d2['import_id']}/run/next", json={"count": 5}, headers=H(ws)).json()["data"]
        if o["done"]:
            break
    res2 = {x["name"]: x for x in o["results"]}
    assert res2["Login"]["outcome"] == "failed"
    assert res2["Create Group"]["outcome"] == "skipped" and "Login" in res2["Create Group"]["message"]


def test_commit_uses_sign_in_step_and_refreshes_tokens(client, org_api):
    from app.core.database import SessionLocal
    from app.models import Monitor
    from app.services.check_runner import run_check
    from app.workers.runner import schedule_due_checks
    from app.models import ScheduledJob

    base, mod = org_api
    ws, c = _ws(client, plan="agency")
    d, keys = _chained_session(client, ws, base)
    allow = [keys[n] for n in ("Login", "Create Group", "Create Role")]
    _run_all(client, ws, d["import_id"], [keys[n] for n in ("Get Group", "Get Role", "List Groups", "Get Duplicate Role")], allow, base)
    body = {"client_id": c, "new_project": {"name": "Org"}, "base_url": base, "interval_seconds": 300,
            "endpoints": [{"key": keys[n], "enabled": True} for n in ("List Groups", "Get Group", "Get Role", "Get Duplicate Role")]}
    r = client.post(f"/api/v1/imports/{d['import_id']}/commit", json=body, headers=H(ws))
    assert r.status_code == 201, r.text
    out = r.json()["data"]
    assert not out["skipped"], out["skipped"]
    created = {x["name"]: x for x in out["created"]}
    assert created["List Groups"]["signs_in_with"] == "Login"
    assert any("Login" in n for n in out["notes"]) and any("created by the test run" in n for n in out["notes"])
    waiting = {x["name"]: x for x in out["needs_credentials"]}
    assert waiting["Get Duplicate Role"]["missing_values"] == ["duplicate_role_id"]
    # IDs created by write steps in the run (Create Group / Create Role) are not frozen into addresses (A-02)
    assert waiting["Get Group"]["missing_values"] == ["group_id"] and waiting["Get Role"]["missing_values"] == ["role_id"]
    assert "demo-pass" not in r.text and not any(t in r.text for t in mod.ORG["tokens"])
    db = SessionLocal()
    lg = db.get(Monitor, uuid.UUID(created["List Groups"]["monitor_id"]))
    assert lg.setup_step["name"] == "Login" and lg.setup_step["extract"][0]["var"] == "token"
    assert "demo-pass" not in json.dumps(lg.setup_step) and "demo-pass" not in (lg.setup_step_encrypted or "")
    gg = db.get(Monitor, uuid.UUID(created["Get Group"]["monitor_id"]))
    assert "{{group_id}}" in gg.url and gg.setup_state == "needs_input" and gg.is_paused
    # each check signs in first: a token that expired is replaced by a fresh one
    for _ in range(2):
        res = asyncio.run(run_check(db, lg.id, trigger="manual"))
        assert res.outcome == "up", (res.error_message, res.failures)
        mod.ORG["tokens"].clear()  # every token so far is now invalid
    detail = client.get(f"/api/v1/monitors/{lg.id}", headers=H(ws)).json()["data"]
    assert detail["setup_step"]["name"] == "Login" and "demo-pass" not in json.dumps(detail)
    # broken sign-in -> a clear failure, not a crash
    mod.ORG["tokens"].clear()
    orig = mod.TOKEN_TTL_S
    mod.TOKEN_TTL_S = -1  # tokens are born expired
    res = asyncio.run(run_check(db, lg.id, trigger="manual"))
    mod.TOKEN_TTL_S = orig
    assert res.outcome == "down"
    # needs_input monitors are never scheduled until completed
    dup = uuid.UUID(waiting["Get Duplicate Role"]["monitor_id"])
    m = db.get(Monitor, dup)
    m.is_paused, m.next_check_at = False, None
    db.commit()
    schedule_due_checks()
    assert db.query(ScheduledJob).filter(ScheduledJob.monitor_id == dup).count() == 0
    assert asyncio.run(run_check(db, dup, trigger="manual")) is None
    db.close()
    r = client.post(f"/api/v1/monitors/{dup}/run-now", headers=H(ws))
    assert r.status_code == 409 and r.json()["error"]["code"] == "NEEDS_INPUT"
    summ = client.get("/api/v1/monitors-setup/summary", headers=H(ws)).json()["data"]
    assert summ["needs_input"] == 3 and summ["total"] >= 3
    rid = str(next(iter(mod.ORG["roles"].values()))["id"])
    r = client.post("/api/v1/monitors/setup/complete", json={"monitor_ids": [str(dup)], "values": {"duplicate_role_id": rid}}, headers=H(ws))
    assert r.status_code == 200 and r.json()["data"]["started"] == 1, r.text
    det = client.get(f"/api/v1/monitors/{dup}", headers=H(ws)).json()["data"]
    assert det["setup_state"] == "ready" and det["url"].endswith(f"/v1/roles/{rid}")
    assert client.post(f"/api/v1/monitors/{dup}/run-now", headers=H(ws)).json()["data"]["outcome"] == "up"


def test_setup_step_values_never_logged(client, org_api, caplog):
    import logging

    base, mod = org_api
    ws, c = _ws(client, plan="agency")
    d, keys = _chained_session(client, ws, base)
    caplog.set_level(logging.DEBUG)
    _run_all(client, ws, d["import_id"], [keys["List Groups"]], [keys["Login"]], base)
    out = client.post(f"/api/v1/imports/{d['import_id']}/commit", json={
        "client_id": c, "new_project": {"name": "Org"}, "base_url": base,
        "endpoints": [{"key": keys["List Groups"], "enabled": True}]}, headers=H(ws)).json()["data"]
    mid = out["created"][0]["monitor_id"]
    assert client.post(f"/api/v1/monitors/{mid}/run-now", headers=H(ws)).json()["data"]["outcome"] == "up"
    text = caplog.text
    assert "demo-pass" not in text and not any(t in text for t in mod.ORG["tokens"])
