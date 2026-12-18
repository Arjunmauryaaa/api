"""Deep analytics: percentiles, uptime, apdex, bucketing, deltas, plan clamping, isolation, SLA, client-safe reports."""
import json
import time
import uuid
from datetime import datetime, timedelta, timezone

from tests.conftest import latest_email, make_user, make_workspace, token_from


def H(ws):  # noqa: N802
    return {"X-Workspace-Id": ws}


def upgrade(client, ws, plan="agency"):
    r = client.post("/api/v1/billing/checkout", json={"plan_code": plan}, headers=H(ws))
    cid = r.json()["data"]["checkout_id"]
    r = client.post(f"/api/v1/billing/sandbox/checkout/{cid}/complete", json={"outcome": "success"}, headers=H(ws))
    assert r.json()["data"]["subscription"]["effective_plan"] == plan


def add_results(rows):
    from app.core.database import SessionLocal
    from app.models import MonitorResult

    from app.services import rollups

    db = SessionLocal()
    try:
        db.add_all([MonitorResult(**r) for r in rows])
        db.flush()
        # results inserted directly bypass the check runner's rollup upsert: rebuild the touched workspaces
        for ws_id in {r["workspace_id"] for r in rows}:
            rollups.rebuild(db, workspace_id=ws_id)
        db.commit()
    finally:
        db.close()


def result(m, at, outcome, latency, **kw):
    base = dict(
        workspace_id=uuid.UUID(m["workspace_id"]), monitor_id=uuid.UUID(m["id"]), client_id=uuid.UUID(m["client_id"]),
        project_id=uuid.UUID(m["project_id"]), checked_at=at, outcome=outcome, latency_ms=latency,
        status_code=200 if outcome != "down" else 500, dns_ms=2, connect_ms=10, tls_ms=20,
        ttfb_ms=max(1, (latency or 40) - 40), response_bytes=1000, failures=[], changes=[],
    )
    base.update(kw)
    return base


LATS = [100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]
OUTCOMES = ["up"] * 5 + ["degraded", "degraded", "up", "up", "down"]


def setup(client, mock_api, plan="agency"):
    """Workspace with two clients; monitor m1 (client A, T=500ms) gets a known dataset."""
    owner = make_user(client, "Ana Lytics")
    ws = make_workspace(client, "Analytics Agency")
    if plan != "free":
        upgrade(client, ws, plan)
    c1 = client.post("/api/v1/clients", json={"name": "Client A"}, headers=H(ws)).json()["data"]["id"]
    c2 = client.post("/api/v1/clients", json={"name": "Client B"}, headers=H(ws)).json()["data"]["id"]
    p1 = client.post("/api/v1/projects", json={"client_id": c1, "name": "API A"}, headers=H(ws)).json()["data"]["id"]
    p2 = client.post("/api/v1/projects", json={"client_id": c2, "name": "API B"}, headers=H(ws)).json()["data"]["id"]
    r = client.post("/api/v1/monitors", json={"name": "Orders", "project_id": p1, "url": f"{mock_api}/users/1",
                                              "max_response_ms": 500}, headers=H(ws))
    assert r.status_code == 201, r.text
    m1 = r.json()["data"]
    m2 = client.post("/api/v1/monitors", json={"name": "Other", "project_id": p2, "url": f"{mock_api}/users/1"},
                     headers=H(ws)).json()["data"]
    m1["workspace_id"] = m2["workspace_id"] = ws
    now = datetime.now(timezone.utc)
    # current 24h window: 10 checks with known latencies; previous 24h window: 4 checks, 2 down
    rows = [result(m1, now - timedelta(minutes=5 * i + 1), OUTCOMES[i], LATS[i]) for i in range(10)]
    rows += [result(m1, now - timedelta(hours=24, minutes=30 + 60 * i), "down" if i < 2 else "up", 300) for i in range(4)]
    rows += [result(m2, now - timedelta(minutes=7), "up", 250)]
    add_results(rows)
    return {"owner": owner, "ws": ws, "c1": c1, "c2": c2, "p1": p1, "m1": m1, "m2": m2}


def test_percentiles_uptime_apdex_histogram_heatmap(client, mock_api):
    s = setup(client, mock_api)
    r = client.get(f"/api/v1/analytics/monitors/{s['m1']['id']}?range=24h", headers=H(s["ws"]))
    assert r.status_code == 200, r.text
    d = r.json()["data"]
    k = d["kpis"]
    assert k["checks"]["current"] == 10
    assert k["uptime_pct"]["current"] == 90.0          # up + degraded / all
    assert k["degraded_checks"]["current"] == 2
    assert k["failures"]["current"] == 1
    assert k["p50_latency_ms"]["current"] == 550.0      # percentile_cont over 100..1000
    assert k["p90_latency_ms"]["current"] == 910.0
    assert k["p95_latency_ms"]["current"] == 955.0
    assert k["p99_latency_ms"]["current"] == 991.0
    assert k["min_latency_ms"]["current"] == 100 and k["max_latency_ms"]["current"] == 1000
    assert k["avg_latency_ms"]["current"] == 550.0
    # T = 500: satisfied 100..500 (5), tolerating 600..900 (4), the failed check is frustrated
    assert k["apdex"]["current"] == 0.7
    # histogram sums to checks
    hist = d["histogram"]
    assert sum(b["count"] for b in hist) == 10
    assert {b["bin"]: b["count"] for b in hist}["0-100"] == 0 and {b["bin"]: b["count"] for b in hist}["100-200"] == 1
    # heatmap 7 x 24, all checks accounted for
    hm = d["heatmap"]
    assert len(hm["cells"]) == 7 and all(len(row) == 24 for row in hm["cells"])
    assert sum(c["checks"] for row in hm["cells"] for c in row) == 10
    assert hm["timezone"] == "UTC"
    # timing breakdown: transfer = latency - ttfb (40ms in this dataset)
    assert d["timing_breakdown"]["avg"]["transfer_ms"] == 40.0
    assert len(d["recent_checks"]) == 10 and d["recent_checks"][0]["transfer_ms"] == 40
    assert len(d["uptime_calendar"]) == 90


def test_bucketing(client, mock_api):
    s = setup(client, mock_api)
    for rng, bucket in (("24h", 900), ("7d", 3600), ("30d", 21600), ("90d", 86400)):
        d = client.get(f"/api/v1/analytics/portfolio?range={rng}", headers=H(s["ws"])).json()["data"]
        assert d["range"] == rng and d["bucket_seconds"] == bucket
        ts = [datetime.fromisoformat(p["t"]) for p in d["series"]]
        assert all((b - a).total_seconds() == bucket for a, b in zip(ts, ts[1:]))
        assert all(int(t.timestamp()) % bucket == 0 for t in ts)  # clock-aligned (UTC)
        assert sum(p["checks"] for p in d["series"]) == d["kpis"]["checks"]["current"]
        span = (datetime.fromisoformat(d["to"]) - datetime.fromisoformat(d["from"])).total_seconds()
        assert len(ts) in (int(span // bucket), int(span // bucket) + 1)
        for c in d["clients"]:
            assert len(c["sparkline"]) <= 30
    d = client.get("/api/v1/analytics/portfolio?range=24h", headers=H(s["ws"])).json()["data"]
    assert sum(p["failures"] for p in d["series"]) == 1


def test_previous_period_deltas(client, mock_api):
    s = setup(client, mock_api)
    d = client.get(f"/api/v1/analytics/portfolio?range=24h&client_id={s['c1']}", headers=H(s["ws"])).json()["data"]
    up = d["kpis"]["uptime_pct"]
    assert up == {"current": 90.0, "previous": 50.0, "change": 40.0, "change_pct": 80.0}
    assert d["kpis"]["checks"]["previous"] == 4
    assert d["kpis"]["failed_checks"]["change"] == -1
    pp = d["previous_period"]
    assert pp["to"] == d["from"]
    assert datetime.fromisoformat(d["to"]) - datetime.fromisoformat(d["from"]) == \
        datetime.fromisoformat(pp["to"]) - datetime.fromisoformat(pp["from"])
    client_a = next(c for c in d["clients"] if c["id"] == s["c1"])
    assert client_a["uptime_pct"] == 90.0 and client_a["prev_uptime_pct"] == 50.0
    assert [c["name"] for c in d["clients"]] == ["Client A"]


def test_clamped_to_plan_history(client, mock_api):
    s = setup(client, mock_api, plan="free")  # free plan: 7-day history
    d = client.get("/api/v1/analytics/portfolio?range=30d", headers=H(s["ws"])).json()["data"]
    assert d["clamped_to_plan_history"] is True and d["history_days"] == 7
    assert d["range"] == "30d" and d["bucket_seconds"] == 21600
    span = datetime.fromisoformat(d["to"]) - datetime.fromisoformat(d["from"])
    assert abs(span.total_seconds() - 7 * 86400) < 60
    assert d["previous_period"]["clamped_to_plan_history"] is True
    assert d["kpis"]["uptime_pct"]["previous"] is None
    d = client.get("/api/v1/analytics/portfolio?range=7d", headers=H(s["ws"])).json()["data"]
    assert d["clamped_to_plan_history"] is False and d["previous_period"]["clamped_to_plan_history"] is True
    # custom range reaching past the history is clamped; one entirely outside it is rejected
    r = client.get("/api/v1/analytics/portfolio?from=2020-01-01T00:00:00Z", headers=H(s["ws"]))
    assert r.status_code == 200 and r.json()["data"]["clamped_to_plan_history"] is True
    assert r.json()["data"]["range"] == "custom"
    r = client.get("/api/v1/analytics/portfolio?from=2020-01-01T00:00:00Z&to=2020-02-01T00:00:00Z", headers=H(s["ws"]))
    assert r.status_code == 400 and r.json()["error"]["code"] == "RANGE_OUTSIDE_HISTORY"
    assert client.get("/api/v1/analytics/portfolio?range=1y", headers=H(s["ws"])).status_code == 422


def test_restricted_member_cannot_see_other_clients(client, mock_api):
    s = setup(client, mock_api)
    ws = s["ws"]
    member_email = f"analyst_{int(time.time() * 1000)}@agencymail.io"
    client.post(f"/api/v1/workspaces/{ws}/invitations", json={"email": member_email, "role": "member"}, headers=H(ws))
    invite = token_from(latest_email(member_email, "invited"))
    client.cookies.clear()
    client.post("/api/v1/auth/signup", json={"full_name": "Ana Member", "email": member_email, "password": "Str0ngPassword!"})
    client.post("/api/v1/auth/verify-email", json={"token": token_from(latest_email(member_email, "Verify"))})
    assert client.post(f"/api/v1/invitations/{invite}/accept").status_code == 200
    member_id = next(m["id"] for m in client.get(f"/api/v1/workspaces/{ws}/members", headers=H(ws)).json()["data"]["members"]
                     if m["email"] == member_email)
    client.cookies.clear()
    client.post("/api/v1/auth/login", json={"email": s["owner"]["email"], "password": "Str0ngPassword!"})
    r = client.patch(f"/api/v1/workspaces/{ws}/members/{member_id}", json={"all_clients": False, "client_ids": [s["c2"]]}, headers=H(ws))
    assert r.status_code == 200, r.text
    client.cookies.clear()
    client.post("/api/v1/auth/login", json={"email": member_email, "password": "Str0ngPassword!"})

    assert client.get(f"/api/v1/analytics/clients/{s['c1']}", headers=H(ws)).status_code == 404
    assert client.get(f"/api/v1/analytics/monitors/{s['m1']['id']}", headers=H(ws)).status_code == 404
    assert client.get(f"/api/v1/analytics/portfolio?client_id={s['c1']}", headers=H(ws)).status_code == 404
    assert client.get(f"/api/v1/analytics/incidents/summary?monitor_id={s['m1']['id']}", headers=H(ws)).status_code == 404
    assert client.get(f"/api/v1/analytics/clients/{s['c2']}", headers=H(ws)).status_code == 200
    d = client.get("/api/v1/analytics/portfolio?range=24h", headers=H(ws)).json()["data"]
    assert [c["name"] for c in d["clients"]] == ["Client B"]
    assert d["kpis"]["checks"]["current"] == 1  # only Client B's single check
    assert all(m["client_name"] == "Client B" for m in d["top_slowest"])


def test_cross_workspace_404(client, mock_api):
    s = setup(client, mock_api)
    client.cookies.clear()
    make_user(client, "Other Owner")
    ws2 = make_workspace(client, "Other Agency")
    for path in (f"/api/v1/analytics/clients/{s['c1']}", f"/api/v1/analytics/monitors/{s['m1']['id']}",
                 f"/api/v1/analytics/portfolio?client_id={s['c1']}"):
        assert client.get(path, headers=H(ws2)).status_code == 404, path
        assert client.get(path, headers=H(s["ws"])).status_code == 404, path  # not a member of ws1
    d = client.get("/api/v1/analytics/portfolio", headers=H(ws2)).json()["data"]
    assert d["kpis"]["checks"]["current"] == 0 and d["clients"] == []


def test_sla_math(client, mock_api):
    s = setup(client, mock_api)
    d = client.get(f"/api/v1/analytics/clients/{s['c1']}?range=24h&target=99", headers=H(s["ws"])).json()["data"]
    sla = d["sla"]
    assert sla["target_pct"] == 99.0
    assert sla["window_seconds"] == 86400
    assert sla["allowed_downtime_seconds"] == 864           # 1% of 24h
    assert sla["check_uptime_pct"] == 90.0                  # 1 of 10 checks failed (check-based uptime)
    assert sla["actual_downtime_seconds"] == 300            # one failed check x 300s interval
    # A-04: achieved %, met, budget and worst endpoint all derive from the same downtime figure
    assert sla["achieved_pct"] == round(100 * (1 - 300 / 86400), 3) and sla["met"] is True
    assert sla["worst_monitor_downtime_seconds"] == sla["actual_downtime_seconds"]
    assert sla["error_budget_remaining_seconds"] == 564
    assert sla["error_budget_used_pct"] == round(100 * 300 / 864, 1)
    assert sla["per_monitor"][0]["spans"] == 1 and sla["per_monitor"][0]["longest_span_seconds"] == 300
    d = client.get(f"/api/v1/analytics/clients/{s['c2']}?range=24h", headers=H(s["ws"])).json()["data"]
    assert d["sla"]["met"] is True and d["sla"]["actual_downtime_seconds"] == 0
    assert d["sla"]["allowed_downtime_seconds"] == 86  # 0.1% of 24h, rounded
    assert d["client"]["health_grade"] in ("A", "B", "C", "D", "F")
    assert len(d["monitors"]) == 1 and len(d["projects"]) == 1


def _walk_keys(obj):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield k
            yield from _walk_keys(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from _walk_keys(v)


def test_report_deep_has_no_secrets(client, mock_api):
    s = setup(client, mock_api)
    ws = s["ws"]
    r = client.post("/api/v1/monitors", json={
        "name": "Secretive", "project_id": s["p1"], "url": f"{mock_api}/users/1?api_key=urlsecret123",
        "headers": [{"name": "X-Trace", "value": "hdr-secret-value"}], "auth": {"type": "bearer", "token": "s3cret-token"},
    }, headers=H(ws))
    assert r.status_code == 201, r.text
    m = {**r.json()["data"], "workspace_id": ws}
    now = datetime.now(timezone.utc)
    add_results([
        result(m, now - timedelta(minutes=12), "down", 120, error_message="internal secret-xyz stack",
               failures=[{"rule": "assertion", "path": "token", "operator": "equals", "message": "token should equal secret-xyz"}]),
        result(m, now - timedelta(minutes=17), "down", 120, error_message="internal secret-xyz stack"),
        result(m, now - timedelta(minutes=22), "up", 120),
    ])
    from app.core.database import SessionLocal
    from app.models import Incident

    db = SessionLocal()
    db.add(Incident(workspace_id=uuid.UUID(ws), client_id=uuid.UUID(m["client_id"]), project_id=uuid.UUID(m["project_id"]),
                    monitor_id=uuid.UUID(m["id"]), title="Secretive is down", cause="unexpected_status",
                    started_at=now - timedelta(minutes=17), resolved_at=now - timedelta(minutes=2), status="resolved",
                    duration_seconds=900, last_failure_reason="reason-secret-xyz"))
    db.commit()
    db.close()

    r = client.post("/api/v1/reports", json={"kind": "client", "client_id": s["c1"],
                                             "period_start": (now - timedelta(days=7)).isoformat(), "period_end": now.isoformat()}, headers=H(ws))
    assert r.status_code == 201, r.text
    rep = r.json()["data"]
    deep = rep["data"]["deep"]
    assert deep and deep["health"]["grade"] in ("A", "B", "C", "D", "F")
    assert {"uptime_calendar", "sla", "monitors", "timing_breakdown", "status_codes", "incidents", "mttr_seconds",
            "breaking_changes", "kpis"} <= set(deep)
    assert deep["sla"]["target_pct"] == 99.9
    assert deep["kpis"]["uptime_pct"]["current"] is not None and "previous" in deep["kpis"]["uptime_pct"]
    assert any(i["title"] == "Secretive is down" and i["duration_seconds"] == 900 for i in deep["incidents"])
    blob = json.dumps(deep)
    for secret in ("hdr-secret-value", "s3cret", "urlsecret123", "secret-xyz", "127.0.0.1", "X-Trace", "api_key"):
        assert secret not in blob, secret
    banned = {"url", "headers", "header", "auth", "body", "body_excerpt", "error_message", "reason",
              "last_failure_reason", "failed_rules", "token", "monitor_id", "id", "message", "example_message"}
    assert not (set(_walk_keys(deep)) & banned), set(_walk_keys(deep)) & banned
    # "failures" only appears as a per-day count in the uptime calendar, never as rule details
    assert all(isinstance(day["failures"], int) for day in deep["uptime_calendar"])
    # backward compatible fields are still present
    assert {"summary", "monitors", "incidents", "daily", "agency", "period"} <= set(rep["data"])
    # the share page serves the same deep block and the PDF renders with it
    share = client.post(f"/api/v1/reports/{rep['id']}/share", json={}, headers=H(ws)).json()["data"]["url"]
    token = share.rsplit("/", 1)[1]
    pub = client.get(f"/api/v1/public/reports/{token}").json()["data"]["data"]
    assert pub["deep"]["sla"]["target_pct"] == 99.9
    pdf = client.get(f"/api/v1/reports/{rep['id']}/pdf", headers=H(ws))
    assert pdf.status_code == 200 and pdf.content[:4] == b"%PDF"
    # test_e2e_flow assumes the only share row in the database is its own: remove ours
    from sqlalchemy import delete

    from app.models import ReportShare

    db = SessionLocal()
    db.execute(delete(ReportShare).where(ReportShare.report_id == uuid.UUID(rep["id"])))
    db.commit()
    db.close()


def test_incidents_summary_shape(client, mock_api):
    s = setup(client, mock_api)
    from app.core.database import SessionLocal
    from app.models import Incident

    now = datetime.now(timezone.utc)
    m = s["m1"]
    db = SessionLocal()
    for mins, cause in ((300, "timeout"), (60, "unexpected_status")):
        db.add(Incident(workspace_id=uuid.UUID(s["ws"]), client_id=uuid.UUID(m["client_id"]), project_id=uuid.UUID(m["project_id"]),
                        monitor_id=uuid.UUID(m["id"]), title="Orders is down", cause=cause, status="resolved",
                        started_at=now - timedelta(minutes=mins + 20), resolved_at=now - timedelta(minutes=mins),
                        acknowledged_at=now - timedelta(minutes=mins + 15), duration_seconds=1200))
    db.commit()
    db.close()
    d = client.get("/api/v1/analytics/incidents/summary?range=24h", headers=H(s["ws"])).json()["data"]
    assert d["kpis"]["incidents_opened"]["current"] == 2
    assert d["kpis"]["mttr_seconds"]["current"] == 1200 and d["kpis"]["mtta_seconds"]["current"] == 300
    assert sum(p["opened"] for p in d["series"]) == 2
    assert {c["cause"] for c in d["by_cause"]} == {"timeout", "unexpected_status"}
    assert d["by_client"][0]["client_name"] == "Client A" and d["by_client"][0]["incidents"] == 2
    assert len(d["longest"]) == 2 and len(d["mttr_trend"]) <= 30


def test_rollups_match_raw(client, mock_api):
    """Hourly rollups (used for bucket >= 1h) agree with raw rows: exact counts/averages, percentiles within a bin."""
    from app.core.database import SessionLocal
    from app.services import analytics as an
    from app.services import rollups

    s = setup(client, mock_api)
    ws_id = uuid.UUID(s["ws"])
    now = datetime.now(timezone.utc)
    db = SessionLocal()
    try:
        scope = an.Scope(ws_id=ws_id)
        start = rollups.hour_floor(now - timedelta(days=3))
        raw = an.window_stats(db, scope, start, now, [("monitor_id",), ()], rollup=False)
        ru = an.window_stats(db, scope, start, now, [("monitor_id",), ()], rollup=True)
        a, b = raw[()][None], ru[()][None]
        for key in ("checks", "up_checks", "degraded_checks", "failed_checks", "uptime_pct", "apdex",
                    "min_latency_ms", "max_latency_ms"):
            assert a[key] == b[key], key
        assert abs(a["avg_latency_ms"] - b["avg_latency_ms"]) < 0.01
        for key in ("p50_latency_ms", "p95_latency_ms", "p99_latency_ms"):
            assert abs(a[key] - b[key]) <= 50, (key, a[key], b[key])   # bins are 50ms wide in 500..1200
        assert raw[("monitor_id",)].keys() == ru[("monitor_id",)].keys()
    finally:
        db.close()

    # 7d (rollup-backed) and the raw-backed 24h agree on the overlapping data
    d7 = client.get(f"/api/v1/analytics/monitors/{s['m1']['id']}?range=7d", headers=H(s["ws"])).json()["data"]
    assert d7["data_source"] == "rollup_hourly"
    assert d7["kpis"]["checks"]["current"] == 14 and d7["kpis"]["failures"]["current"] == 3
    assert sum(b["count"] for b in d7["histogram"]) == 14
    assert sum(c["checks"] for row in d7["heatmap"]["cells"] for c in row) == 14
    d24 = client.get(f"/api/v1/analytics/monitors/{s['m1']['id']}?range=24h", headers=H(s["ws"])).json()["data"]
    assert d24["data_source"] == "raw"

    # a live check through the check runner updates the rollup incrementally
    db = SessionLocal()
    try:
        before = db.execute(an.text(f"SELECT COALESCE(sum(checks), 0) FROM {rollups.TABLE} WHERE monitor_id = :m"),
                            {"m": s["m2"]["id"]}).scalar()
    finally:
        db.close()
    r = client.post(f"/api/v1/monitors/{s['m2']['id']}/run-now", headers=H(s["ws"]))
    assert r.status_code in (200, 201, 202), r.text
    db = SessionLocal()
    try:
        after = db.execute(an.text(f"SELECT COALESCE(sum(checks), 0) FROM {rollups.TABLE} WHERE monitor_id = :m"),
                           {"m": s["m2"]["id"]}).scalar()
    finally:
        db.close()
    assert after == before + 1
