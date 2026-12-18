"""Seed a rich, realistic demo workspace for the analytics dashboards.

    python scripts/seed_demo.py            # create the demo workspace if it does not exist
    python scripts/seed_demo.py --reset    # delete ONLY the demo workspace and recreate it

Login:  demo@pulseboard.dev / DemoPass123!   Workspace: "Demo Agency" (Agency plan, active subscription)

Creates 5 clients, 11 projects and 23 monitors (all PAUSED, so the worker never calls the placeholder
hosts), 90 days of 5-minute check results (~596k rows, bulk-loaded with COPY), incidents + events derived
by replaying the incident engine's rules over the generated checks, a breaking and a warning response
change, assertion/schema failures in the validator's format, and two generated reports (one shared).
"""
from __future__ import annotations

import argparse
import csv
import io
import json
import math
import os
import random
import sys
import time as _time
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
API = ROOT / "apps" / "api"
sys.path.insert(0, str(API))
sys.path.insert(0, str(ROOT / "scripts"))
if not os.environ.get("DATABASE_URL"):
    from devdb import start as _devdb_start

    os.environ["DATABASE_URL"] = _devdb_start()

from sqlalchemy import delete, select, text  # noqa: E402

from app.core.config import get_settings  # noqa: E402
from app.core.database import SessionLocal  # noqa: E402
from app.core.security import hash_password, hash_token, new_token  # noqa: E402
from app.models import (  # noqa: E402
    CheckoutSession,
    Client,
    Incident,
    IncidentEvent,
    Monitor,
    MonitorAssertion,
    MonitorBaseline,
    NotificationChannel,
    Project,
    Report,
    ReportShare,
    Subscription,
    User,
    Workspace,
    WorkspaceMember,
)
from app.modules.billing import _emit_signed, _price  # noqa: E402
from app.modules.common import audit  # noqa: E402

EMAIL = "demo@pulseboard.dev"
PASSWORD = "DemoPass123!"
WS_NAME = "Demo Agency"
WS_SLUG = "demo-agency"
WS_TZ = "Asia/Kolkata"
DAYS = 90
STEP = 300  # 5-minute checks
RNG = random.Random(20261218)

# ----------------------------------------------------------------------------- catalogue
# monitor: key, name, method, path, base_ms, bytes, max_response_ms, expected_statuses, assertions
CLIENTS = [
    {
        "name": "Northwind Retail", "host": "api.northwind.example", "website": "https://northwind.example",
        "contact": ("Priya Menon", "priya.menon@northwind.example"),
        "projects": [
            ("Storefront API", "production", [
                ("nw_catalog", "Product catalog", "GET", "/v1/products?limit=50", 180, 18500, 800, [],
                 [("body", "data.items", "length_gte", 1), ("body", "data.items[0].sku", "type", "string")]),
                ("nw_orders", "Orders", "GET", "/v1/orders?status=open", 220, 9200, None, [],
                 [("body", "data", "exists", None)]),
                ("nw_inventory", "Inventory availability", "GET", "/v1/inventory/availability", 150, 4100, 600, [], []),
            ]),
            ("Checkout Platform", "production", [
                ("nw_cart", "Cart service", "POST", "/v1/cart", 260, 2300, None, [200], [("body", "cart.id", "is_uuid", None)]),
                ("nw_checkout", "Checkout sessions", "POST", "/v1/checkout/sessions", 340, 3100, 1200, [201],
                 [("body", "session.status", "equals", "open")]),
            ]),
        ],
    },
    {
        "name": "Kestrel Health", "host": "api.kestrel-health.example", "website": "https://kestrel-health.example",
        "contact": ("Dr. Arun Shah", "arun.shah@kestrel-health.example"),
        "projects": [
            ("Patient Portal API", "production", [
                ("kh_profile", "Patient profile", "GET", "/v2/patients/me", 200, 3600, 700, [], [("body", "patient.id", "exists", None)]),
                ("kh_appts", "Appointments list", "GET", "/v2/appointments?upcoming=true", 260, 7400, 900, [], []),
            ]),
            ("Scheduling", "production", [
                ("kh_book", "Book appointment", "POST", "/v2/appointments", 400, 1900, 1500, [201], [("body", "appointment.id", "exists", None)]),
                ("kh_search", "Practitioner search", "GET", "/v2/practitioners/search?specialty=gp", 300, 12800, None, [],
                 [("body", "results", "type", "array")]),
            ]),
        ],
    },
    {
        "name": "Orbit Logistics", "host": "api.orbit-logistics.example", "website": "https://orbit-logistics.example",
        "contact": ("Meera Iyer", "meera.iyer@orbit-logistics.example"), "chronic": True,
        "projects": [
            ("Tracking API", "production", [
                ("ol_track", "Shipment tracking", "GET", "/v1/shipments/track?id=OL123", 240, 5200, 900, [], [("body", "shipment.status", "not_empty", None)]),
                ("ol_eta", "Route ETA", "GET", "/v1/routes/eta", 380, 2600, 1200, [], []),
            ]),
            ("Fleet Ops", "production", [
                ("ol_fleet", "Fleet positions", "GET", "/v1/fleet/positions", 300, 26000, 1000, [], []),
                ("ol_label", "Create shipping label", "POST", "/v1/labels", 450, 3900, 1500, [201], []),
            ]),
            ("Partner Webhooks", "staging", [
                ("ol_hook", "Webhook receiver health", "GET", "/v1/webhooks/health", 120, 300, None, [], []),
                ("ol_rates", "Rate quotes", "GET", "/v1/rates/quote?from=BOM&to=DEL", 320, 4400, 1100, [], []),
            ]),
        ],
    },
    {
        "name": "Lumen Finance", "host": "api.lumen-finance.example", "website": "https://lumen-finance.example",
        "contact": ("Karan Batra", "karan.batra@lumen-finance.example"),
        "projects": [
            ("Core Banking API", "production", [
                ("lf_accounts", "Accounts", "GET", "/v1/accounts", 190, 6100, 700, [], [("body", "accounts", "length_gte", 1)]),
                ("lf_tx", "Transactions", "GET", "/v1/accounts/acc_demo/transactions", 280, 15400, 900, [], []),
                ("lf_pay", "Payments", "POST", "/v1/payments", 420, 1700, 1500, [201], [("body", "payment.state", "equals", "accepted")]),
                ("lf_fx", "FX rates", "GET", "/v1/fx/rates?base=INR", 110, 2200, 400, [], [("body", "rates.USD", "gt", 0)]),
            ]),
        ],
    },
    {
        "name": "Harbor Travel", "host": "api.harbor-travel.example", "website": "https://harbor-travel.example",
        "contact": ("Sara Dsouza", "sara.dsouza@harbor-travel.example"),
        "projects": [
            ("Search", "production", [
                ("ht_flights", "Flight search", "GET", "/v3/flights/search?from=BOM&to=GOI", 650, 48000, 2000, [],
                 [("body", "offers", "length_gte", 1)]),
                ("ht_hotels", "Hotel availability", "GET", "/v3/hotels/availability?city=GOI", 520, 36000, 1800, [], []),
            ]),
            ("Booking Engine", "production", [
                ("ht_book", "Create booking", "POST", "/v3/bookings", 700, 2800, 2500, [201], [("body", "booking.ref", "matches", "^HB[0-9]{6}$")]),
                ("ht_status", "Booking status", "GET", "/v3/bookings/HB123456", 210, 1500, 800, [], []),
            ]),
        ],
    },
]

# (monitor key, days ago start, duration hours, mode); mode: status code int | timeout | dns_error | connection_error
OUTAGES = [
    ("nw_orders", 75.3, 6.0, "dns_error"),
    ("ht_book", 68.7, 1.5, 500),
    ("kh_search", 52.2, 0.6, "timeout"),
    ("lf_fx", 44.9, 0.4, 503),
    ("nw_catalog", 27.5, 0.8, 502),
    ("ol_fleet", 16.4, 1.1, "timeout"),
    ("ol_rates", 61.1, 4.0, "connection_error"),
    ("nw_checkout", 34.4, 2.5, 503),
    ("lf_pay", 20.6, 1.5, 503),
    ("kh_book", 12.2, 1.2, 500),
    ("ol_track", 5.25, 3.0, "timeout"),
    ("kh_profile", 3.1, 1.0, 500),
    ("ht_flights", 2.4, 2.0, "timeout"),
    ("ol_eta", 1.3, 0.75, 502),
    ("ht_hotels", 0.032, 1.0, 500),  # ongoing: started ~45 minutes ago
]
BREAKING = ("lf_accounts", 9.0, 2.0)   # (key, days ago, hours until the new baseline was approved)
WARNING = ("lf_tx", 40.0, 1.0)

ERR_MSG = {
    "timeout": "The server did not respond before the timeout.",
    "dns_error": "[Errno 11001] getaddrinfo failed",
    "connection_error": "Could not connect: connection refused",
}

COLS = ["id", "workspace_id", "monitor_id", "client_id", "project_id", "checked_at", "trigger", "outcome", "status_code",
        "latency_ms", "dns_ms", "connect_ms", "tls_ms", "ttfb_ms", "response_bytes", "error_type", "error_message",
        "validation_passed", "failures", "change_severity", "changes", "region"]


# ----------------------------------------------------------------------------- helpers
def cause_for(error_type, failures, change_severity, outcome):
    """Mirror of incident_engine._cause."""
    if error_type:
        return error_type
    rules = {f.get("rule") for f in failures}
    if "status" in rules:
        return "unexpected_status"
    if rules & {"schema", "assertion", "json", "content_type"}:
        return "validation_failed"
    if change_severity == "breaking":
        return "breaking_change"
    if outcome == "degraded":
        return "degraded"
    return "failure"


def status_failure(code, expected):
    if expected:
        return {"rule": "status", "message": f"Expected HTTP {', '.join(map(str, expected))}, got {code}"}
    return {"rule": "status", "message": f"Expected a 2xx status, got {code}"}


def diurnal(t: datetime) -> float:
    local_h = (t.hour + t.minute / 60 + 5.5) % 24
    f = 1 + 0.35 * max(0.0, math.cos((local_h - 14) / 24 * 2 * math.pi))
    return f * (0.88 if (t + timedelta(hours=5, minutes=30)).weekday() >= 5 else 1.0)


def delete_demo(db) -> None:
    ws = db.execute(select(Workspace).where(Workspace.slug == WS_SLUG)).scalar_one_or_none()
    if not ws:
        return
    t0 = _time.time()
    db.execute(text("DELETE FROM monitor_results WHERE workspace_id = :w"), {"w": ws.id})
    db.execute(delete(Workspace).where(Workspace.id == ws.id))
    db.commit()
    print(f"  removed existing demo workspace ({_time.time() - t0:.1f}s)")


def ensure_user(db) -> User:
    u = db.execute(select(User).where(User.email == EMAIL)).scalar_one_or_none()
    if u is None:
        u = User(email=EMAIL, full_name="Demo Owner", password_hash=hash_password(PASSWORD))
        db.add(u)
    u.password_hash = hash_password(PASSWORD)
    u.email_verified_at = u.email_verified_at or datetime.now(timezone.utc)
    u.timezone = WS_TZ
    db.flush()
    return u


def share_report(db, report: Report, user: User) -> str:
    token = new_token(24)
    db.add(ReportShare(workspace_id=report.workspace_id, report_id=report.id, token_hash=hash_token(token),
                       token_prefix=token[:8], expires_at=datetime.now(timezone.utc) + timedelta(days=30), created_by=user.id))
    return f"{get_settings().public_web_url}/r/{token}"


# ----------------------------------------------------------------------------- results generator
def generate(mon: Monitor, spec: dict, now: datetime, n: int, chronic: bool, user: User):
    """Yield CSV rows and return (incidents, final_state) through the `out` dict."""
    key = spec["key"]
    base = spec["base"]
    expected = spec["expected"]
    maxms = spec["max"]
    outages = [(now - timedelta(days=d), now - timedelta(days=d) + timedelta(hours=h), mode) for k, d, h, mode in OUTAGES if k == key]
    brk = (now - timedelta(days=BREAKING[1]), now - timedelta(days=BREAKING[1]) + timedelta(hours=BREAKING[2])) if key == BREAKING[0] else None
    warn = (now - timedelta(days=WARNING[1]), now - timedelta(days=WARNING[1]) + timedelta(hours=WARNING[2])) if key == WARNING[0] else None
    baseline_enabled = mon.baseline_enabled
    ok_code = 201 if 201 in expected else 200
    offset = spec["offset"]
    rows = []
    incidents = []
    inc = None
    consec = 0
    last = None
    bytes_base = spec["bytes"]
    for i in range(n):
        t = now - timedelta(seconds=(n - 1 - i) * STEP + offset)
        progress = i / n
        lat_f = diurnal(t) * RNG.lognormvariate(0, 0.2)
        if chronic:
            lat_f *= 1 + 1.6 * progress ** 1.6
        if RNG.random() < 0.004:
            lat_f *= RNG.uniform(3, 8)
        latency = max(20, int(base * lat_f))
        dns = RNG.randint(1, 4) if RNG.random() < 0.85 else RNG.randint(12, 45)
        connect = RNG.randint(8, 28)
        tls = RNG.randint(14, 42)
        transfer = max(1, int(latency * RNG.uniform(0.03, 0.12)))
        ttfb = max(1, latency - dns - connect - tls - transfer)
        latency = dns + connect + tls + ttfb + transfer
        size = int(bytes_base * RNG.uniform(0.92, 1.08))
        if brk and t >= brk[0]:
            size = int(size * 1.06)
        status = ok_code
        error_type = error_message = None
        failures: list = []
        changes: list = []
        severity = "none" if baseline_enabled else None
        outcome = "up"
        reason = None

        mode = next((m for s, e, m in outages if s <= t < e), None)
        r = RNG.random()
        if mode is None and r < 0.0005:
            mode = RNG.choice([500, 503, 429, "timeout", 429, 500])
        if mode is not None:
            if isinstance(mode, int):
                status = mode
                latency = RNG.randint(40, 160)
                transfer = 2
                ttfb = max(1, latency - dns - connect - tls - transfer)
                latency = dns + connect + tls + ttfb + transfer
                size = RNG.randint(120, 400)
                failures = [status_failure(status, expected)]
                outcome = "down"
                reason = failures[0]["message"]
            else:
                status = None
                latency = dns = connect = tls = ttfb = None
                size = None
                error_type, error_message = mode, ERR_MSG[mode]
                failures = [{"rule": "request", "kind": mode, "message": error_message}]
                outcome = "down"
                reason = error_message
            severity = None
        elif r < 0.0005 + 0.0004 and spec["assertions"]:
            src, path, op, exp = spec["assertions"][0]
            msg = {
                "length_gte": f"{path} length is 0, expected gte {exp}",
                "exists": f"Missing field: {path}",
                "type": f"{path} should be {exp}, got null",
                "equals": f"{path} should equal {json.dumps(exp)}, got \"pending\"",
                "is_uuid": f"{path} is not a valid UUID",
                "not_empty": f"{path} is empty",
                "gt": f"{path} = 0, expected > {exp}",
                "matches": f"{path} does not match /{exp}/",
            }.get(op, f"Missing field: {path}")
            failures = [{"rule": "assertion", "source": src, "path": path, "operator": op, "message": msg}]
            outcome = "down"
            reason = msg
        elif key == "kh_appts" and r < 0.0005 + 0.0012:
            failures = [{"rule": "schema", "kind": "type", "path": "data[0].start", "message": "data[0].start: expected string, got null"}]
            outcome = "down"
            reason = failures[0]["message"]
        else:
            if maxms and latency > maxms:
                outcome = "degraded"
                reason = f"Slow response: {latency} ms (threshold {maxms} ms)"
            if brk and brk[0] <= t < brk[1]:
                changes = [
                    {"kind": "removed", "path": "accounts[].balance.available", "severity": "breaking", "message": "Field removed: accounts[].balance.available"},
                    {"kind": "type_changed", "path": "accounts[].id", "severity": "breaking", "message": "accounts[].id: integer → string"},
                    {"kind": "added", "path": "accounts[].balance.available_amount", "severity": "informational", "message": "Field added: accounts[].balance.available_amount"},
                ]
                severity = "breaking"
                if outcome == "up":
                    outcome = "degraded"
                    reason = f"Response changed (breaking): {changes[0]['message']}"
            elif warn and warn[0] <= t < warn[1]:
                changes = [{"kind": "type_changed", "path": "data[].amount", "severity": "warning", "message": "data[].amount: integer → number"}]
                severity = "warning"
                if outcome == "up":
                    outcome = "degraded"
                    reason = f"Response changed (warning): {changes[0]['message']}"
        validation_passed = None if error_type else (not failures)

        rows.append([uuid.uuid4(), mon.workspace_id, mon.id, mon.client_id, mon.project_id, t.isoformat(), "scheduled", outcome,
                     status, latency, dns, connect, tls, ttfb, size, error_type, error_message,
                     "" if validation_passed is None else ("t" if validation_passed else "f"),
                     json.dumps(failures), severity, json.dumps(changes), "primary"])

        # ---- replay the incident engine (failure_threshold, dedupe, auto-resolve)
        if outcome == "down":
            consec += 1
            if consec >= mon.failure_threshold:
                if inc is None:
                    start_t = t - timedelta(seconds=(consec - 1) * STEP)
                    inc = {"started_at": start_t, "failure_count": consec, "reason": reason, "failures": failures[:20],
                           "cause": cause_for(error_type, failures, severity, outcome),
                           "events": [("opened", t, f"Incident opened after {consec} consecutive failed check(s): {reason}", None)]}
                else:
                    inc["failure_count"] += 1
                    if reason and reason != inc["reason"]:
                        inc["events"].append(("failure_changed", t, f"Failure reason changed: {reason}", None))
                        inc["reason"] = reason
                        inc["failures"] = failures[:20]
        else:
            consec = 0
            if inc is not None:
                inc["resolved_at"] = t
                inc["events"].append(("resolved", t, "Monitor recovered; incident resolved automatically.", None))
                incidents.append(inc)
                inc = None
        last = (t, outcome, status, latency, reason)
    if inc is not None:
        inc["resolved_at"] = None
        incidents.append(inc)
    return rows, incidents, last, consec


def copy_rows(db, rows) -> None:
    buf = io.StringIO()
    w = csv.writer(buf)
    for r in rows:
        w.writerow(["" if v is None else v for v in r])
    buf.seek(0)
    raw = db.connection().connection
    with raw.cursor() as cur:
        cur.copy_expert(f"COPY monitor_results ({', '.join(COLS)}) FROM STDIN WITH (FORMAT csv)", buf)


# ----------------------------------------------------------------------------- main
def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--reset", action="store_true", help="delete the demo workspace and recreate it")
    args = ap.parse_args()
    t_all = _time.time()
    db = SessionLocal()
    try:
        existing = db.execute(select(Workspace).where(Workspace.slug == WS_SLUG)).scalar_one_or_none()
        if existing and not args.reset:
            user = ensure_user(db)
            rep = db.execute(select(Report).where(Report.workspace_id == existing.id, Report.client_id.is_not(None))
                             .order_by(Report.created_at)).scalars().first()
            url = share_report(db, rep, user) if rep else None
            db.commit()
            print("Demo workspace already exists (use --reset to rebuild it).")
            _summary(existing, url)
            return
        if args.reset:
            delete_demo(db)

        now = datetime.now(timezone.utc).replace(second=0, microsecond=0)
        now -= timedelta(minutes=now.minute % 5)
        user = ensure_user(db)

        # ---- workspace exactly like POST /workspaces
        ws = Workspace(name=WS_NAME, slug=WS_SLUG, timezone=WS_TZ, created_by=user.id, brand_color="#3859D6")
        db.add(ws)
        db.flush()
        db.add(WorkspaceMember(workspace_id=ws.id, user_id=user.id, role="owner"))
        db.add(Subscription(workspace_id=ws.id, plan_code="free", status="active"))
        db.add(NotificationChannel(workspace_id=ws.id, kind="email", name="Owner email", config={"recipients": [user.email]},
                                   events=["incident.opened", "incident.resolved"], is_default=True))
        user.last_workspace_id = ws.id
        audit(db, ws.id, user.id, "workspace.created", "workspace", ws.id, f"Created workspace {ws.name}")
        db.commit()

        # ---- Agency plan through the sandbox provider's signed webhook (same path as billing)
        cs = CheckoutSession(workspace_id=ws.id, plan_code="agency", billing_cycle="monthly",
                             amount=_price("agency", "monthly"), created_by=user.id)
        db.add(cs)
        db.commit()
        _emit_signed(db, "checkout.completed", {
            "checkout_id": str(cs.id), "workspace_id": str(ws.id), "plan_code": "agency", "billing_cycle": "monthly",
            "amount": cs.amount, "currency": cs.currency, "subscription_id": f"sub_sbx_{uuid.uuid4().hex[:12]}",
        })
        print("  workspace + Agency subscription (signed sandbox webhook) ready")

        n = DAYS * 86400 // STEP
        total_rows = 0
        n_inc = 0
        offset = 0
        for cdef in CLIENTS:
            c = Client(workspace_id=ws.id, name=cdef["name"], website=cdef["website"], contact_name=cdef["contact"][0],
                       contact_email=cdef["contact"][1], timezone=WS_TZ, created_at=now - timedelta(days=DAYS + 5))
            db.add(c)
            db.flush()
            for pname, env, mons in cdef["projects"]:
                p = Project(workspace_id=ws.id, client_id=c.id, name=pname, environment=env,
                            base_url=f"https://{cdef['host']}", timezone=WS_TZ, created_at=now - timedelta(days=DAYS + 5))
                db.add(p)
                db.flush()
                for key, mname, method, path, base, nbytes, maxms, expected, assertions in mons:
                    t0 = _time.time()
                    m = Monitor(
                        workspace_id=ws.id, client_id=c.id, project_id=p.id, name=mname, url=f"https://{cdef['host']}{path}",
                        method=method, headers=[{"name": "Accept", "value": "application/json"}],
                        body=json.dumps({"demo": True}) if method == "POST" else None,
                        body_content_type="application/json" if method == "POST" else None,
                        allow_writes=method == "POST",  # demo: built by hand, confirmed
                        expected_statuses=expected, expected_content_type="application/json", max_response_ms=maxms,
                        baseline_enabled=key in (BREAKING[0], WARNING[0]), change_policy="warn", failure_threshold=2,
                        interval_seconds=STEP, is_paused=True, created_by=user.id, created_at=now - timedelta(days=DAYS + 1),
                    )
                    db.add(m)
                    db.flush()
                    for pos, (src, apath, op, exp) in enumerate(assertions):
                        db.add(MonitorAssertion(workspace_id=ws.id, monitor_id=m.id, source=src, path=apath, operator=op,
                                                expected=exp, position=pos))
                    spec = {"key": key, "base": base, "bytes": nbytes, "max": maxms, "expected": expected,
                            "assertions": assertions, "offset": offset % STEP}
                    offset += 13
                    rows, incs, last, consec = generate(m, spec, now, n, bool(cdef.get("chronic")), user)
                    copy_rows(db, rows)
                    total_rows += len(rows)
                    _baselines(db, m, key, now, user)
                    for inc in incs:
                        _write_incident(db, m, inc, user)
                    n_inc += len(incs)
                    lt, lout, lstatus, llat, lreason = last
                    open_inc = any(i.get("resolved_at") is None for i in incs)
                    m.status = "down" if open_inc else ("degraded" if lout == "degraded" else "operational")
                    m.consecutive_failures = consec
                    m.last_checked_at, m.last_latency_ms, m.last_status_code = lt, llat, lstatus
                    m.last_error = lreason if lout != "up" else None
                    m.next_check_at = None
                    db.commit()
                    print(f"  {cdef['name']:<17} {mname:<26} {len(rows):>6} checks, {len(incs):>2} incidents ({_time.time() - t0:.1f}s)")

        # COPY bypasses the check runner's per-result rollup upsert, so rebuild the hourly rollups in one pass
        from app.services import rollups
        t1 = _time.time()
        rollups.rebuild(db, workspace_id=ws.id)
        db.commit()
        print(f"  hourly rollups rebuilt ({_time.time() - t1:.1f}s)")
        db.execute(text("ANALYZE monitor_results"))
        db.execute(text(f"ANALYZE {rollups.TABLE}"))
        db.commit()

        # ---- reports through the reports module's generator
        from app.modules.reports import _generate

        northwind = db.execute(select(Client).where(Client.workspace_id == ws.id, Client.name == "Northwind Retail")).scalar_one()
        r1 = Report(workspace_id=ws.id, client_id=northwind.id, kind="client", title="Northwind Retail: 30-day reliability report",
                    period_start=now - timedelta(days=30), period_end=now, created_by=user.id)
        r2 = Report(workspace_id=ws.id, kind="monthly", title="Demo Agency: monthly reliability report",
                    period_start=now - timedelta(days=30), period_end=now, created_by=user.id)
        db.add_all([r1, r2])
        db.flush()
        _generate(db, r1)
        _generate(db, r2)
        url = share_report(db, r1, user)
        db.commit()
        print(f"  {total_rows:,} results, {n_inc} incidents, 2 reports in {_time.time() - t_all:.1f}s")
        _summary(ws, url)
    finally:
        db.close()


def _baselines(db, m: Monitor, key: str, now: datetime, user: User) -> None:
    if key == BREAKING[0]:
        t = now - timedelta(days=BREAKING[1])
        db.add(MonitorBaseline(workspace_id=m.workspace_id, monitor_id=m.id, is_active=False, approved_by=user.id,
                               created_at=now - timedelta(days=DAYS), note="Initial baseline",
                               shape={"$": "object", "accounts": "array", "accounts[]": "object", "accounts[].id": "integer",
                                      "accounts[].balance": "object", "accounts[].balance.available": "number"}))
        db.add(MonitorBaseline(workspace_id=m.workspace_id, monitor_id=m.id, is_active=True, approved_by=user.id,
                               created_at=t + timedelta(hours=BREAKING[2]), note="Approved v2 accounts payload",
                               shape={"$": "object", "accounts": "array", "accounts[]": "object", "accounts[].id": "string",
                                      "accounts[].balance": "object", "accounts[].balance.available_amount": "number"}))
    elif key == WARNING[0]:
        db.add(MonitorBaseline(workspace_id=m.workspace_id, monitor_id=m.id, is_active=True, approved_by=user.id,
                               created_at=now - timedelta(days=DAYS), note="Initial baseline",
                               shape={"$": "object", "data": "array", "data[]": "object", "data[].amount": "number"}))


def _write_incident(db, m: Monitor, inc: dict, user: User) -> None:
    started = inc["started_at"]
    resolved = inc.get("resolved_at")
    i = Incident(
        workspace_id=m.workspace_id, client_id=m.client_id, project_id=m.project_id, monitor_id=m.id,
        title=f"{m.name} is down", severity="major", cause=inc["cause"], started_at=started,
        status="resolved" if resolved else "open", resolved_at=resolved,
        duration_seconds=int((resolved - started).total_seconds()) if resolved else None,
        failure_count=inc["failure_count"], last_failure_reason=inc["reason"], failed_rules=inc["failures"],
        created_at=inc["events"][0][1],
    )
    events = list(inc["events"])
    span = ((resolved or datetime.now(timezone.utc)) - started).total_seconds()
    if span > 20 * 60:  # longer incidents get a human acknowledgement (feeds MTTA)
        ack = inc["events"][0][1] + timedelta(minutes=RNG.randint(3, 18))
        if resolved is None or ack < resolved:
            i.acknowledged_at, i.acknowledged_by = ack, user.id
            events.append(("acknowledged", ack, f"{user.full_name} acknowledged", user.id))
            if resolved is None:
                i.status = "acknowledged"
            if span > 90 * 60:
                inv = ack + timedelta(minutes=RNG.randint(5, 20))
                if resolved is None or inv < resolved:
                    events.append(("investigating", inv, f"{user.full_name} marked as investigating: Escalated to the client's on-call engineer", user.id))
                    if resolved is None:
                        i.status = "investigating"
    db.add(i)
    db.flush()
    for kind, at, msg, actor in sorted(events, key=lambda e: e[1]):
        db.add(IncidentEvent(workspace_id=m.workspace_id, incident_id=i.id, kind=kind, message=msg, actor_user_id=actor, created_at=at))


def _summary(ws: Workspace, url: str | None) -> None:
    print("\n  Demo ready")
    print(f"  Login      {EMAIL} / {PASSWORD}")
    print(f"  Workspace  {ws.name}  (id {ws.id}, timezone {ws.timezone})")
    print(f"  Web        {get_settings().public_web_url}/login")
    if url:
        print(f"  Shared report  {url}")


if __name__ == "__main__":
    main()
