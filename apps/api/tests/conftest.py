"""Test fixtures: a real PostgreSQL test database (pulseboard_test) and a controllable mock API."""
from __future__ import annotations

import json
import os
import re
import socket
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[3]
API_DIR = Path(__file__).resolve().parents[1]


def _free_port() -> int:
    s = socket.socket()
    s.bind(("127.0.0.1", 0))
    port = s.getsockname()[1]
    s.close()
    return port


MOCK_PORT = _free_port()


class MockState:
    mode = "ok"  # ok | fail500 | changed | down
    hits = 0
    webhooks: list[dict] = []


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):  # silence
        pass

    def _send(self, code: int, body: dict | str, ctype: str = "application/json", headers: dict | None = None):
        raw = (json.dumps(body) if isinstance(body, (dict, list)) else body).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(raw)))
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self):  # noqa: N802
        MockState.hits += 1
        if self.path.startswith("/users/1"):
            if MockState.mode == "fail500":
                return self._send(500, {"error": "internal"})
            if MockState.mode == "changed":
                return self._send(200, {"id": 101, "name": "Arjun", "email": "arjun@example.com", "active": True})
            return self._send(200, {"userId": 101, "name": "Arjun", "email": "arjun@example.com", "active": True})
        if self.path.startswith("/auth-check"):
            ok = self.headers.get("Authorization") == "Bearer s3cret-token"
            return self._send(200 if ok else 401, {"ok": ok})
        if self.path.startswith("/redirect-private"):
            return self._send(302, "", headers={"Location": "http://169.254.169.254/latest/meta-data/"})
        if self.path.startswith("/big"):
            return self._send(200, "x" * 3_000_000, "text/plain")
        return self._send(404, {"error": "not found"})

    def do_POST(self):  # noqa: N802
        length = int(self.headers.get("Content-Length") or 0)
        body = self.rfile.read(length)
        if self.path.startswith("/webhook"):
            MockState.webhooks.append({"headers": dict(self.headers), "body": body.decode()})
            return self._send(200, {"received": True})
        return self._send(404, {"error": "not found"})


@pytest.fixture(scope="session", autouse=True)
def _env():
    url = os.environ.get("TEST_DATABASE_URL")
    if not url:
        out = subprocess.check_output([sys.executable, str(ROOT / "scripts" / "devdb.py"), "start"], text=True).strip()
        url = out.splitlines()[-1].rsplit("/", 1)[0] + "/pulseboard_test"
    os.environ.update(
        {
            "DATABASE_URL": url,
            "APP_ENV": "test",
            "SECRET_KEY": "test-secret-key-0123456789abcdef0123456789",
            "SSRF_DEV_ALLOWLIST": f"127.0.0.1:{MOCK_PORT}",
            "REQUIRE_EMAIL_VERIFICATION": "true",
            "PAYMENT_PROVIDER": "sandbox",
            "PAYMENT_WEBHOOK_SECRET": "whsec_test",
            "SMTP_HOST": "",
            "RETRY_DELAY_SECONDS": "1",
        }
    )
    from app.core.config import get_settings
    from app.core.database import reset_engine

    get_settings.cache_clear()
    reset_engine()
    # Fresh schema through the real migrations.
    from sqlalchemy import create_engine, text

    eng = create_engine(url)
    with eng.begin() as c:
        c.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public;"))
    eng.dispose()
    subprocess.check_call([sys.executable, "-m", "alembic", "upgrade", "heads"], cwd=API_DIR, env=os.environ.copy(),
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    yield


@pytest.fixture(scope="session")
def mock_api():
    srv = ThreadingHTTPServer(("127.0.0.1", MOCK_PORT), Handler)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    time.sleep(0.1)
    yield f"http://127.0.0.1:{MOCK_PORT}"
    srv.shutdown()


@pytest.fixture(autouse=True)
def _reset_state():
    MockState.mode = "ok"
    MockState.webhooks.clear()
    from app.core import ratelimit

    ratelimit.reset()
    yield


@pytest.fixture()
def client():
    from fastapi.testclient import TestClient

    from app.main import create_app

    with TestClient(create_app()) as c:
        yield c


def latest_email(to: str, contains: str = "") -> str:
    from sqlalchemy import select

    from app.core.database import SessionLocal
    from app.models import EmailOutbox

    db = SessionLocal()
    try:
        rows = db.execute(
            select(EmailOutbox).where(EmailOutbox.to_address == to).order_by(EmailOutbox.created_at.desc())
        ).scalars()
        for r in rows:
            if contains in r.subject or contains in r.body_text:
                return r.body_text
        raise AssertionError(f"no email to {to} containing {contains!r}")
    finally:
        db.close()


def token_from(text: str) -> str:
    m = re.search(r"token=([A-Za-z0-9_\-]+)", text)
    assert m, text
    return m.group(1)


_counter = {"n": 0}


def make_user(client, name: str = "Asha Rao") -> dict:
    """Sign up + verify; returns {email, cookies}."""
    _counter["n"] += 1
    email = f"user{_counter['n']}_{int(time.time() * 1000)}@agencymail.io"
    r = client.post("/api/v1/auth/signup", json={"full_name": name, "email": email, "password": "Str0ngPassword!"})
    assert r.status_code == 200, r.text
    token = token_from(latest_email(email, "Verify"))
    r = client.post("/api/v1/auth/verify-email", json={"token": token})
    assert r.status_code == 200, r.text
    return {"email": email}


def make_workspace(client, name: str = "Acme Agency") -> str:
    r = client.post("/api/v1/workspaces", json={"name": name})
    assert r.status_code == 201, r.text
    return r.json()["data"]["id"]
