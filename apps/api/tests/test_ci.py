"""Workspace API keys + POST /api/v1/ci/run (run checks once from CI)."""
import json

from tests.conftest import MockState, make_user, make_workspace


def H(ws):  # noqa: N802
    return {"X-Workspace-Id": ws}


def _setup(client, mock_api):
    make_user(client)
    ws = make_workspace(client)
    c = client.post("/api/v1/clients", json={"name": "Acme"}, headers=H(ws)).json()["data"]["id"]
    p = client.post("/api/v1/projects", json={"client_id": c, "name": "Shop", "base_url": mock_api}, headers=H(ws)).json()["data"]["id"]
    for body in (
        {"name": "Users", "url": f"{mock_api}/users/1"},
        {"name": "Webhook", "url": f"{mock_api}/webhook", "method": "POST", "body": "{}", "body_content_type": "application/json", "allow_writes": True},
    ):
        r = client.post("/api/v1/monitors", json={**body, "project_id": p}, headers=H(ws))
        assert r.status_code == 201, r.text
    return ws, p


def _key(client, ws, **extra):
    r = client.post("/api/v1/api-keys", json={"name": "GitHub Actions", **extra}, headers=H(ws))
    assert r.status_code == 201, r.text
    return r.json()["data"]


def test_api_keys_are_hashed_and_shown_once(client, mock_api):
    ws, _ = _setup(client, mock_api)
    k = _key(client, ws)
    assert k["key"].startswith("pbk_") and k["prefix"] == k["key"][:12] and k["scopes"] == ["checks:run"]
    listed = client.get("/api/v1/api-keys", headers=H(ws)).json()["data"]
    assert listed[0]["prefix"] == k["prefix"] and "key" not in listed[0]
    assert k["key"] not in json.dumps(listed)

    from app.core.database import SessionLocal
    from app.models import ApiKey

    db = SessionLocal()
    row = db.query(ApiKey).filter(ApiKey.prefix == k["prefix"]).one()
    assert row.key_hash != k["key"] and k["key"] not in row.key_hash
    db.close()

    assert client.delete(f"/api/v1/api-keys/{k['id']}", headers=H(ws)).status_code == 200
    client.cookies.clear()
    r = client.post("/api/v1/ci/run", json={}, headers={"Authorization": f"Bearer {k['key']}"})
    assert r.status_code == 401 and r.json()["error"]["code"] == "INVALID_API_KEY"


def test_ci_run_project_pass_fail_and_writes(client, mock_api):
    ws, p = _setup(client, mock_api)
    key = _key(client, ws)["key"]
    client.cookies.clear()  # CI has no browser session: the key alone authenticates
    auth = {"Authorization": f"Bearer {key}"}

    assert client.post("/api/v1/ci/run", json={"project_id": p}).status_code == 401
    assert client.post("/api/v1/ci/run", json={"project_id": p}, headers={"Authorization": "Bearer pbk_wrong"}).status_code == 401

    r = client.post("/api/v1/ci/run", json={"project_id": p}, headers=auth)
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    assert d["summary"]["ok"] is True and d["summary"]["passed"] == 1 and d["summary"]["skipped"] == 1
    web = next(c for c in d["checks"] if c["name"] == "Webhook")
    assert web["status"] == "skipped" and "allow_writes" in web["reason"]
    assert not MockState.webhooks  # the write method never ran

    r = client.post("/api/v1/ci/run", json={"project_id": p, "allow_writes": True}, headers={"X-Api-Key": key})
    d = r.json()["data"]
    assert d["summary"]["passed"] == 2 and len(MockState.webhooks) == 1

    MockState.mode = "fail500"
    d = client.post("/api/v1/ci/run", json={"project_id": p}, headers=auth).json()["data"]
    users = next(c for c in d["checks"] if c["name"] == "Users")
    assert d["summary"]["ok"] is False and users["status"] == "failed" and users["status_code"] == 500
    assert users["headline"].startswith("500") and users["who"]

    # nothing recorded: CI runs never create results or incidents
    from app.core.database import SessionLocal
    from app.models import Incident, MonitorResult, Project

    db = SessionLocal()
    import uuid

    assert db.query(MonitorResult).filter(MonitorResult.project_id == uuid.UUID(p)).count() == 0
    assert db.query(Incident).filter(Incident.project_id == uuid.UUID(p)).count() == 0
    assert db.get(Project, uuid.UUID(p)) is not None
    db.close()


def test_ci_base_url_override_is_ssrf_checked(client, mock_api):
    ws, p = _setup(client, mock_api)
    key = _key(client, ws)["key"]
    client.cookies.clear()
    auth = {"Authorization": f"Bearer {key}"}
    r = client.post("/api/v1/ci/run", json={"project_id": p, "base_url": "http://169.254.169.254"}, headers=auth)
    assert r.status_code == 400 and r.json()["error"]["code"] == "BLOCKED_DESTINATION"
    r = client.post("/api/v1/ci/run", json={"project_id": p, "base_url": "file:///etc/passwd"}, headers=auth)
    assert r.status_code in (400, 422)
    r = client.post("/api/v1/ci/run", json={"project_id": p, "base_url": mock_api + "/"}, headers=auth)
    d = r.json()["data"]
    assert d["summary"]["ok"] is True and d["checks"][next(i for i, c in enumerate(d["checks"]) if c["name"] == "Users")]["url"] == f"{mock_api}/users/1"


def test_ci_project_scoped_key_and_rate_limit(client, mock_api):
    ws, p = _setup(client, mock_api)
    other = client.post("/api/v1/projects", json={"client_id": client.get("/api/v1/clients", headers=H(ws)).json()["data"][0]["id"],
                                                  "name": "Other"}, headers=H(ws)).json()["data"]["id"]
    key = _key(client, ws, project_id=p)["key"]
    client.cookies.clear()
    auth = {"Authorization": f"Bearer {key}"}
    assert client.post("/api/v1/ci/run", json={"project_id": other}, headers=auth).status_code == 403
    codes = [client.post("/api/v1/ci/run", json={}, headers=auth).status_code for _ in range(12)]
    assert codes[0] == 200 and 429 in codes


def test_ci_run_an_import_spec(client, mock_api):
    ws, _ = _setup(client, mock_api)
    key = _key(client, ws)["key"]
    client.cookies.clear()
    spec = {
        "openapi": "3.0.0", "info": {"title": "Shop API", "version": "1"},
        "servers": [{"url": "https://api.example.com"}],
        "paths": {
            "/users/1": {"get": {"summary": "Get user", "responses": {"200": {"description": "ok"}}}},
            "/users/{id}": {"get": {"summary": "User by id", "responses": {"200": {"description": "ok"}}}},
            "/webhook": {"post": {"summary": "Hook", "responses": {"200": {"description": "ok"}}}},
            "/missing": {"get": {"summary": "Gone", "responses": {"200": {"description": "ok"}}}},
        },
    }
    r = client.post("/api/v1/ci/run", json={"spec": json.dumps(spec), "base_url": mock_api},
                    headers={"Authorization": f"Bearer {key}"})
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    by = {c["name"]: c for c in d["checks"]}
    assert d["source"]["type"] == "import"
    assert by["Get user"]["status"] == "passed"
    assert by["Hook"]["status"] == "skipped" and not MockState.webhooks
    assert by["User by id"]["status"] == "skipped"
    assert by["Gone"]["status"] == "failed" and by["Gone"]["status_code"] == 404
    assert d["summary"]["ok"] is False
