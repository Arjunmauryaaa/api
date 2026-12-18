"""Normalised provider events and the one function that applies them to a subscription.

Rules:
- every event is recorded once in payment_events (key "<provider>:<event id>"); a replay is a no-op;
- events older than the newest applied event for that subscription don't change its state
  (providers deliver out of order), though a paid/failed invoice is still recorded;
- events about a subscription other than the workspace's live one are recorded and ignored.
"""
from __future__ import annotations

import logging
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.plans import PLANS
from app.models import CheckoutSession, Invoice, PaymentEvent, Subscription, Workspace
from app.modules.common import audit

log = logging.getLogger("app.payments")

# activate | sync | paid | payment_failed | canceled | checkout_failed | ignore
ACTIONS = ("activate", "sync", "paid", "payment_failed", "canceled", "checkout_failed", "ignore")


@dataclass
class ProviderEvent:
    provider: str
    event_id: str
    event_type: str
    action: str
    created: datetime | None = None
    workspace_id: str | None = None
    plan_code: str | None = None
    billing_cycle: str | None = None
    subscription_id: str | None = None
    customer_id: str | None = None
    checkout_id: str | None = None
    status: str | None = None  # for sync: active | past_due | canceled
    period_start: datetime | None = None
    period_end: datetime | None = None
    cancel_at_period_end: bool | None = None
    amount: int | None = None  # minor units
    currency: str | None = None
    invoice_key: str | None = None
    receipt_url: str | None = None
    payload: dict[str, Any] = field(default_factory=dict)


def ts(v: Any) -> datetime | None:
    try:
        return datetime.fromtimestamp(int(v), tz=timezone.utc) if v else None
    except (TypeError, ValueError, OSError):
        return None


def _uuid(v: Any) -> uuid.UUID | None:
    try:
        return uuid.UUID(str(v)) if v else None
    except ValueError:
        return None


def _resolve_workspace(db: Session, ev: ProviderEvent) -> uuid.UUID | None:
    ws_id = _uuid(ev.workspace_id)
    if ws_id and db.get(Workspace, ws_id) is not None:
        return ws_id
    if ev.subscription_id:
        found = db.execute(
            select(Subscription.workspace_id).where(Subscription.provider_subscription_id == ev.subscription_id)
        ).scalar_one_or_none()
        if found:
            return found
    if ev.customer_id:
        found = db.execute(
            select(Subscription.workspace_id).where(Subscription.provider_customer_id == ev.customer_id).limit(1)
        ).scalar_one_or_none()
        if found:
            return found
    cid = _uuid(ev.checkout_id)
    if cid:
        cs = db.get(CheckoutSession, cid)
        if cs:
            return cs.workspace_id
    return None


def _get_sub(db: Session, ws_id: uuid.UUID) -> Subscription:
    sub = db.execute(select(Subscription).where(Subscription.workspace_id == ws_id)).scalar_one_or_none()
    if sub is None:
        sub = Subscription(workspace_id=ws_id, plan_code="free", status="active")
        db.add(sub)
        db.flush()
    return sub


def _period(cycle: str | None) -> timedelta:
    return timedelta(days=365 if cycle == "annual" else 30)


def record_invoice(db: Session, ws_id: uuid.UUID, plan: str, amount: int, currency: str, status: str, start: datetime,
                   end: datetime, key: str | None = None, receipt_url: str | None = None) -> None:
    """Add an invoice row (once per provider invoice key) with a snapshot of the billing profile."""
    if key and db.execute(select(Invoice.id).where(Invoice.provider_invoice_key == key)).first():
        return
    profile = db.execute(select(Subscription.billing_profile).where(Subscription.workspace_id == ws_id)).scalar_one_or_none()
    n = db.execute(select(func.count()).select_from(Invoice)).scalar_one() + 1
    db.add(
        Invoice(
            workspace_id=ws_id,
            number=f"INV-{start:%Y%m}-{n:05d}-{uuid.uuid4().hex[:4].upper()}",
            plan_code=plan,
            amount=int(amount or 0),
            currency=(currency or "INR").upper()[:8],
            status=status,
            period_start=start,
            period_end=end,
            provider_invoice_key=key,
            billing_details=profile or None,
            receipt_url=(receipt_url or None),
        )
    )


def _record_invoice(db: Session, ws_id: uuid.UUID, ev: ProviderEvent, plan: str, status: str, start: datetime, end: datetime) -> None:
    record_invoice(db, ws_id, plan, int(ev.amount or 0), ev.currency or "INR", status, start, end, ev.invoice_key, ev.receipt_url)


def _close_checkout(db: Session, ws_id: uuid.UUID, checkout_id: str | None, status: str) -> None:
    cid = _uuid(checkout_id)
    if not cid:
        return
    cs = db.get(CheckoutSession, cid)
    if cs and cs.workspace_id == ws_id and cs.status == "open":
        cs.status = status


def _cancel_local(db: Session, sub: Subscription, ws_id: uuid.UUID, why: str) -> None:
    sub.status = "canceled"
    sub.plan_code = "free"
    sub.cancel_at_period_end = False
    sub.grace_until = None
    sub.pending_plan_code = sub.pending_billing_cycle = None
    audit(db, ws_id, None, "billing.subscription_canceled", "subscription", sub.id, why)


def _start_past_due(sub: Subscription, now: datetime) -> None:
    if sub.status != "past_due" or sub.grace_until is None:
        sub.grace_until = now + timedelta(days=get_settings().billing_grace_days)
    sub.status = "past_due"


def apply_provider_event(db: Session, ev: ProviderEvent) -> dict[str, Any]:
    """Record (idempotently) and apply a verified provider event. Commits."""
    key = f"{ev.provider}:{ev.event_id}"[:120]
    ws_id = _resolve_workspace(db, ev)
    now = datetime.now(timezone.utc)
    inserted = db.execute(
        insert(PaymentEvent)
        .values(id=uuid.uuid4(), provider_event_id=key, event_type=ev.event_type[:60], workspace_id=ws_id,
                payload=ev.payload or {}, created_at=now)
        .on_conflict_do_nothing(index_elements=["provider_event_id"])
        .returning(PaymentEvent.id)
    ).scalar_one_or_none()
    if inserted is None:
        db.rollback()
        return {"event_id": ev.event_id, "duplicate": True, "type": ev.event_type}

    result: dict[str, Any] = {"event_id": ev.event_id, "duplicate": False, "type": ev.event_type, "applied": False}

    def finish(note: str | None = None) -> dict[str, Any]:
        row = db.get(PaymentEvent, inserted)
        if row:
            row.processed_at = now
        if note:
            result["note"] = note
        db.commit()
        return result

    if ev.action == "ignore":
        return finish("event type not used")
    if ws_id is None:
        log.warning("payment event %s (%s) matched no workspace", key, ev.event_type)
        return finish("no matching workspace")

    sub = _get_sub(db, ws_id)
    live = sub.plan_code != "free" and sub.status != "canceled"
    same_sub = not ev.subscription_id or not sub.provider_subscription_id or ev.subscription_id == sub.provider_subscription_id
    plan_ok = ev.plan_code in PLANS and ev.plan_code != "free"
    stale = bool(ev.created and sub.last_event_at and ev.created < sub.last_event_at)

    if not same_sub:
        if live and ev.action != "activate":
            return finish("event for a replaced subscription")
        if not live and not (ev.action == "activate" or (ev.action in ("paid", "sync") and plan_ok and ev.status in (None, "active"))):
            return finish("event for an inactive subscription")

    if stale:
        if ev.action in ("paid", "payment_failed"):
            start = ev.period_start or now
            _record_invoice(db, ws_id, ev, sub.plan_code if sub.plan_code != "free" else (ev.plan_code or "free"),
                            "paid" if ev.action == "paid" else "failed", start, ev.period_end or start + _period(sub.billing_cycle))
        return finish("older than the last applied event")

    def adopt_ids() -> None:
        sub.provider = ev.provider
        if ev.subscription_id:
            sub.provider_subscription_id = ev.subscription_id
        if ev.customer_id:
            sub.provider_customer_id = ev.customer_id

    action = ev.action
    if action == "activate":
        if not plan_ok:
            return finish("unknown plan")
        cycle = ev.billing_cycle if ev.billing_cycle in ("monthly", "annual") else "monthly"
        sub.plan_code, sub.billing_cycle, sub.status = ev.plan_code, cycle, "active"  # type: ignore[assignment]
        sub.current_period_end = ev.period_end or now + _period(cycle)
        sub.cancel_at_period_end = False
        sub.grace_until = None
        sub.pending_plan_code = sub.pending_billing_cycle = None
        adopt_ids()
        _close_checkout(db, ws_id, ev.checkout_id, "completed")
        audit(db, ws_id, None, "billing.subscription_activated", "subscription", sub.id, f"Subscribed to {ev.plan_code} via {ev.provider}")
    elif action == "sync":
        if ev.status == "active":
            if plan_ok:
                if live and ev.plan_code != sub.plan_code:
                    audit(db, ws_id, None, "billing.plan_changed", "subscription", sub.id, f"Plan changed to {ev.plan_code} via {ev.provider}")
                sub.plan_code = ev.plan_code  # type: ignore[assignment]
                if ev.billing_cycle in ("monthly", "annual"):
                    sub.billing_cycle = ev.billing_cycle
                if sub.pending_plan_code == sub.plan_code and sub.pending_billing_cycle in (None, sub.billing_cycle):
                    sub.pending_plan_code = sub.pending_billing_cycle = None
            elif not live:
                return finish("unknown plan")
            sub.status, sub.grace_until = "active", None
            if ev.period_end:
                sub.current_period_end = ev.period_end
            if ev.cancel_at_period_end is not None:
                sub.cancel_at_period_end = ev.cancel_at_period_end
            adopt_ids()
        elif ev.status == "past_due":
            if not live:
                return finish("no live subscription")
            _start_past_due(sub, now)
            audit(db, ws_id, None, "billing.payment_failed", "subscription", sub.id, "Payment overdue; grace period started")
        elif ev.status == "canceled":
            if not live:
                return finish("already canceled")
            _cancel_local(db, sub, ws_id, f"Subscription ended at {ev.provider}")
        else:
            return finish("status not used")
    elif action == "paid":
        if not live:
            if not plan_ok:
                return finish("unknown plan")
            sub.plan_code = ev.plan_code  # type: ignore[assignment]
            sub.billing_cycle = ev.billing_cycle if ev.billing_cycle in ("monthly", "annual") else "monthly"
            sub.cancel_at_period_end = False
            audit(db, ws_id, None, "billing.subscription_activated", "subscription", sub.id, f"Subscribed to {ev.plan_code} via {ev.provider}")
        elif same_sub and sub.pending_plan_code in PLANS and sub.pending_plan_code != "free":
            # renewal: a downgrade / cycle change scheduled for the period end takes effect now
            audit(db, ws_id, None, "billing.plan_changed", "subscription", sub.id, f"Scheduled change to {sub.pending_plan_code} applied")
            sub.plan_code = sub.pending_plan_code
            sub.billing_cycle = sub.pending_billing_cycle or sub.billing_cycle
            sub.pending_plan_code = sub.pending_billing_cycle = None
        adopt_ids()
        base = max(sub.current_period_end or now, now)
        start = ev.period_start or base
        end = ev.period_end or base + _period(sub.billing_cycle)
        sub.current_period_end = max(end, sub.current_period_end or end)
        sub.status, sub.grace_until = "active", None
        _close_checkout(db, ws_id, ev.checkout_id, "completed")
        _record_invoice(db, ws_id, ev, sub.plan_code, "paid", start, end)
    elif action == "payment_failed":
        start = ev.period_start or now
        if live:
            _start_past_due(sub, now)
            audit(db, ws_id, None, "billing.payment_failed", "subscription", sub.id, "Payment failed; grace period started")
            _record_invoice(db, ws_id, ev, sub.plan_code, "failed", start, ev.period_end or start + _period(sub.billing_cycle))
        else:
            _close_checkout(db, ws_id, ev.checkout_id, "failed")
    elif action == "canceled":
        if not live:
            return finish("already canceled")
        _cancel_local(db, sub, ws_id, f"Subscription canceled at {ev.provider}")
    elif action == "checkout_failed":
        _close_checkout(db, ws_id, ev.checkout_id, "failed")

    if ev.created:
        sub.last_event_at = max(ev.created, sub.last_event_at) if sub.last_event_at else ev.created
    sub.updated_at = now
    result["applied"] = True
    return finish()


def cancel_subscription_now(db: Session, ws_id: uuid.UUID, reason: str) -> None:
    """Cancel a workspace's subscription immediately (account / workspace deletion). Does not commit.

    The provider call is best-effort: a failure is logged and audited, and the local subscription is
    canceled regardless so the workspace never stays on a paid plan after deletion.
    """
    from app.services.payments import REAL_PROVIDERS, get_provider

    sub = db.execute(select(Subscription).where(Subscription.workspace_id == ws_id)).scalar_one_or_none()
    if sub is None or sub.plan_code == "free":
        return
    if sub.provider in REAL_PROVIDERS and sub.provider_subscription_id and sub.status != "canceled":
        try:
            get_provider(sub.provider).cancel(sub.provider_subscription_id, at_period_end=False)
        except Exception as exc:  # noqa: BLE001 - never block deletion on the provider
            log.error("could not cancel %s subscription %s: %s", sub.provider, sub.provider_subscription_id, exc)
            audit(db, ws_id, None, "billing.cancel_failed", "subscription", sub.id,
                  f"Provider cancellation failed; cancel {sub.provider_subscription_id} manually")
    _cancel_local(db, sub, ws_id, reason)
    sub.updated_at = datetime.now(timezone.utc)
