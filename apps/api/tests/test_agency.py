"""Agency features: white-label status pages (public safety!), subscriptions, chat channels, reminders,
scheduled client reports, plus audit fixes A-04 (one downtime figure) and A-06 (channel visibility)."""
from __future__ import annotations

import asyncio
import json
import uuid
import time
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from tests.conftest import MockState, latest_email, make_user, make_workspace, token_from
from tests.test_e2e_flow import deliver_pending, sandbox_upgrade


def H(ws):  # noqa: N802
    return {"X-Workspace-Id": ws}


def setup(client, mock_api, plan: str | None = "agency"):
    owner = make_user(client, "Asha Rao")
    ws = make_workspace(client, "Northwind Digital")
    if plan:
        sandbox_upgrade(client, ws, plan)
    cid = client.post("/api/v1/clients", json={"name": "Acme Retail", "contact_email": "cto@acme.example"}, headers=H(ws)).json()["data"]["id"]
    pid = client.post("/api/v1/projects", json={"client_id": cid, "name": "Storefront"}, headers=H(ws)).json()["data"]["id"]
    mons = []
    for name in ("internal-users-svc GET /users/1", "secret-billing-backend"):
        r = client.post("/api/v1/monitors", json={"name": name, "project_id": pid, "url": f"{mock_api}/users/1",
                                                  "interval_seconds": 300, "failure_threshold": 1,
                                                  "confirm_failures": False}, headers=H(ws))
        assert r.status_code == 201, r.text
        mons.append(r.json()["data"])
    return {"owner": owner, "ws": ws, "cid": cid, "pid": pid, "mons": mons}


def publish(client, s, slug=None, hide_second=True, **extra):
    slug = slug or f"acme-{uuid.uuid4().hex[:8]}"
    s["slug"] = slug
    body = {
        "enabled": True, "slug": slug, "title": "Acme Status",
        "components": [
            {"monitor_id": s["mons"][0]["id"], "name": "Checkout", "visible": True},
            {"monitor_id": s["mons"][1]["id"], "name": "Billing", "visible": not hide_second},
        ],
        **extra,
    }
    r = client.put(f"/api/v1/clients/{s['cid']}/status-page", json=body, headers=H(s["ws"]))
    assert r.status_code == 200, r.text
    return r.json()["data"]


def fail_and_recover(client, s, idx=0, recover=False):
    MockState.mode = "fail500"
    client.post(f"/api/v1/monitors/{s['mons'][idx]['id']}/run-now", headers=H(s["ws"]))
    if recover:
        MockState.mode = "ok"
        client.post(f"/api/v1/monitors/{s['mons'][idx]['id']}/run-now", headers=H(s["ws"]))


# ================================================================ status pages
def test_public_status_page_never_leaks_internals(client, mock_api):
    s = setup(client, mock_api)
    page = publish(client, s)
    assert page["public_url"].endswith(f"/s/{s['slug']}")
    fail_and_recover(client, s, 0)          # Checkout (visible) is down now
    fail_and_recover(client, s, 1)          # Billing (hidden) is down too
    inc = client.get("/api/v1/incidents?status=active", headers=H(s["ws"])).json()["data"]
    assert len(inc) == 2

    client.cookies.clear()  # anonymous visitor
    r = client.get(f"/api/v1/public/status-pages/{s['slug']}")
    assert r.status_code == 200, r.text
    raw = r.text
    d = r.json()["data"]
    # no URL, host, port, IP, internal names, headers, bodies, evidence or raw diagnosis
    for bad in (mock_api, "127.0.0.1", "localhost", "/users/1", "internal-users-svc", "secret-billing-backend",
                "Billing", "evidence", "headers", "Content-Type", "content-type", "Expected a 2xx",
                "explanation", "suggestions", "last_failure_reason", "monitor_id", "incident_id", s["mons"][0]["id"],
                inc[0]["id"], inc[1]["id"], "http://"):
        assert bad not in raw, bad
    assert [c["name"] for c in d["components"]] == ["Checkout"]
    assert d["components"][0]["state"] == "outage" and len(d["components"][0]["days"]) == 90
    assert d["overall"]["state"] == "outage"
    assert len(d["active"]) == 1 and d["active"][0]["title"] == "Checkout: errors"
    assert d["active"][0]["updates"][0]["body"] == "We detected a problem. Checkout is returning errors."
    assert d["powered_by"] is True


def test_ack_shows_investigating_and_posted_updates(client, mock_api):
    s = setup(client, mock_api)
    publish(client, s)
    fail_and_recover(client, s, 0)
    inc = client.get("/api/v1/incidents?status=active", headers=H(s["ws"])).json()["data"][0]
    r = client.post(f"/api/v1/incidents/{inc['id']}/acknowledge", json={}, headers=H(s["ws"]))
    assert r.json()["data"]["acknowledged_by_name"] == "Asha Rao"
    d = client.get(f"/api/v1/public/status-pages/{s['slug']}").json()["data"]
    assert d["active"][0]["state_label"] == "Our team is investigating"
    assert "Our team is investigating." in d["overall"]["text"]
    r = client.post(f"/api/v1/clients/{s['cid']}/status-page/updates",
                    json={"incident_id": inc["id"], "status": "identified", "body": "We found the cause and are fixing it."},
                    headers=H(s["ws"]))
    assert r.status_code == 201, r.text
    d = client.get(f"/api/v1/public/status-pages/{s['slug']}").json()["data"]
    assert d["active"][0]["state"] == "identified"
    assert d["active"][0]["updates"][0]["body"] == "We found the cause and are fixing it."
    # standalone notice
    r = client.post(f"/api/v1/clients/{s['cid']}/status-page/updates",
                    json={"status": "monitoring", "title": "Maintenance on Sunday", "body": "Short maintenance window."},
                    headers=H(s["ws"]))
    assert r.status_code == 201
    d = client.get(f"/api/v1/public/status-pages/{s['slug']}").json()["data"]
    assert any(a["title"] == "Maintenance on Sunday" for a in d["active"])
    # recovery moves the problem to the past
    MockState.mode = "ok"
    client.post(f"/api/v1/monitors/{s['mons'][0]['id']}/run-now", headers=H(s["ws"]))
    d = client.get(f"/api/v1/public/status-pages/{s['slug']}").json()["data"]
    assert d["components"][0]["state"] == "operational"
    assert d["past"] and d["past"][0]["state"] == "resolved"


def test_disabled_and_unknown_pages_404_and_slug_rules(client, mock_api):
    s = setup(client, mock_api)
    publish(client, s, enabled=False)
    assert client.get(f"/api/v1/public/status-pages/{s['slug']}").status_code == 404
    assert client.get("/api/v1/public/status-pages/nope-nope").status_code == 404
    r = client.put(f"/api/v1/clients/{s['cid']}/status-page", json={"enabled": True, "slug": "subscription"}, headers=H(s["ws"]))
    assert r.status_code == 422


def test_badge_removal_and_custom_domain_need_plan(client, mock_api):
    s = setup(client, mock_api, plan=None)  # free
    r = client.put(f"/api/v1/clients/{s['cid']}/status-page",
                   json={"enabled": True, "slug": f"free-{uuid.uuid4().hex[:6]}", "show_powered_by": False}, headers=H(s["ws"]))
    assert r.status_code == 402
    publish(client, s)
    r = client.post(f"/api/v1/clients/{s['cid']}/status-page/domain", json={"domain": "status.acme.example"}, headers=H(s["ws"]))
    assert r.status_code == 402
    sandbox_upgrade(client, s["ws"], "agency")
    publish(client, s, slug=s["slug"], show_powered_by=False)
    assert client.get(f"/api/v1/public/status-pages/{s['slug']}").json()["data"]["powered_by"] is False


def test_custom_domain_verification_and_host_resolve(client, mock_api, monkeypatch):
    from app.services import status_pages as sp

    s = setup(client, mock_api)
    publish(client, s)
    r = client.post(f"/api/v1/clients/{s['cid']}/status-page/domain", json={"domain": f"https://Status.{s['slug']}.example/"}, headers=H(s["ws"]))
    assert r.status_code == 200, r.text
    dom = r.json()["data"]["domain"]
    host = f"status.{s['slug']}.example"
    assert dom["name"] == host and not dom["verified"]
    assert dom["txt"]["name"] == f"_pulseboard.{host}"
    assert client.get(f"/api/v1/public/status-domains/resolve?host={host}").status_code == 404
    monkeypatch.setattr(sp, "lookup_txt", lambda name: [])
    r = client.post(f"/api/v1/clients/{s['cid']}/status-page/domain/verify", headers=H(s["ws"]))
    assert r.json()["data"]["domain"]["verified"] is False
    monkeypatch.setattr(sp, "lookup_txt", lambda name: [dom["txt"]["value"]] if name == dom["txt"]["name"] else [])
    monkeypatch.setattr(sp, "lookup_cname", lambda name: None)
    r = client.post(f"/api/v1/clients/{s['cid']}/status-page/domain/verify", headers=H(s["ws"]))
    assert r.json()["data"]["domain"]["verified"] is True
    assert r.json()["data"]["public_url"] == f"https://{host}"
    r = client.get(f"/api/v1/public/status-domains/resolve?host={host}:443")
    assert r.status_code == 200 and r.json()["data"] == {"slug": s["slug"]}


def test_subscribe_double_opt_in_unsubscribe_and_rate_limit(client, mock_api):
    s = setup(client, mock_api)
    publish(client, s)
    client.cookies.clear()
    email = f"visitor_{int(time.time() * 1000)}@example.org"
    r = client.post(f"/api/v1/public/status-pages/{s['slug']}/subscribe", json={"email": email})
    assert r.status_code == 200, r.text
    body = latest_email(email, "Confirm")
    token = token_from(body)
    assert "/s/subscription?action=confirm" in body
    # not yet confirmed: no updates
    from app.core.database import SessionLocal
    from app.models import StatusPageSubscriber

    db = SessionLocal()
    sub = db.execute(select(StatusPageSubscriber).where(StatusPageSubscriber.email == email)).scalar_one()
    assert sub.confirmed_at is None
    db.close()
    assert client.post("/api/v1/public/status-subscriptions/confirm", json={"token": token + "x"}).status_code == 400
    r = client.post("/api/v1/public/status-subscriptions/confirm", json={"token": token})
    assert r.status_code == 200, r.text
    # a problem on a visible component emails the subscriber, with an unsubscribe link
    client.post("/api/v1/auth/login", json={"email": s["owner"]["email"], "password": "Str0ngPassword!"})
    fail_and_recover(client, s, 0)
    from app.services.status_pages import notify_subscribers

    db = SessionLocal()
    assert notify_subscribers(db) == 1
    assert notify_subscribers(db) == 0  # idempotent
    db.close()
    mail = latest_email(email, "Problem")
    assert "Checkout is returning errors" in mail and mock_api not in mail and "127.0.0.1" not in mail
    unsub = mail.split("Unsubscribe: ")[1].split("token=")[1].split()[0]
    assert client.post("/api/v1/public/status-subscriptions/unsubscribe", json={"token": unsub}).status_code == 200
    # rate limit: 5 subscribe attempts per hour per IP
    client.cookies.clear()
    codes = [client.post(f"/api/v1/public/status-pages/{s['slug']}/subscribe",
                         json={"email": f"x{i}_{time.time()}@example.org"}).status_code for i in range(6)]
    assert codes[-1] == 429


# ================================================================ chat channels
def test_chat_channels_encrypted_masked_and_delivered(client, mock_api, monkeypatch):
    from app.core.database import SessionLocal
    from app.models import NotificationChannel
    from app.services import chat_channels

    s = setup(client, mock_api)
    slack_url = "https://hooks.slack.com/services/T000/B000/abcdefSECRETxyz1234"
    r = client.post("/api/v1/notification-channels", json={"kind": "slack", "name": "Ops Slack", "url": slack_url}, headers=H(s["ws"]))
    assert r.status_code == 201, r.text
    ch = r.json()["data"]
    assert slack_url not in json.dumps(ch) and ch["target"].startswith("https://hooks.slack.com/") and ch["url"] is None
    assert "SECRET" not in client.get("/api/v1/notification-channels", headers=H(s["ws"])).text
    db = SessionLocal()
    row = db.get(NotificationChannel, __import__("uuid").UUID(ch["id"]))
    assert slack_url not in json.dumps(row.config) and slack_url not in (row.secret_encrypted or "")
    db.close()
    # wrong host is refused
    r = client.post("/api/v1/notification-channels", json={"kind": "discord", "name": "x", "url": "https://evil.example/api/webhooks/1"}, headers=H(s["ws"]))
    assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_WEBHOOK_URL"
    r = client.post("/api/v1/notification-channels", json={"kind": "telegram", "name": "TG", "bot_token": "123456:" + "A" * 31 + "Zq9x", "chat_id": "-100123"}, headers=H(s["ws"]))
    assert r.status_code == 201 and "AAAAAAAA" not in r.text
    r = client.post("/api/v1/notification-channels", json={"kind": "sms", "name": "SMS", "phone": "+919812345678"}, headers=H(s["ws"]))
    assert r.status_code == 400 and r.json()["error"]["code"] == "SMS_NOT_CONFIGURED"

    sent = []

    async def fake_probe(req, **_):
        sent.append(req)
        from app.services.http_probe import ProbeResult

        return ProbeResult(ok=True, status_code=200, body=b'{"ok":true}')

    monkeypatch.setattr(chat_channels, "probe", fake_probe)
    fail_and_recover(client, s, 0, recover=True)
    deliver_pending()
    slack = [json.loads(x.body) for x in sent if x.url == slack_url]
    assert len(slack) == 2  # opened + recovered
    down, up = slack
    blob = json.dumps(down)
    assert down["blocks"][0]["type"] == "header" and "Down:" in down["blocks"][0]["text"]["text"]
    assert "Whose side" in blob and "Open incident" in blob and "Open API" in blob
    assert "127.0.0.1" not in blob and "evidence" not in blob and "content-type" not in blob.lower()
    assert "Recovered" in json.dumps(up)
    tg = [x for x in sent if "/sendMessage" in x.url]
    assert tg and json.loads(tg[0].body)["parse_mode"] == "HTML"


def test_chat_message_formats():
    from app.services.chat_channels import discord_message, slack_message, teams_message

    p = {"event": "incident.opened", "monitor_name": "Users API", "monitor_id": "m1", "client_name": "Acme",
         "url": "http://localhost:3000/app/incidents/1",
         "diagnosis": {"headline": "The API returned 500.", "who": "api_provider", "suggestions": ["Retry later"],
                       "evidence": {"headers": {"x": "y"}}}}
    for msg in (slack_message(p), teams_message(p), discord_message(p)):
        blob = json.dumps(msg)
        assert "The API returned 500." in blob and "API provider" in blob and "Retry later" in blob
        assert "evidence" not in blob
    card = teams_message(p)["attachments"][0]
    assert card["contentType"] == "application/vnd.microsoft.card.adaptive"


# ================================================================ reminders ("I'm on it")
def test_reminders_stop_after_acknowledge(client, mock_api):
    from app.core.database import SessionLocal
    from app.models import Incident, NotificationDelivery
    from app.services.reminders import enqueue_reminders

    def count(db, inc_id):
        return len(list(db.execute(select(NotificationDelivery).where(
            NotificationDelivery.event == "incident.reminder", NotificationDelivery.incident_id == inc_id)).scalars()))

    s = setup(client, mock_api)
    fail_and_recover(client, s, 0)
    inc_id = client.get("/api/v1/incidents?status=active", headers=H(s["ws"])).json()["data"][0]["id"]
    db = SessionLocal()
    inc = db.get(Incident, uuid.UUID(inc_id))
    later = inc.started_at + timedelta(minutes=31)
    enqueue_reminders(db, now=later)
    first = count(db, inc.id)  # one per alert channel
    assert first >= 1
    enqueue_reminders(db, now=later)
    assert count(db, inc.id) == first  # deduplicated
    db.close()
    deliver_pending()
    assert "nobody has said they're on it" in latest_email(s["owner"]["email"], "[Still down]")
    r = client.post(f"/api/v1/incidents/{inc_id}/acknowledge", json={}, headers=H(s["ws"]))
    assert r.status_code == 200, r.text
    db = SessionLocal()
    enqueue_reminders(db, now=inc.started_at + timedelta(hours=3))
    assert count(db, inc.id) == first  # "I'm on it" stopped further reminders
    db.close()


# ================================================================ scheduled reports
def test_plain_summary_wording():
    from app.services.report_schedules import plain_summary

    data = {"summary": {"uptime_pct": 99.7, "total_checks": 1000},
            "incidents": [{"duration_seconds": 600, "resolved_at": "x"}, {"duration_seconds": 900, "resolved_at": "y"}]}
    assert plain_summary(data, "this month") == (
        "Your APIs worked 99.7% of the time this month; 2 short problems, both fixed within 15 minutes.")
    assert plain_summary({"summary": {"uptime_pct": 100.0, "total_checks": 5}, "incidents": []}, "this week") == \
        "Your APIs worked 100% of the time this week, with no problems."


def test_report_schedule_test_send_and_worker_run(client, mock_api):
    from app.core.database import SessionLocal
    from app.models import ClientReportSchedule
    from app.services.report_schedules import run_due

    s = setup(client, mock_api)
    fail_and_recover(client, s, 0, recover=True)
    r = client.put(f"/api/v1/clients/{s['cid']}/report-schedule",
                   json={"enabled": True, "frequency": "weekly", "day": 0, "recipients": ["cto@acme.example"]}, headers=H(s["ws"]))
    assert r.status_code == 200, r.text
    assert r.json()["data"]["next_run_at"] and r.json()["data"]["description"].startswith("Every Monday")
    r = client.post(f"/api/v1/clients/{s['cid']}/report-schedule/test", headers=H(s["ws"]))
    assert r.status_code == 200, r.text
    mail = latest_email(s["owner"]["email"], "[Test]")
    assert "Your APIs worked" in mail and "/r/" in mail and mock_api not in mail
    db = SessionLocal()
    sched = db.execute(select(ClientReportSchedule)).scalars().all()[-1]
    sched.next_run_at = datetime.now(timezone.utc) - timedelta(minutes=1)
    db.commit()
    assert run_due(db) >= 1
    db.refresh(sched)
    assert sched.last_sent_at and sched.next_run_at > datetime.now(timezone.utc) and sched.last_error is None
    db.close()
    assert "reliability report" in latest_email("cto@acme.example", "reliability report")


# ================================================================ audit fixes
def test_a04_report_downtime_is_one_figure(client, mock_api):
    s = setup(client, mock_api)
    for _ in range(2):
        fail_and_recover(client, s, 0)
    MockState.mode = "ok"
    client.post(f"/api/v1/monitors/{s['mons'][0]['id']}/run-now", headers=H(s["ws"]))
    end = datetime.now(timezone.utc) + timedelta(minutes=1)
    r = client.post("/api/v1/reports", json={"kind": "weekly", "client_id": s["cid"], "period_end": end.isoformat(),
                                             "period_start": (end - timedelta(days=7)).isoformat()}, headers=H(s["ws"]))
    assert r.status_code == 201, r.text
    rep = r.json()["data"]
    assert rep["title"] == "Weekly reliability report"  # A-13
    data = rep["data"]
    sla = data["deep"]["sla"]
    assert data["summary"]["downtime_seconds"] == sla["actual_downtime_seconds"] == sla["worst_monitor_downtime_seconds"] > 0
    # met / missed, achieved % and the error budget all agree
    assert sla["met"] == (sla["actual_downtime_seconds"] <= sla["allowed_downtime_seconds"])
    assert sla["met"] == (sla["achieved_pct"] >= sla["target_pct"])
    assert sla["met"] == (sla["error_budget_used_pct"] <= 100)
    assert sla["error_budget_remaining_seconds"] == sla["allowed_downtime_seconds"] - sla["actual_downtime_seconds"]
    # incident reasons in client reports are generic (no raw technical message)
    assert all("Expected a 2xx" not in (i["reason"] or "") for i in data["incidents"])
    pdf = client.get(f"/api/v1/reports/{rep['id']}/pdf", headers=H(s["ws"]))
    assert pdf.content[:4] == b"%PDF"


def test_a06_channels_masked_and_filtered_for_restricted_roles(client, mock_api):
    s = setup(client, mock_api)
    ws = s["ws"]
    c2 = client.post("/api/v1/clients", json={"name": "Other Co"}, headers=H(ws)).json()["data"]["id"]
    client.post("/api/v1/notification-channels", json={"kind": "email", "name": "Acme team", "recipients": ["boss@acme.example"],
                                                       "client_id": s["cid"]}, headers=H(ws))
    client.post("/api/v1/notification-channels", json={"kind": "webhook", "name": "Other hook",
                                                       "url": "https://hooks.example.com/secret-path-123", "client_id": c2}, headers=H(ws))
    member_email = f"member_{int(time.time() * 1000)}@agencymail.io"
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
    owner_view = client.get("/api/v1/notification-channels", headers=H(ws)).text
    assert "boss@acme.example" in owner_view and "secret-path-123" in owner_view
    client.patch(f"/api/v1/workspaces/{ws}/members/{member_id}", json={"all_clients": False, "client_ids": [s["cid"]]}, headers=H(ws))
    client.cookies.clear()
    client.post("/api/v1/auth/login", json={"email": member_email, "password": "Str0ngPassword!"})
    r = client.get("/api/v1/notification-channels", headers=H(ws))
    assert r.status_code == 200
    names = [c["name"] for c in r.json()["data"]]
    assert "Acme team" in names and "Other hook" not in names
    assert "boss@acme.example" not in r.text and "secret-path-123" not in r.text
    assert client.post("/api/v1/notification-channels", json={"kind": "email", "name": "x", "recipients": ["a@b.co"]},
                       headers=H(ws)).status_code == 403


@pytest.mark.parametrize("kind,url,ok_", [
    ("slack", "https://hooks.slack.com/services/T1/B1/xyz", True),
    ("slack", "https://hooks.slack.com.evil.io/services/x", False),
    ("teams", "https://acme.webhook.office.com/webhookb2/abc", True),
    ("teams", "https://prod-01.westus.logic.azure.com/workflows/abc", True),
    ("discord", "https://discord.com/api/webhooks/1/abc", True),
    ("discord", "http://discord.com/api/webhooks/1/abc", False),
])
def test_webhook_host_validation(kind, url, ok_):
    from app.services.chat_channels import ChannelConfigError, validate_webhook_url

    if ok_:
        assert validate_webhook_url(kind, url) == url
    else:
        with pytest.raises(ChannelConfigError):
            validate_webhook_url(kind, url)


_ = asyncio
