"""Razorpay adapter: Subscriptions API via REST (no SDK). Charges in INR.

Webhook signatures: `X-Razorpay-Signature` is the hex HMAC-SHA256 of the raw request body keyed with
the webhook secret set in the Razorpay dashboard. Razorpay sends no signed timestamp, so replays are
stopped by de-duplicating on `X-Razorpay-Event-Id` (falling back to a hash of the body).
"""
from __future__ import annotations

import hashlib
import hmac
import json
import logging
from typing import Any

import httpx

from app.core.config import get_settings
from app.core.exceptions import AppError
from app.services.payments import plan_for_price, price_id
from app.services.payments.events import ProviderEvent, ts

log = logging.getLogger("app.payments.razorpay")

API_BASE = "https://api.razorpay.com/v1"
SIGNATURE_HEADER = "X-Razorpay-Signature"
EVENT_ID_HEADER = "X-Razorpay-Event-Id"
TRANSPORT: httpx.BaseTransport | None = None
# Subscriptions need a finite number of billing cycles: ~10 years.
TOTAL_COUNT = {"monthly": 120, "annual": 10}


class SignatureError(Exception):
    pass


def sign(secret: str, raw: bytes) -> str:
    return hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()


def verify_signature(secret: str, header: str | None, raw: bytes) -> None:
    if not secret:
        raise SignatureError("webhook secret not configured")
    if not header:
        raise SignatureError("missing signature header")
    if not hmac.compare_digest(sign(secret, raw), header.strip()):
        raise SignatureError("signature mismatch")


# ---------------------------------------------------------------- event parsing
def _notes(entity: dict[str, Any]) -> dict[str, Any]:
    n = entity.get("notes")
    return n if isinstance(n, dict) else {}  # Razorpay sends [] for empty notes


_SUB_STATUS = {
    "active": "active",
    "pending": "past_due",
    "halted": "past_due",
    "cancelled": "canceled",
    "completed": "canceled",
    "expired": "canceled",
}


def parse_event(raw: bytes, event_id: str | None) -> ProviderEvent:
    evt = json.loads(raw)
    typ = str(evt["event"])
    payload = evt.get("payload") or {}
    sub = (payload.get("subscription") or {}).get("entity") or {}
    pay = (payload.get("payment") or {}).get("entity") or {}
    eid = (event_id or "").strip() or hashlib.sha256(raw).hexdigest()[:40]
    base = {"provider": "razorpay", "event_id": eid, "event_type": typ, "created": ts(evt.get("created_at")), "payload": evt}
    notes = {**_notes(pay), **_notes(sub)}
    mapped = plan_for_price("razorpay", sub.get("plan_id"))
    common = {
        "workspace_id": notes.get("workspace_id"),
        "plan_code": mapped[0] if mapped else notes.get("plan_code"),
        "billing_cycle": mapped[1] if mapped else notes.get("billing_cycle"),
        "subscription_id": sub.get("id") or pay.get("subscription_id"),
        "customer_id": sub.get("customer_id") or pay.get("customer_id"),
        "checkout_id": notes.get("checkout_id"),
        "period_start": ts(sub.get("current_start")),
        "period_end": ts(sub.get("current_end")),
    }

    if typ == "subscription.activated":
        return ProviderEvent(action="activate", **common, **base)
    if typ == "subscription.charged":
        return ProviderEvent(
            action="paid",
            amount=pay.get("amount"),
            currency=pay.get("currency") or "INR",
            invoice_key=f"razorpay:{pay.get('id') or eid}:paid",
            **common,
            **base,
        )
    if typ in ("subscription.halted", "subscription.pending"):
        return ProviderEvent(action="sync", status="past_due", **common, **base)
    if typ in ("subscription.cancelled", "subscription.completed"):
        return ProviderEvent(action="canceled", status="canceled", **common, **base)
    if typ == "subscription.updated":
        status = _SUB_STATUS.get(str(sub.get("status")))
        if status is None:
            return ProviderEvent(action="ignore", **base)
        return ProviderEvent(action="canceled" if status == "canceled" else "sync", status=status, **common, **base)
    if typ == "payment.failed":
        if not (common["subscription_id"] or common["workspace_id"] or common["customer_id"]):
            return ProviderEvent(action="ignore", **base)
        return ProviderEvent(
            action="payment_failed",
            amount=pay.get("amount"),
            currency=pay.get("currency") or "INR",
            invoice_key=f"razorpay:{pay.get('id') or eid}:failed",
            **common,
            **base,
        )
    return ProviderEvent(action="ignore", **base)


# ---------------------------------------------------------------- REST calls
def _call(method: str, path: str, body: dict[str, Any] | None = None) -> dict[str, Any]:
    s = get_settings()
    if not (s.razorpay_key_id.strip() and s.razorpay_key_secret.strip()):
        raise AppError(503, "PROVIDER_NOT_CONFIGURED", "Payments are not configured yet. Please contact support.")
    try:
        with httpx.Client(base_url=API_BASE, auth=(s.razorpay_key_id.strip(), s.razorpay_key_secret.strip()), timeout=20,
                          transport=TRANSPORT) as c:
            r = c.request(method, path, json=body)
    except httpx.HTTPError as exc:
        log.warning("razorpay %s %s failed: %s", method, path, exc)
        raise AppError(502, "PAYMENT_PROVIDER_ERROR", "We couldn't reach the payment provider. Please try again.")
    try:
        data = r.json()
    except ValueError:
        data = {}
    if r.status_code >= 400:
        msg = ((data.get("error") or {}).get("description")) or f"HTTP {r.status_code}"
        log.warning("razorpay %s %s -> %s: %s", method, path, r.status_code, msg)
        raise AppError(502, "PAYMENT_PROVIDER_ERROR", f"The payment provider rejected the request: {msg}")
    return data


class RazorpayProvider:
    name = "razorpay"

    def create_checkout(self, *, checkout_id: str, workspace_id: str, plan_code: str, billing_cycle: str, email: str,
                        customer_id: str | None, success_url: str, cancel_url: str) -> tuple[str, str]:
        out = _call(
            "POST",
            "/subscriptions",
            {
                "plan_id": price_id("razorpay", plan_code, billing_cycle),
                "total_count": TOTAL_COUNT.get(billing_cycle, 120),
                "quantity": 1,
                "customer_notify": 1,
                "notes": {"workspace_id": workspace_id, "plan_code": plan_code, "billing_cycle": billing_cycle,
                          "checkout_id": checkout_id, "email": email[:200]},
            },
        )
        if not out.get("short_url"):
            raise AppError(502, "PAYMENT_PROVIDER_ERROR", "The payment provider did not return a payment page.")
        return out["short_url"], str(out.get("id") or "")

    def cancel(self, subscription_id: str, at_period_end: bool) -> None:
        _call("POST", f"/subscriptions/{subscription_id}/cancel", {"cancel_at_cycle_end": 1 if at_period_end else 0})

    def resume(self, subscription_id: str) -> None:
        raise AppError(
            400,
            "RESUME_NOT_SUPPORTED",
            "A cancelled Razorpay subscription can't be resumed. Subscribe again after the current period ends.",
        )

    def change_plan(self, subscription_id: str, plan_code: str, billing_cycle: str, upgrade: bool) -> None:
        _call(
            "PATCH",
            f"/subscriptions/{subscription_id}",
            {
                "plan_id": price_id("razorpay", plan_code, billing_cycle),
                "schedule_change_at": "now" if upgrade else "cycle_end",
                "customer_notify": 1,
            },
        )

    def portal_url(self, customer_id: str, return_url: str) -> str:
        raise AppError(400, "PORTAL_UNAVAILABLE", "Razorpay has no self-serve billing portal. Manage your plan on this page.")
