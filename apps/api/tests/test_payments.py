"""Real payment providers (Stripe, Razorpay): signatures, idempotency, event mapping, plan-change policy.

Every webhook here is a locally signed fixture payload; provider REST calls use httpx.MockTransport.
No network access.
"""
import json
import time
import uuid

import httpx
import pytest

from app.services.payments import razorpay as rzp
from app.services.payments import stripe as stp
from tests.conftest import make_user, make_workspace

STRIPE_SECRET = "whsec_stripe_test_0123456789"
RZP_SECRET = "rzp_webhook_test_0123456789"


def H(ws):  # noqa: N802
    return {"X-Workspace-Id": ws}


@pytest.fixture()
def providers(monkeypatch):
    """Configure both providers' webhook secrets and price/plan ids (env-style) on the live settings object."""
    from app.core.config import get_settings

    s = get_settings()
    values = {
        "stripe_secret_key": "sk_test_x",
        "stripe_webhook_secret": STRIPE_SECRET,
        "razorpay_key_id": "rzp_test_x",
        "razorpay_key_secret": "rzp_secret_x",
        "razorpay_webhook_secret": RZP_SECRET,
    }
    for plan in ("developer", "agency", "agency_pro"):
        for cycle in ("monthly", "annual"):
            values[f"stripe_price_{plan}_{cycle}"] = f"price_{plan}_{cycle}"
            values[f"razorpay_plan_{plan}_{cycle}"] = f"plan_{plan}_{cycle}"
    for k, v in values.items():
        monkeypatch.setattr(s, k, v)
    yield s


def sub_state(client, ws):
    return client.get("/api/v1/billing/subscription", headers=H(ws)).json()["data"]


# ---------------------------------------------------------------- stripe helpers
def stripe_event(etype, obj, created=None, eid=None):
    return {"id": eid or f"evt_{uuid.uuid4().hex[:16]}", "type": etype, "created": created or int(time.time()), "data": {"object": obj}}


def post_stripe(client, evt, secret=STRIPE_SECRET, ts=None):
    raw = json.dumps(evt).encode()
    return client.post("/api/v1/billing/webhooks/stripe", content=raw, headers={"Stripe-Signature": stp.sign(secret, raw, ts)})


def checkout_completed(ws, plan="agency", cycle="monthly", sub_id="sub_1", cus="cus_1", **kw):
    return stripe_event(
        "checkout.session.completed",
        {"id": "cs_test_1", "object": "checkout.session", "mode": "subscription", "payment_status": "paid",
         "client_reference_id": None, "customer": cus, "subscription": sub_id, "amount_total": 2900, "currency": "usd",
         "metadata": {"workspace_id": ws, "plan_code": plan, "billing_cycle": cycle}},
        **kw,
    )


def stripe_sub(ws, status="active", price="price_agency_monthly", sub_id="sub_1", cancel=False, period_end=None):
    return {"id": sub_id, "object": "subscription", "customer": "cus_1", "status": status, "cancel_at_period_end": cancel,
            "items": {"data": [{"id": "si_1", "price": {"id": price}, "current_period_end": period_end or int(time.time()) + 30 * 86400}]},
            "metadata": {"workspace_id": ws}}


def stripe_invoice(ws, inv_id="in_1", sub_id="sub_1", amount=2900, price="price_agency_monthly"):
    now = int(time.time())
    return {"id": inv_id, "object": "invoice", "customer": "cus_1", "subscription": sub_id, "amount_paid": amount, "amount_due": amount,
            "currency": "usd", "hosted_invoice_url": f"https://invoice.stripe.com/i/{inv_id}",
            "subscription_details": {"metadata": {"workspace_id": ws}},
            "lines": {"data": [{"price": {"id": price}, "period": {"start": now, "end": now + 30 * 86400}}]}}


# ---------------------------------------------------------------- signatures
def test_stripe_signature_scheme():
    raw = b'{"id":"evt_1"}'
    now = int(time.time())
    stp.verify_signature(STRIPE_SECRET, stp.sign(STRIPE_SECRET, raw, now), raw)  # valid
    # several v1 signatures during secret rotation: any match is accepted
    good = stp.sign(STRIPE_SECRET, raw, now).split("v1=")[1]
    stp.verify_signature(STRIPE_SECRET, f"t={now},v1={'0' * 64},v1={good},v0=abc", raw)
    bad_cases = [
        stp.sign("whsec_other", raw, now),  # wrong secret
        stp.sign(STRIPE_SECRET, raw, now - 301),  # outside the 5-minute tolerance
        stp.sign(STRIPE_SECRET, raw, now + 400),  # from the future
        f"t={now}",  # no v1
        "v1=abc",  # no timestamp
        "garbage",
        "",
    ]
    for header in bad_cases:
        with pytest.raises(stp.SignatureError):
            stp.verify_signature(STRIPE_SECRET, header, raw)
    with pytest.raises(stp.SignatureError):  # body tampered after signing
        stp.verify_signature(STRIPE_SECRET, stp.sign(STRIPE_SECRET, raw, now), raw + b" ")
    with pytest.raises(stp.SignatureError):  # unconfigured secret never verifies
        stp.verify_signature("", stp.sign("", raw, now), raw)


def test_razorpay_signature_scheme():
    raw = b'{"event":"subscription.activated"}'
    rzp.verify_signature(RZP_SECRET, rzp.sign(RZP_SECRET, raw), raw)
    for header in (rzp.sign("other", raw), "", None, "deadbeef"):
        with pytest.raises(rzp.SignatureError):
            rzp.verify_signature(RZP_SECRET, header, raw)
    with pytest.raises(rzp.SignatureError):
        rzp.verify_signature(RZP_SECRET, rzp.sign(RZP_SECRET, raw), raw + b"x")


def test_webhook_endpoints_reject_bad_signatures(client, providers):
    make_user(client)
    ws = make_workspace(client)
    evt = checkout_completed(ws)
    raw = json.dumps(evt).encode()
    for headers in ({}, {"Stripe-Signature": "t=1,v1=deadbeef"}, {"Stripe-Signature": stp.sign(STRIPE_SECRET, raw, int(time.time()) - 3600)},
                    {"Stripe-Signature": stp.sign("whsec_wrong", raw)}):
        r = client.post("/api/v1/billing/webhooks/stripe", content=raw, headers=headers)
        assert r.status_code == 400 and r.json()["error"]["code"] == "INVALID_SIGNATURE"
    r = client.post("/api/v1/billing/webhooks/razorpay", content=raw, headers={"X-Razorpay-Signature": rzp.sign("nope", raw)})
    assert r.status_code == 400
    assert sub_state(client, ws)["effective_plan"] == "free"


def test_webhooks_refuse_when_secret_not_configured(client, monkeypatch):
    from app.core.config import get_settings

    monkeypatch.setattr(get_settings(), "stripe_webhook_secret", "")
    raw = b'{"id":"evt_x","type":"invoice.paid","created":1,"data":{"object":{}}}'
    r = client.post("/api/v1/billing/webhooks/stripe", content=raw, headers={"Stripe-Signature": stp.sign("", raw)})
    assert r.status_code == 400


# ---------------------------------------------------------------- stripe lifecycle
def test_stripe_lifecycle_idempotent_and_mapped(client, providers):
    make_user(client)
    ws = make_workspace(client)

    evt = checkout_completed(ws)
    r = post_stripe(client, evt)
    assert r.status_code == 200 and r.json()["data"]["applied"] is True
    s = sub_state(client, ws)
    assert s["effective_plan"] == "agency" and s["provider"] == "stripe" and s["can_manage_billing"] is True
    # exact replay: recorded once, no second effect
    assert post_stripe(client, evt).json()["data"]["duplicate"] is True

    # first invoice: recorded in USD with the hosted receipt; a re-sent copy under a new event id adds nothing
    post_stripe(client, stripe_event("invoice.paid", stripe_invoice(ws)))
    post_stripe(client, stripe_event("invoice.paid", stripe_invoice(ws)))
    invs = client.get("/api/v1/billing/invoices", headers=H(ws)).json()["data"]
    assert len(invs) == 1 and invs[0]["currency"] == "USD" and invs[0]["amount"] == 2900 and invs[0]["receipt_url"]

    # failed renewal -> past_due with grace (features stay on)
    post_stripe(client, stripe_event("invoice.payment_failed", stripe_invoice(ws, inv_id="in_2")))
    s = sub_state(client, ws)
    assert s["status"] == "past_due" and s["effective_plan"] == "agency" and s["grace_until"]
    # paid later -> active again
    post_stripe(client, stripe_event("invoice.paid", stripe_invoice(ws, inv_id="in_2")))
    assert sub_state(client, ws)["status"] == "active"

    # plan change made in the Stripe portal arrives as subscription.updated with a new price
    post_stripe(client, stripe_event("customer.subscription.updated", stripe_sub(ws, price="price_agency_pro_annual")))
    s = sub_state(client, ws)
    assert s["effective_plan"] == "agency_pro" and s["billing_cycle"] == "annual"
    # Stripe status past_due / unpaid -> past_due
    post_stripe(client, stripe_event("customer.subscription.updated", stripe_sub(ws, status="unpaid", price="price_agency_pro_annual")))
    assert sub_state(client, ws)["status"] == "past_due"
    # "incomplete" changes nothing
    post_stripe(client, stripe_event("customer.subscription.updated", stripe_sub(ws, status="incomplete")))
    assert sub_state(client, ws)["effective_plan"] == "agency_pro"

    # deletion -> free; then a delayed, older "active" update must not resurrect it
    deleted_at = int(time.time()) + 5
    post_stripe(client, stripe_event("customer.subscription.deleted", stripe_sub(ws, status="canceled"), created=deleted_at))
    assert sub_state(client, ws)["effective_plan"] == "free"
    r = post_stripe(client, stripe_event("customer.subscription.updated", stripe_sub(ws), created=deleted_at - 60))
    assert r.json()["data"]["applied"] is False
    assert sub_state(client, ws)["effective_plan"] == "free"


def test_stripe_events_for_replaced_subscription_are_ignored(client, providers):
    make_user(client)
    ws = make_workspace(client)
    post_stripe(client, checkout_completed(ws, sub_id="sub_new"))
    r = post_stripe(client, stripe_event("customer.subscription.deleted", stripe_sub(ws, status="canceled", sub_id="sub_old")))
    assert r.json()["data"]["applied"] is False
    assert sub_state(client, ws)["effective_plan"] == "agency"


def test_unpaid_checkout_session_does_not_unlock(client, providers):
    make_user(client)
    ws = make_workspace(client)
    evt = checkout_completed(ws)
    evt["data"]["object"]["payment_status"] = "unpaid"  # e.g. async bank debit still pending
    assert post_stripe(client, evt).status_code == 200
    assert sub_state(client, ws)["effective_plan"] == "free"


def test_stripe_checkout_is_server_side_and_unlocks_nothing(client, providers, monkeypatch):
    calls = []

    def handler(request: httpx.Request):
        calls.append(request)
        assert request.url.path == "/v1/checkout/sessions"
        assert request.headers["Idempotency-Key"].startswith("checkout-")
        return httpx.Response(200, json={"id": "cs_live_1", "url": "https://checkout.stripe.com/c/pay/cs_live_1"})

    monkeypatch.setattr(stp, "TRANSPORT", httpx.MockTransport(handler))
    monkeypatch.setattr(providers, "payment_provider", "stripe")
    make_user(client)
    ws = make_workspace(client)
    r = client.post("/api/v1/billing/checkout", json={"plan_code": "developer", "billing_cycle": "annual"}, headers=H(ws))
    assert r.status_code == 201, r.text
    d = r.json()["data"]
    assert d["checkout_url"].startswith("https://checkout.stripe.com/") and d["currency"] == "USD" and d["amount"] == 9000
    form = dict(httpx.QueryParams(calls[0].content.decode()))
    assert form["line_items[0][price]"] == "price_developer_annual"
    assert form["subscription_data[metadata][workspace_id]"] == ws and form["client_reference_id"] == d["checkout_id"]
    # the browser returning from Stripe ("success" redirect) changes nothing
    c = client.get(f"/api/v1/billing/checkout/{d['checkout_id']}", headers=H(ws)).json()["data"]
    assert c["status"] == "open" and c["provider"] == "stripe"
    assert sub_state(client, ws)["effective_plan"] == "free"
    # sandbox-only routes don't exist for real providers
    r = client.post(f"/api/v1/billing/sandbox/checkout/{d['checkout_id']}/complete", json={"outcome": "success"}, headers=H(ws))
    assert r.status_code == 404
    # the verified webhook closes the checkout and unlocks
    evt = checkout_completed(ws, plan="developer", cycle="annual")
    evt["data"]["object"]["client_reference_id"] = d["checkout_id"]
    post_stripe(client, evt)
    assert client.get(f"/api/v1/billing/checkout/{d['checkout_id']}", headers=H(ws)).json()["data"]["status"] == "completed"
    assert sub_state(client, ws)["effective_plan"] == "developer"


def test_stripe_portal_and_provider_errors(client, providers, monkeypatch):
    monkeypatch.setattr(stp, "TRANSPORT", httpx.MockTransport(
        lambda req: httpx.Response(200, json={"url": "https://billing.stripe.com/p/session/x"}) if req.url.path == "/v1/billing_portal/sessions"
        else httpx.Response(400, json={"error": {"message": "No such subscription"}})))
    make_user(client)
    ws = make_workspace(client)
    assert client.post("/api/v1/billing/portal", headers=H(ws)).status_code == 400  # no Stripe customer yet
    post_stripe(client, checkout_completed(ws))
    r = client.post("/api/v1/billing/portal", headers=H(ws))
    assert r.status_code == 200 and r.json()["data"]["url"].startswith("https://billing.stripe.com/")
    # cancel goes to Stripe first; a provider error is surfaced and nothing changes locally
    r = client.post("/api/v1/billing/cancel", headers=H(ws))
    assert r.status_code == 502 and r.json()["error"]["code"] == "PAYMENT_PROVIDER_ERROR"
    assert sub_state(client, ws)["cancel_at_period_end"] is False


# ---------------------------------------------------------------- razorpay lifecycle
def rzp_event(etype, ws, sub_status="active", plan_id="plan_agency_monthly", payment=None, sub_id="sub_R1", created=None):
    now = int(time.time())
    payload = {"subscription": {"entity": {"id": sub_id, "plan_id": plan_id, "status": sub_status, "customer_id": "cust_R1",
                                           "current_start": now, "current_end": now + 30 * 86400,
                                           "notes": {"workspace_id": ws}}}}
    if payment:
        payload["payment"] = {"entity": payment}
    return {"entity": "event", "event": etype, "contains": list(payload), "payload": payload, "created_at": created or now}


def post_rzp(client, evt, event_id=None, secret=RZP_SECRET):
    raw = json.dumps(evt).encode()
    headers = {"X-Razorpay-Signature": rzp.sign(secret, raw), "X-Razorpay-Event-Id": event_id or f"evt_{uuid.uuid4().hex[:14]}"}
    return client.post("/api/v1/billing/webhooks/razorpay", content=raw, headers=headers)


def test_razorpay_lifecycle(client, providers):
    make_user(client)
    ws = make_workspace(client)
    r = post_rzp(client, rzp_event("subscription.activated", ws), event_id="evt_act_1")
    assert r.status_code == 200, r.text
    s = sub_state(client, ws)
    assert s["effective_plan"] == "agency" and s["provider"] == "razorpay"
    # replay with the same event id: no-op
    assert post_rzp(client, rzp_event("subscription.activated", ws), event_id="evt_act_1").json()["data"]["duplicate"] is True

    pay = {"id": "pay_1", "amount": 199900, "currency": "INR", "status": "captured"}
    post_rzp(client, rzp_event("subscription.charged", ws, payment=pay))
    post_rzp(client, rzp_event("subscription.charged", ws, payment=pay))  # redelivered under a new id: invoice once
    invs = client.get("/api/v1/billing/invoices", headers=H(ws)).json()["data"]
    assert len(invs) == 1 and invs[0]["currency"] == "INR" and invs[0]["amount"] == 199900

    # payment.failed carries the payment entity; found via notes / subscription id
    failed = {"id": "pay_2", "amount": 199900, "currency": "INR", "status": "failed", "notes": {"workspace_id": ws}}
    post_rzp(client, {"entity": "event", "event": "payment.failed", "payload": {"payment": {"entity": failed}}, "created_at": int(time.time())})
    assert sub_state(client, ws)["status"] == "past_due"
    post_rzp(client, rzp_event("subscription.charged", ws, payment={**pay, "id": "pay_3"}))
    assert sub_state(client, ws)["status"] == "active"

    post_rzp(client, rzp_event("subscription.halted", ws, sub_status="halted"))
    s = sub_state(client, ws)
    assert s["status"] == "past_due" and s["effective_plan"] == "agency"  # grace period

    post_rzp(client, rzp_event("subscription.cancelled", ws, sub_status="cancelled"))
    assert sub_state(client, ws)["effective_plan"] == "free"


def test_razorpay_checkout_creates_subscription_server_side(client, providers, monkeypatch):
    seen = {}

    def handler(request: httpx.Request):
        seen["body"] = json.loads(request.content)
        seen["path"] = request.url.path
        return httpx.Response(200, json={"id": "sub_R9", "short_url": "https://rzp.io/i/abc123", "status": "created"})

    monkeypatch.setattr(rzp, "TRANSPORT", httpx.MockTransport(handler))
    monkeypatch.setattr(providers, "payment_provider", "razorpay")
    make_user(client)
    ws = make_workspace(client)
    r = client.post("/api/v1/billing/checkout", json={"plan_code": "agency"}, headers=H(ws))
    assert r.status_code == 201, r.text
    d = r.json()["data"]
    assert d["checkout_url"] == "https://rzp.io/i/abc123" and d["currency"] == "INR" and d["amount"] == 199900
    assert seen["path"] == "/v1/subscriptions" and seen["body"]["plan_id"] == "plan_agency_monthly"
    assert seen["body"]["notes"]["workspace_id"] == ws
    assert sub_state(client, ws)["effective_plan"] == "free"


def test_missing_price_id_is_a_clear_error(client, providers, monkeypatch):
    monkeypatch.setattr(providers, "payment_provider", "stripe")
    monkeypatch.setattr(providers, "stripe_price_agency_monthly", "")
    make_user(client)
    ws = make_workspace(client)
    r = client.post("/api/v1/billing/checkout", json={"plan_code": "agency"}, headers=H(ws))
    assert r.status_code == 503 and r.json()["error"]["code"] == "PLAN_NOT_CONFIGURED"


def test_production_requires_provider_settings():
    from app.core.config import Settings, production_problems

    s = Settings(payment_provider="stripe", stripe_secret_key="", _env_file=None)
    assert any("STRIPE_SECRET_KEY" in p for p in production_problems(s))
    s = Settings(payment_provider="razorpay", _env_file=None)
    assert any("RAZORPAY_PLAN_AGENCY_MONTHLY" in p for p in production_problems(s))


# ---------------------------------------------------------------- plan-change policy (audit A-03, A-10)
def sandbox_upgrade(client, ws, plan="agency", cycle="monthly"):
    r = client.post("/api/v1/billing/checkout", json={"plan_code": plan, "billing_cycle": cycle}, headers=H(ws))
    assert r.status_code == 201, r.text
    cid = r.json()["data"]["checkout_id"]
    r = client.post(f"/api/v1/billing/sandbox/checkout/{cid}/complete", json={"outcome": "success"}, headers=H(ws))
    assert r.status_code == 200, r.text


def test_cycle_switch_requires_payment(client):
    """A-03: switching monthly -> annual on the same plan must go through checkout, never switch instantly."""
    make_user(client)
    ws = make_workspace(client)
    sandbox_upgrade(client, ws, "agency", "monthly")
    before = sub_state(client, ws)
    r = client.post("/api/v1/billing/change-plan", json={"plan_code": "agency", "billing_cycle": "annual"}, headers=H(ws))
    assert r.status_code == 201, r.text
    d = r.json()["data"]
    assert d["checkout_id"], "a cycle upgrade must return a checkout, not a changed subscription"
    after = sub_state(client, ws)
    assert after["billing_cycle"] == "monthly" and after["current_period_end"] == before["current_period_end"]
    # A-10: the unused part of the paid month is credited
    c = client.get(f"/api/v1/billing/checkout/{d['checkout_id']}", headers=H(ws)).json()["data"]
    assert c["kind"] == "cycle_change" and c["credit_amount"] > 190000 and c["amount"] == 1999000 - c["credit_amount"]
    # only the verified (sandbox) webhook switches the cycle
    client.post(f"/api/v1/billing/sandbox/checkout/{d['checkout_id']}/complete", json={"outcome": "success"}, headers=H(ws))
    assert sub_state(client, ws)["billing_cycle"] == "annual"

    # annual -> monthly is scheduled for the period end, not applied now
    r = client.post("/api/v1/billing/change-plan", json={"plan_code": "agency", "billing_cycle": "monthly"}, headers=H(ws))
    assert r.status_code == 200, r.text
    s = r.json()["data"]
    assert s["billing_cycle"] == "annual" and s["pending_billing_cycle"] == "monthly"
    # checkout can't be used to sneak a "downgrade" through as a payment either
    r = client.post("/api/v1/billing/checkout", json={"plan_code": "developer"}, headers=H(ws))
    assert r.status_code == 400 and r.json()["error"]["code"] == "USE_CHANGE_PLAN"


def test_downgrade_is_scheduled_and_checks_every_limit(client, mock_api):
    """A-10: downgrades keep the paid period, and are refused while usage (incl. workspaces) exceeds the target."""
    make_user(client)
    ws = make_workspace(client)
    sandbox_upgrade(client, ws, "agency_pro")
    ws2 = make_workspace(client, "Second Agency")  # Agency Pro allows 3 workspaces
    r = client.post("/api/v1/billing/change-plan", json={"plan_code": "agency"}, headers=H(ws))
    assert r.status_code == 409 and r.json()["error"]["code"] == "USAGE_EXCEEDS_PLAN"
    assert any(o["resource"] == "workspaces" for o in r.json()["error"]["details"])

    # monitors faster than the target plan allows are reported too
    c = client.post("/api/v1/clients", json={"name": "C"}, headers=H(ws)).json()["data"]["id"]
    p = client.post("/api/v1/projects", json={"client_id": c, "name": "P"}, headers=H(ws)).json()["data"]["id"]
    m = client.post("/api/v1/monitors", json={"name": "Fast", "project_id": p, "url": f"{mock_api}/users/1", "interval_seconds": 60},
                    headers=H(ws))
    assert m.status_code == 201, m.text
    r = client.post("/api/v1/billing/change-plan", json={"plan_code": "agency"}, headers=H(ws2))
    assert r.status_code == 409
    r = client.post("/api/v1/billing/change-plan", json={"plan_code": "free"}, headers=H(ws2))  # free = cancel, always allowed
    assert r.status_code in (200, 400)

    # after removing the extra workspace, the downgrade is accepted but only scheduled
    from sqlalchemy import update

    from app.core.database import SessionLocal
    from app.models import Monitor, Workspace

    db = SessionLocal()
    db.execute(update(Workspace).where(Workspace.id == uuid.UUID(ws2)).values(deleted_at=Workspace.created_at))
    db.execute(update(Monitor).where(Monitor.id == uuid.UUID(m.json()["data"]["id"])).values(interval_seconds=300))
    db.commit()
    db.close()
    r = client.post("/api/v1/billing/change-plan", json={"plan_code": "agency"}, headers=H(ws))
    assert r.status_code == 200, r.text
    s = r.json()["data"]
    assert s["effective_plan"] == "agency_pro" and s["pending_plan_code"] == "agency"
    # renewal applies it
    r = client.post("/api/v1/billing/sandbox/simulate", json={"event": "invoice.paid"}, headers=H(ws))
    s = r.json()["data"]["subscription"]
    assert s["effective_plan"] == "agency" and s["pending_plan_code"] is None


def test_billing_profile_and_invoice_pdf(client):
    make_user(client)
    ws = make_workspace(client)
    r = client.put("/api/v1/billing/profile", json={"name": "Acme Digital LLP", "address": "1 MG Road\nBengaluru", "country": "India",
                                                    "tax_id": "29abcde1234f1z5", "email": "accounts@acme.test"}, headers=H(ws))
    assert r.status_code == 200 and r.json()["data"]["tax_id"] == "29ABCDE1234F1Z5"
    sandbox_upgrade(client, ws, "developer")
    inv = client.get("/api/v1/billing/invoices", headers=H(ws)).json()["data"][0]
    r = client.get(f"/api/v1/billing/invoices/{inv['id']}/pdf", headers=H(ws))
    assert r.status_code == 200 and r.content.startswith(b"%PDF") and r.headers["content-type"] == "application/pdf"
