"""Plans, subscriptions, checkout and verified payment webhooks.

Paid features are unlocked ONLY by a signature-verified provider webhook, never by a browser
redirect. Local development uses a sandbox provider that emits real signed webhooks through
the same verification path a production provider (Razorpay/Stripe adapter) would use.
"""
from __future__ import annotations

import json
import time
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from fastapi import APIRouter, Depends, Header, Request
from pydantic import Field
from sqlalchemy import func, select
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

router = APIRouter(prefix="/billing", tags=["billing"])
SIG_HEADER = "X-Provider-Signature"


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


def _sub(db: Session, ws_id: uuid.UUID) -> Subscription:
    sub = db.execute(select(Subscription).where(Subscription.workspace_id == ws_id)).scalar_one_or_none()
    if sub is None:
        sub = Subscription(workspace_id=ws_id, plan_code="free", status="active")
        db.add(sub)
        db.flush()
    return sub


def _price(plan: str, cycle: str) -> int:
    p = PLANS[plan]
    return int((p["price_annual"] if cycle == "annual" else p["price_monthly"]) * 100)


def sub_out(db: Session, ws_id: uuid.UUID) -> dict[str, Any]:
    sub = _sub(db, ws_id)
    ent = entitlements(db, ws_id)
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
        "limits": ent["limits"],
        "features": ent["features"],
        "usage": usage(db, ws_id),
    }


@router.get("/plans")
def plans():
    return ok(public_plans())


@router.get("/subscription")
def subscription(ctx: WorkspaceContext = Depends(get_workspace_context)):
    out = sub_out(ctx.db, ctx.ws_id)
    ctx.db.commit()
    return ok(out)


@router.post("/checkout", status_code=201)
def checkout(body: CheckoutIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("billing")
    s = get_settings()
    cs = CheckoutSession(
        workspace_id=ctx.ws_id,
        plan_code=body.plan_code,
        billing_cycle=body.billing_cycle,
        amount=_price(body.plan_code, body.billing_cycle),
        created_by=ctx.user.id,
    )
    ctx.db.add(cs)
    audit(ctx.db, ctx.ws_id, ctx.user.id, "billing.checkout_started", "checkout", cs.id, f"Checkout for {body.plan_code}")
    ctx.db.commit()
    return ok(
        {
            "checkout_id": str(cs.id),
            "provider": s.payment_provider,
            "checkout_url": f"{s.public_web_url}/app/billing/checkout/{cs.id}",
            "amount": cs.amount,
            "currency": cs.currency,
        }
    )


@router.get("/checkout/{checkout_id}")
def get_checkout(checkout_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("billing")
    cs = ctx.get_or_404(CheckoutSession, checkout_id, "Checkout")
    return ok(
        {
            "id": str(cs.id),
            "plan_code": cs.plan_code,
            "plan_name": PLANS[cs.plan_code]["name"],
            "billing_cycle": cs.billing_cycle,
            "amount": cs.amount,
            "currency": cs.currency,
            "status": cs.status,
            "provider": get_settings().payment_provider,
            "created_at": iso(cs.created_at),
        }
    )


def _emit_signed(db: Session, event_type: str, data: dict[str, Any]) -> dict[str, Any]:
    """Sandbox provider: build a provider-style event, sign it and run it through the webhook handler."""
    raw = json.dumps({"id": f"evt_{uuid.uuid4().hex}", "type": event_type, "created": int(time.time()), "data": data}).encode()
    sig = sign_payload(get_settings().payment_webhook_secret, int(time.time()), raw)
    return process_webhook(db, raw, sig)


@router.post("/sandbox/checkout/{checkout_id}/complete")
def sandbox_complete(checkout_id: str, body: SandboxPayIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    if get_settings().payment_provider != "sandbox":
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
    if get_settings().payment_provider != "sandbox":
        raise not_found("Endpoint")
    ctx.require("billing")
    sub = _sub(ctx.db, ctx.ws_id)
    if sub.plan_code == "free":
        raise bad_request("NO_PAID_SUBSCRIPTION", "There is no paid subscription to simulate events for.")
    result = _emit_signed(
        ctx.db,
        body.event,
        {"workspace_id": str(ctx.ws_id), "subscription_id": sub.provider_subscription_id, "plan_code": sub.plan_code,
         "billing_cycle": sub.billing_cycle, "amount": _price(sub.plan_code, sub.billing_cycle), "currency": "INR"},
    )
    return ok({**result, "subscription": sub_out(ctx.db, ctx.ws_id)})


@router.post("/cancel")
def cancel(ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("billing")
    sub = _sub(ctx.db, ctx.ws_id)
    if sub.plan_code == "free":
        raise bad_request("NO_PAID_SUBSCRIPTION", "You are on the free plan.")
    sub.cancel_at_period_end = True
    sub.updated_at = datetime.now(timezone.utc)
    audit(ctx.db, ctx.ws_id, ctx.user.id, "billing.canceled", "subscription", sub.id, "Subscription set to cancel at period end")
    ctx.db.commit()
    return ok(sub_out(ctx.db, ctx.ws_id), "Your subscription will end at the close of the current billing period.")


@router.post("/resume")
def resume(ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("billing")
    sub = _sub(ctx.db, ctx.ws_id)
    sub.cancel_at_period_end = False
    ctx.db.commit()
    return ok(sub_out(ctx.db, ctx.ws_id), "Subscription will renew.")


@router.post("/change-plan")
def change_plan(body: ChangePlanIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("billing")
    sub = _sub(ctx.db, ctx.ws_id)
    current = entitlements(ctx.db, ctx.ws_id)["plan"]
    if body.plan_code == current and body.billing_cycle == sub.billing_cycle:
        raise bad_request("SAME_PLAN", "You are already on this plan.")
    is_upgrade = PLAN_ORDER.index(body.plan_code) > PLAN_ORDER.index(current)
    if is_upgrade or (current == "free" and body.plan_code != "free"):
        # Upgrades always go through checkout + verified webhook.
        return checkout(CheckoutIn(plan_code=body.plan_code, billing_cycle=body.billing_cycle), ctx)  # type: ignore[arg-type]
    over = overages_for(ctx.db, ctx.ws_id, body.plan_code)
    if over:
        raise AppError(
            409,
            "USAGE_EXCEEDS_PLAN",
            "Reduce your usage before downgrading: " + ", ".join(f"{o['resource'].replace('_', ' ')} {o['current']}/{o['limit']}" for o in over),
            over,
        )
    if body.plan_code == "free":
        return cancel(ctx)
    sub.plan_code = body.plan_code
    sub.billing_cycle = body.billing_cycle
    sub.updated_at = datetime.now(timezone.utc)
    audit(ctx.db, ctx.ws_id, ctx.user.id, "billing.downgraded", "subscription", sub.id, f"Downgraded to {body.plan_code}")
    ctx.db.commit()
    return ok(sub_out(ctx.db, ctx.ws_id), f"Plan changed to {PLANS[body.plan_code]['name']}.")


@router.get("/invoices")
def invoices(ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("billing")
    rows = ctx.db.execute(select(Invoice).where(Invoice.workspace_id == ctx.ws_id).order_by(Invoice.created_at.desc())).scalars()
    return ok(
        [
            {
                "id": str(i.id),
                "number": i.number,
                "plan_code": i.plan_code,
                "amount": i.amount,
                "currency": i.currency,
                "status": i.status,
                "period_start": iso(i.period_start),
                "period_end": iso(i.period_end),
                "created_at": iso(i.created_at),
            }
            for i in rows
        ]
    )


# ---------------------------------------------------------------- webhook
def _invoice(db: Session, ws_id: uuid.UUID, plan: str, amount: int, status: str, start: datetime, end: datetime) -> None:
    n = db.execute(select(func.count()).select_from(Invoice)).scalar_one() + 1
    db.add(
        Invoice(
            workspace_id=ws_id,
            number=f"INV-{start:%Y%m}-{n:05d}-{uuid.uuid4().hex[:4].upper()}",
            plan_code=plan,
            amount=amount,
            status=status,
            period_start=start,
            period_end=end,
        )
    )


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
    if len(raw) > 256_000:
        raise bad_request("PAYLOAD_TOO_LARGE", "Payload too large.")
    return ok(process_webhook(db, raw, x_provider_signature))


_ = Field
