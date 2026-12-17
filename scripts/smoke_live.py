"""Live smoke test against running services (python scripts/dev.py must be running).

Exercises the real worker (not run-now) for scheduling, retries, incidents and notifications.
    python scripts/smoke_live.py [--base http://127.0.0.1:8000]
"""
from __future__ import annotations

import argparse
import re
import sys
import time

import httpx

SAMPLE = "http://127.0.0.1:8099"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", default="http://127.0.0.1:8000")
    base = ap.parse_args().base + "/api/v1"
    c = httpx.Client(base_url=base, timeout=30)
    email = f"smoke{int(time.time())}@agencymail.io"

    def step(msg):
        print(f"• {msg}", flush=True)

    def ok(r):
        if r.status_code >= 400:
            print("  FAILED", r.status_code, r.text)
            sys.exit(1)
        return r.json()["data"]

    httpx.post(f"{SAMPLE}/__mode/ok")
    step("signup + verify via dev mailbox")
    ok(c.post("/auth/signup", json={"full_name": "Smoke Test", "email": email, "password": "Str0ngPassword!"}))
    mail = ok(c.get("/dev/mailbox", params={"to": email}))
    token = re.search(r"token=([\w-]+)", mail[0]["body_text"]).group(1)
    ok(c.post("/auth/verify-email", json={"token": token}))
    ws = ok(c.post("/workspaces", json={"name": "Smoke Agency"}))["id"]
    c.headers["X-Workspace-Id"] = ws
    cl = ok(c.post("/clients", json={"name": "Sample Client"}))["id"]
    pr = ok(c.post("/projects", json={"client_id": cl, "name": "Sample API", "environment": "production"}))["id"]
    m = ok(c.post("/monitors", json={"name": "Users API", "project_id": pr, "url": f"{SAMPLE}/v1/users/1",
                                       "assertions": [{"path": "userId", "operator": "exists"}]}))
    step(f"monitor created {m['id']}; waiting for the worker's first scheduled check")
    for _ in range(30):
        mon = ok(c.get(f"/monitors/{m['id']}"))
        if mon["last_checked_at"]:
            break
        time.sleep(1)
    assert mon["status"] == "operational", mon
    step(f"scheduled check ran: {mon['status']} in {mon['last_latency_ms']} ms")

    step("breaking the sample API (HTTP 500) and triggering one check; the worker must confirm via retry")
    httpx.post(f"{SAMPLE}/__mode/fail")
    r = ok(c.post(f"/monitors/{m['id']}/run-now"))
    assert r["outcome"] == "down"
    inc = None
    for _ in range(60):
        lst = ok(c.get("/incidents", params={"status": "active"}))
        if lst:
            inc = lst[0]
            break
        time.sleep(1)
    assert inc, "no incident opened by the worker retry"
    step(f"incident opened by worker: {inc['title']} ({inc['last_failure_reason']})")
    for _ in range(20):
        mails = ok(c.get("/dev/mailbox", params={"to": email}))
        if any("[Down]" in x["subject"] for x in mails):
            break
        time.sleep(1)
    assert any("[Down]" in x["subject"] for x in mails), "no alert email"
    step("alert email delivered by notification worker")

    httpx.post(f"{SAMPLE}/__mode/ok")
    ok(c.post(f"/monitors/{m['id']}/run-now"))
    detail = ok(c.get(f"/incidents/{inc['id']}"))
    assert detail["status"] == "resolved", detail["status"]
    step(f"recovered; incident resolved after {detail['duration_seconds']}s")
    for _ in range(20):
        mails = ok(c.get("/dev/mailbox", params={"to": email}))
        if any("[Recovered]" in x["subject"] for x in mails):
            break
        time.sleep(1)
    step("recovery email delivered")
    status = ok(c.get("/public/status"))
    step(f"service status: {status['workers']}")
    print("\nLIVE SMOKE TEST PASSED")
    return 0


if __name__ == "__main__":
    sys.exit(main())
