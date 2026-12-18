"""Plans, subscriptions, checkout and verified payment webhooks.

Paid features are unlocked ONLY by a signature-verified provider webhook, never by a browser
redirect. PAYMENT_PROVIDER selects the provider:
- sandbox  (development): emits real signed webhooks through the same verification path;
- stripe   (worldwide, USD): Checkout + Billing portal, `Stripe-Signature` webhooks;
- razorpay (India, INR): Subscriptions API, `X-Razorpay-Signature` webhooks.

Plan-change policy (all providers):
- upgrades and monthly->annual switches are paid first (checkout, or a prorated provider change);
- downgrades and annual->monthly switches are scheduled for the end of the paid period, and are
  refused while the workspace uses more than the target plan allows.
"""
from __future__ import annotations

import json
import logging
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from fastapi import APIRouter, Depends, Header, Request, Response
from pydantic import Field
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import WorkspaceContext, get_workspace_context
from app.core.exceptions import AppError, bad_request, conflict, not_found, ok
from app.core.plans import PLAN_ORDER, PLANS, public_plans
from app.core.security import sign_payload, verify_signature
from app.models import CheckoutSession, Invoice, PaymentEvent, Subscription
from app.modules.common import Schema, audit, iso
from app.services.entitlements import entitlements, overages_for, usage
from app.services.payments import CURRENCY, REAL_PROVIDERS, active_provider_name, get_provider
from app.services.payments import razorpay as rzp
from app.services.payments import stripe as stp
from app.services.payments.events import apply_provider_event, record_invoice

log = logging.getLogger("app.billing")
router = APIRouter(prefix="/billing", tags=["billing"])
SIG_HEADER = "X-Provider-Signature"
MAX_WEBHOOK_BYTES = 256_000


class CheckoutIn(Schema):
    plan_code: Literal["developer", "agency", "agency_pro"]
    billing_cycle: Literal["monthly", "annual"] = "monthly"


class ChangePlanIn(Schema):
    plan_code: Literal["free", "developer", "agency", "agency_pro"]
    billing_cycle: Literal["monthly", "annual"] = "monthly"


class SandboxPayIn(Schema):
    outcome: Literal["success", "failure"] = "success"


class SandboxEventIn(Schema):
    event: Literal["invoice.paid", "invoice.payment_failed", "subscription.canceled"]


class BillingProfileIn(Schema):
    name: str = Field(default="", max_length=200)
    email: str = Field(default="", max_length=320)
    address: str = Field(default="", max_length=600)
    country: str = Field(default="", max_length=60)
    tax_id: str = Field(default="", max_length=40, description="GSTIN (India) or VAT number")


# ---------------------------------------------------------------- helpers
def _sub(db: Session, ws_id: uuid.UUID) -> Subscription:
    sub = db.execute(select(Subscription).where(Subscription.workspace_id == ws_id)).scalar_one_or_none()
    if sub is None:
        sub = Subscription(workspace_id=ws_id, plan_code="free", status="active")
        db.add(sub)
        db.flush()
    return sub


def _currency(provider: str | None = None) -> str:
    return CURRENCY.get(provider or active_provider_name(), "INR")


def _price(plan: str, cycle: str, currency: str = "INR") -> int:
    """Catalogue price in minor units (paise / cents)."""
    p = PLANS[plan]
    if currency == "USD":
        return int((p["price_usd_annual"] if cycle == "annual" else p["price_usd_monthly"]) * 100)
    return int((p["price_annual"] if cycle == "annual" else p["price_monthly"]) * 100)


def _rank(plan: str, cycle: str) -> tuple[int, int]:
    return PLAN_ORDER.index(plan), 1 if cycle == "annual" else 0


def _is_live(sub: Subscription, effective: str) -> bool:
    return effective != "free" and sub.status != "canceled"


def _live_real(sub: Subscription, effective: str) -> bool:
    """A paid subscription that lives at a real provider (changes go through the provider, not a new checkout)."""
    return _is_live(sub, effective) and sub.provider in REAL_PROVIDERS and bool(sub.provider_subscription_id)


def _credit(sub: Subscription, effective: str, currency: str) -> int:
    """Value of the unused part of the current paid period (sandbox checkout proration)."""
    now = datetime.now(timezone.utc)
    if not _is_live(sub, effective) or not sub.current_period_end or sub.current_period_end <= now:
        return 0
    days = 365 if sub.billing_cycle == "annual" else 30
    left = min((sub.current_period_end - now).total_seconds() / (days * 86400), 1.0)
    return int(round(_price(sub.plan_code, sub.billing_cycle, currency) * left))


def _profile(sub: Subscription) -> dict[str, str]:
    base = {"name": "", "email": "", "address": "", "country": "", "tax_id": ""}
    return {**base, **(sub.billing_profile or {})}


def sub_out(db: Session, ws_id: uuid.UUID) -> dict[str, Any]:
    sub = _sub(db, ws_id)
    ent = entitlements(db, ws_id)
    provider = active_provider_name()
    return {
        "plan_code": sub.plan_code,
        "effective_plan": ent["plan"],
        "plan_name": ent["name"],
        "status": sub.status,
        "billing_cycle": sub.billing_cycle,
        "current_period_end": iso(sub.current_period_end),
        "cancel_at_period_end": sub.cancel_at_period_end,
        "grace_until": iso(sub.grace_until),
        "provider": sub.provider,
        "pending_plan_code": sub.pending_plan_code,
        "pending_billing_cycle": sub.pending_billing_cycle,
        # provider used for new checkouts, and its currency
        "checkout_provider": provider,
        "currency": _currency(sub.provider if sub.provider in REAL_PROVIDERS and _is_live(sub, ent["plan"]) else provider),
        "can_manage_billing": sub.provider == "stripe" and bool(sub.provider_customer_id),
        "billing_profile": _profile(sub),
        "limits": ent["limits"],
        "features": ent["features"],
        "usage": usage(db, ws_id),
    }


def _over_error(over: list[dict[str, Any]], verb: str = "downgrading") -> AppError:
    def label(o: dict[str, Any]) -> str:
        if o.get("message"):
            return str(o["message"])
        return f"{o['resource'].replace('_', ' ')} {o['current']}/{o['limit']}"

    return AppError(409, "USAGE_EXCEEDS_PLAN", f"Reduce your usage before {verb}: " + ", ".join(label(o) for o in over), over)


# ---------------------------------------------------------------- read
@router.get("/plans")
def plans():
    return ok(public_plans())


@router.get("/subscription")
def subscription(ctx: WorkspaceContext = Depends(get_workspace_context)):
    out = sub_out(ctx.db, ctx.ws_id)
    ctx.db.commit()
    return ok(out)


# ---------------------------------------------------------------- checkout
def _provider_change(ctx: WorkspaceContext, sub: Subscription, plan: str, cycle: str, upgrade: bool) -> dict[str, Any]:
    """Change the plan at the provider. Entitlements follow when its verified webhook arrives."""
    get_provider(sub.provider).change_plan(sub.provider_subscription_id, plan, cycle, upgrade)
    sub.pending_plan_code, sub.pending_billing_cycle = plan, cycle
    sub.updated_at = datetime.now(timezone.utc)
    audit(ctx.db, ctx.ws_id, ctx.user.id, "billing.change_requested", "subscription", sub.id, f"Requested {plan} ({cycle}) at {sub.provider}")
    ctx.db.commit()
    return sub_out(ctx.db, ctx.ws_id)


@router.post("/checkout", status_code=201)
def checkout(body: CheckoutIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("billing")
    s = get_settings()
    provider = active_provider_name()
    if provider == "sandbox" and s.app_env == "production":
        # launched with ALLOW_SANDBOX_BILLING=1: no real payments, so no checkout
        raise AppError(503, "BILLING_UNAVAILABLE", "Paid plans aren't available yet. Please contact support to upgrade.")
    sub = _sub(ctx.db, ctx.ws_id)
    effective = entitlements(ctx.db, ctx.ws_id)["plan"]
    if body.plan_code == effective and body.billing_cycle == sub.billing_cycle and _is_live(sub, effective):
        raise bad_request("SAME_PLAN", "You are already on this plan.")
    if _is_live(sub, effective) and _rank(body.plan_code, body.billing_cycle) < _rank(effective, sub.billing_cycle):
        raise bad_request("USE_CHANGE_PLAN", "Downgrades are scheduled from the billing page, not paid through checkout.")
    if _live_real(sub, effective):
        # Already subscribed at Stripe/Razorpay: change the existing subscription (the provider prorates).
        out = _provider_change(ctx, sub, body.plan_code, body.billing_cycle, upgrade=True)
        return ok({"checkout_id": None, "checkout_url": None, "changed": True, "provider": sub.provider, "subscription": out},
                  "Change requested. Your plan updates as soon as the payment provider confirms the charge.")

    currency = _currency(provider)
    price = _price(body.plan_code, body.billing_cycle, currency)
    credit = min(_credit(sub, effective, currency), price) if provider == "sandbox" else 0
    cs = CheckoutSession(
        workspace_id=ctx.ws_id,
        plan_code=body.plan_code,
        billing_cycle=body.billing_cycle,
        amount=price - credit,
        credit_amount=credit or None,
        currency=currency,
        provider=provider,
        created_by=ctx.user.id,
    )
    ctx.db.add(cs)
    ctx.db.flush()
    url = f"{s.public_web_url}/app/billing/checkout/{cs.id}"
    if provider in REAL_PROVIDERS:
        url, cs.provider_session_id = get_provider(provider).create_checkout(
            checkout_id=str(cs.id),
            workspace_id=str(ctx.ws_id),
            plan_code=body.plan_code,
            billing_cycle=body.billing_cycle,
            email=ctx.user.email,
            customer_id=sub.provider_customer_id if sub.provider == provider else None,
            success_url=f"{s.public_web_url}/app/billing/checkout/{cs.id}?returned=1",
            cancel_url=f"{s.public_web_url}/app/billing?checkout=canceled",
        )
    audit(ctx.db, ctx.ws_id, ctx.user.id, "billing.checkout_started", "checkout", cs.id, f"Checkout for {body.plan_code} via {provider}")
    ctx.db.commit()
    return ok({"checkout_id": str(cs.id), "provider": provider, "checkout_url": url, "amount": cs.amount, "currency": cs.currency})


@router.get("/checkout/{checkout_id}")
def get_checkout(checkout_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("billing")
    cs = ctx.get_or_404(CheckoutSession, checkout_id, "Checkout")
    sub = _sub(ctx.db, ctx.ws_id)
    effective = entitlements(ctx.db, ctx.ws_id)["plan"]
    same_plan = cs.status == "open" and cs.plan_code == effective and _is_live(sub, effective)
    return ok(
        {
            "id": str(cs.id),
            "plan_code": cs.plan_code,
            "plan_name": PLANS[cs.plan_code]["name"],
            "billing_cycle": cs.billing_cycle,
            "amount": cs.amount,
            "credit_amount": cs.credit_amount or 0,
            "currency": cs.currency,
            "status": cs.status,
            "provider": cs.provider or active_provider_name(),
            # "cycle_change": same plan, only switching monthly <-> annual
            "kind": "cycle_change" if same_plan else ("change" if cs.status == "open" and _is_live(sub, effective) else "new"),
            "created_at": iso(cs.created_at),
        }
    )


# ---------------------------------------------------------------- sandbox provider
def _emit_signed(db: Session, event_type: str, data: dict[str, Any]) -> dict[str, Any]:
    """Sandbox provider: build a provider-style event, sign it and run it through the webhook handler."""
    raw = json.dumps({"id": f"evt_{uuid.uuid4().hex}", "type": event_type, "created": int(time.time()), "data": data}).encode()
    sig = sign_payload(get_settings().payment_webhook_secret, int(time.time()), raw)
    return process_webhook(db, raw, sig)


def _sandbox_routes_enabled() -> bool:
    """Sandbox payment/simulation routes never exist in production, even with ALLOW_SANDBOX_BILLING=1."""
    s = get_settings()
    return s.payment_provider == "sandbox" and s.app_env != "production"


@router.post("/sandbox/checkout/{checkout_id}/complete")
def sandbox_complete(checkout_id: str, body: SandboxPayIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    if not _sandbox_routes_enabled():
        raise not_found("Endpoint")
    ctx.require("billing")
    cs = ctx.get_or_404(CheckoutSession, checkout_id, "Checkout")
    if cs.status != "open":
        raise conflict("CHECKOUT_CLOSED", "This checkout session is no longer open.")
    data = {
        "checkout_id": str(cs.id),
        "workspace_id": str(cs.workspace_id),
        "plan_code": cs.plan_code,
        "billing_cycle": cs.billing_cycle,
        "amount": cs.amount,
        "currency": cs.currency,
        "subscription_id": f"sub_sbx_{uuid.uuid4().hex[:12]}",
    }
    result = _emit_signed(ctx.db, "checkout.completed" if body.outcome == "success" else "checkout.payment_failed", data)
    return ok({**result, "subscription": sub_out(ctx.db, ctx.ws_id)})


@router.post("/sandbox/simulate")
def sandbox_simulate(body: SandboxEventIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    """Simulate renewal / failed payment / provider-side cancellation for testing the lifecycle."""
    if not _sandbox_routes_enabled():
        raise not_found("Endpoint")
    ctx.require("billing")
    sub = _sub(ctx.db, ctx.ws_id)
    if sub.plan_code == "free":
        raise bad_request("NO_PAID_SUBSCRIPTION", "There is no paid subscription to simulate events for.")
    plan = sub.pending_plan_code or sub.plan_code
    cycle = sub.pending_billing_cycle or sub.billing_cycle
    result = _emit_signed(
        ctx.db,
        body.event,
        {"workspace_id": str(ctx.ws_id), "subscription_id": sub.provider_subscription_id, "plan_code": sub.plan_code,
         "billing_cycle": sub.billing_cycle, "amount": _price(plan, cycle), "currency": "INR"},
    )
    return ok({**result, "subscription": sub_out(ctx.db, ctx.ws_id)})


# ---------------------------------------------------------------- manage
@router.post("/cancel")
def cancel(ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("billing")
    sub = _sub(ctx.db, ctx.ws_id)
    if sub.plan_code == "free":
        raise bad_request("NO_PAID_SUBSCRIPTION", "You are on the free plan.")
    if sub.provider in REAL_PROVIDERS and sub.provider_subscription_id and sub.status != "canceled":
        get_provider(sub.provider).cancel(sub.provider_subscription_id, at_period_end=True)
    sub.cancel_at_period_end = True
    sub.pending_plan_code = sub.pending_billing_cycle = None
    sub.updated_at = datetime.now(timezone.utc)
    audit(ctx.db, ctx.ws_id, ctx.user.id, "billing.canceled", "subscription", sub.id, "Subscription set to cancel at period end")
    ctx.db.commit()
    return ok(sub_out(ctx.db, ctx.ws_id), "Your subscription will end at the close of the current billing period.")


@router.post("/resume")
def resume(ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("billing")
    sub = _sub(ctx.db, ctx.ws_id)
    if sub.cancel_at_period_end and sub.provider in REAL_PROVIDERS and sub.provider_subscription_id:
        get_provider(sub.provider).resume(sub.provider_subscription_id)
    sub.cancel_at_period_end = False
    ctx.db.commit()
    return ok(sub_out(ctx.db, ctx.ws_id), "Subscription will renew.")


@router.post("/change-plan")
def change_plan(body: ChangePlanIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("billing")
    sub = _sub(ctx.db, ctx.ws_id)
    current = entitlements(ctx.db, ctx.ws_id)["plan"]
    live = _is_live(sub, current)
    if body.plan_code == current and (body.billing_cycle == sub.billing_cycle or not live):
        raise bad_request("SAME_PLAN", "You are already on this plan.")
    if body.plan_code == "free":
        return cancel(ctx)
    if not live or _rank(body.plan_code, body.billing_cycle) > _rank(current, sub.billing_cycle):
        # Upgrades and monthly->annual switches are paid first: checkout (or a prorated provider change)
        # and a verified webhook. Nothing changes here.
        return checkout(CheckoutIn(plan_code=body.plan_code, billing_cycle=body.billing_cycle), ctx)  # type: ignore[arg-type]
    over = overages_for(ctx.db, ctx.ws_id, body.plan_code)
    if over:
        raise _over_error(over)
    name = PLANS[body.plan_code]["name"]
    if _live_real(sub, current):
        out = _provider_change(ctx, sub, body.plan_code, body.billing_cycle, upgrade=False)
        return ok(out, f"Change to {name} ({body.billing_cycle}) requested. It applies when your payment provider confirms it.")
    # Sandbox: the customer already paid for this period, so the lower plan starts at renewal.
    sub.pending_plan_code, sub.pending_billing_cycle = body.plan_code, body.billing_cycle
    sub.cancel_at_period_end = False
    sub.updated_at = datetime.now(timezone.utc)
    audit(ctx.db, ctx.ws_id, ctx.user.id, "billing.downgrade_scheduled", "subscription", sub.id,
          f"Scheduled {body.plan_code} ({body.billing_cycle}) for the end of the period")
    ctx.db.commit()
    when = sub.current_period_end.strftime("%d %b %Y") if sub.current_period_end else "the end of the period"
    return ok(sub_out(ctx.db, ctx.ws_id), f"You'll switch to {name} ({body.billing_cycle}) on {when}. You keep your current plan until then.")


@router.post("/change-plan/cancel")
def cancel_scheduled_change(ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("billing")
    sub = _sub(ctx.db, ctx.ws_id)
    if sub.provider in REAL_PROVIDERS and sub.pending_plan_code:
        raise bad_request("PROVIDER_MANAGED", "This change is with your payment provider. Use Manage billing to undo it.")
    sub.pending_plan_code = sub.pending_billing_cycle = None
    ctx.db.commit()
    return ok(sub_out(ctx.db, ctx.ws_id), "Scheduled plan change removed.")


@router.post("/portal")
def portal(ctx: WorkspaceContext = Depends(get_workspace_context)):
    """Stripe customer portal: payment methods, invoices, cancellation. Returns a redirect URL."""
    ctx.require("billing")
    sub = _sub(ctx.db, ctx.ws_id)
    if sub.provider != "stripe" or not sub.provider_customer_id:
        raise bad_request("PORTAL_UNAVAILABLE", "Billing management is available after your first payment by card (Stripe).")
    url = get_provider("stripe").portal_url(sub.provider_customer_id, f"{get_settings().public_web_url}/app/billing")
    return ok({"url": url})


@router.get("/profile")
def get_profile(ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("billing")
    return ok(_profile(_sub(ctx.db, ctx.ws_id)))


@router.put("/profile")
def put_profile(body: BillingProfileIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    """Invoice recipient details, incl. GSTIN / VAT id. Snapshotted onto each new invoice."""
    ctx.require("billing")
    sub = _sub(ctx.db, ctx.ws_id)
    data = body.model_dump()
    data["tax_id"] = data["tax_id"].upper().replace(" ", "")
    sub.billing_profile = data
    audit(ctx.db, ctx.ws_id, ctx.user.id, "billing.profile_updated", "subscription", sub.id, "Billing details updated")
    ctx.db.commit()
    return ok(_profile(sub), "Billing details saved. They appear on future invoices.")


# ---------------------------------------------------------------- invoices
def _invoice_out(i: Invoice) -> dict[str, Any]:
    return {
        "id": str(i.id),
        "number": i.number,
        "plan_code": i.plan_code,
        "amount": i.amount,
        "currency": i.currency,
        "status": i.status,
        "period_start": iso(i.period_start),
        "period_end": iso(i.period_end),
        "created_at": iso(i.created_at),
        "receipt_url": i.receipt_url,
    }


@router.get("/invoices")
def invoices(ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("billing")
    rows = ctx.db.execute(select(Invoice).where(Invoice.workspace_id == ctx.ws_id).order_by(Invoice.created_at.desc())).scalars()
    return ok([_invoice_out(i) for i in rows])


@router.get("/invoices/{invoice_id}/pdf")
def invoice_pdf(invoice_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("billing")
    inv = ctx.get_or_404(Invoice, invoice_id, "Invoice")
    from app.services.invoice_pdf import render_invoice_pdf

    pdf = render_invoice_pdf(inv, ctx.workspace.name)
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{inv.number}.pdf"', "Cache-Control": "no-store"},
    )


# ---------------------------------------------------------------- sandbox webhook
def _invoice(db: Session, ws_id: uuid.UUID, plan: str, amount: int, status: str, start: datetime, end: datetime) -> None:
    record_invoice(db, ws_id, plan, amount, "INR", status, start, end)


def process_webhook(db: Session, raw: bytes, signature: str | None) -> dict[str, Any]:
    s = get_settings()
    if not signature or not verify_signature(s.payment_webhook_secret, signature, raw):
        raise AppError(400, "INVALID_SIGNATURE", "Webhook signature verification failed.")
    try:
        evt = json.loads(raw)
        evt_id, evt_type, data = evt["id"], evt["type"], evt["data"]
        ws_id = uuid.UUID(data["workspace_id"])
    except (ValueError, KeyError, TypeError):
        raise bad_request("INVALID_PAYLOAD", "Malformed webhook payload.")
    # Idempotency: the unique provider_event_id means a replayed event is a no-op.
    inserted = db.execute(
        insert(PaymentEvent)
        .values(id=uuid.uuid4(), provider_event_id=evt_id, event_type=evt_type, workspace_id=ws_id, payload=evt,
                created_at=datetime.now(timezone.utc))
        .on_conflict_do_nothing(index_elements=["provider_event_id"])
        .returning(PaymentEvent.id)
    ).scalar_one_or_none()
    if inserted is None:
        db.rollback()
        return {"event_id": evt_id, "duplicate": True}

    now = datetime.now(timezone.utc)
    sub = _sub(db, ws_id)
    plan = data.get("plan_code")
    cycle = data.get("billing_cycle", "monthly")
    period = timedelta(days=365 if cycle == "annual" else 30)
    if evt_type == "checkout.completed":
        if plan not in PLANS:
            raise bad_request("INVALID_PLAN", "Unknown plan in webhook.")
        sub.plan_code, sub.billing_cycle, sub.status = plan, cycle, "active"
        sub.current_period_end = now + period
        sub.cancel_at_period_end = False
        sub.grace_until = None
        sub.pending_plan_code = sub.pending_billing_cycle = None
        sub.provider = s.payment_provider
        sub.provider_subscription_id = data.get("subscription_id")
        cs = db.get(CheckoutSession, uuid.UUID(data["checkout_id"])) if data.get("checkout_id") else None
        if cs:
            cs.status = "completed"
        _invoice(db, ws_id, plan, int(data.get("amount", 0)), "paid", now, now + period)
        audit(db, ws_id, None, "billing.subscription_activated", "subscription", sub.id, f"Subscribed to {plan}")
    elif evt_type == "checkout.payment_failed":
        cs = db.get(CheckoutSession, uuid.UUID(data["checkout_id"])) if data.get("checkout_id") else None
        if cs:
            cs.status = "failed"
    elif evt_type == "invoice.paid":
        if sub.pending_plan_code in PLANS and sub.pending_plan_code != "free":
            # renewal: the scheduled downgrade / cycle change starts with the new period
            sub.plan_code = sub.pending_plan_code
            sub.billing_cycle = sub.pending_billing_cycle or sub.billing_cycle
            sub.pending_plan_code = sub.pending_billing_cycle = None
            period = timedelta(days=365 if sub.billing_cycle == "annual" else 30)
            audit(db, ws_id, None, "billing.plan_changed", "subscription", sub.id, f"Scheduled change to {sub.plan_code} applied")
        base = max(sub.current_period_end or now, now)
        sub.current_period_end = base + period
        sub.status, sub.grace_until = "active", None
        if sub.cancel_at_period_end:
            sub.cancel_at_period_end = False
        _invoice(db, ws_id, sub.plan_code, int(data.get("amount", 0)), "paid", base, base + period)
    elif evt_type == "invoice.payment_failed":
        sub.status = "past_due"
        sub.grace_until = now + timedelta(days=s.billing_grace_days)
        _invoice(db, ws_id, sub.plan_code, int(data.get("amount", 0)), "failed", now, now + period)
        audit(db, ws_id, None, "billing.payment_failed", "subscription", sub.id, "Payment failed; grace period started")
    elif evt_type == "subscription.canceled":
        sub.status = "canceled"
        sub.plan_code = "free"
        sub.cancel_at_period_end = False
        sub.pending_plan_code = sub.pending_billing_cycle = None
        audit(db, ws_id, None, "billing.subscription_canceled", "subscription", sub.id, "Subscription canceled by provider")
    sub.updated_at = now
    db.execute(select(PaymentEvent).where(PaymentEvent.provider_event_id == evt_id)).scalar_one().processed_at = now
    db.commit()
    return {"event_id": evt_id, "duplicate": False, "type": evt_type}


@router.post("/webhooks/provider")
async def provider_webhook(
    request: Request,
    x_provider_signature: str | None = Header(default=None, alias=SIG_HEADER),
    db: Session = Depends(get_db),
):
    raw = await request.body()
    if len(raw) > MAX_WEBHOOK_BYTES:
        raise bad_request("PAYLOAD_TOO_LARGE", "Payload too large.")
    return ok(process_webhook(db, raw, x_provider_signature))


# ---------------------------------------------------------------- real provider webhooks
def _bad_signature(provider: str, why: str) -> AppError:
    log.warning("%s webhook rejected: %s", provider, why)
    return AppError(400, "INVALID_SIGNATURE", "Webhook signature verification failed.")


@router.post("/webhooks/stripe")
async def stripe_webhook(request: Request, db: Session = Depends(get_db)):
    raw = await request.body()
    if len(raw) > MAX_WEBHOOK_BYTES:
        raise bad_request("PAYLOAD_TOO_LARGE", "Payload too large.")
    try:
        stp.verify_signature(get_settings().stripe_webhook_secret.strip(), request.headers.get(stp.SIGNATURE_HEADER), raw)
    except stp.SignatureError as exc:
        raise _bad_signature("stripe", str(exc))
    try:
        ev = stp.parse_event(raw)
    except (ValueError, KeyError, TypeError):
        raise bad_request("INVALID_PAYLOAD", "Malformed webhook payload.")
    return ok(apply_provider_event(db, ev))


@router.post("/webhooks/razorpay")
async def razorpay_webhook(request: Request, db: Session = Depends(get_db)):
    raw = await request.body()
    if len(raw) > MAX_WEBHOOK_BYTES:
        raise bad_request("PAYLOAD_TOO_LARGE", "Payload too large.")
    try:
        rzp.verify_signature(get_settings().razorpay_webhook_secret.strip(), request.headers.get(rzp.SIGNATURE_HEADER), raw)
    except rzp.SignatureError as exc:
        raise _bad_signature("razorpay", str(exc))
    try:
        ev = rzp.parse_event(raw, request.headers.get(rzp.EVENT_ID_HEADER))
    except (ValueError, KeyError, TypeError):
        raise bad_request("INVALID_PAYLOAD", "Malformed webhook payload.")
    return ok(apply_provider_event(db, ev))
