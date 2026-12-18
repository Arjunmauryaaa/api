"""Stripe adapter: Checkout (subscription mode) + Billing, via the REST API (no SDK).

Webhook signatures: `Stripe-Signature: t=<unix>,v1=<hex hmac>[,v1=...]`, where the HMAC-SHA256 is
computed with the endpoint's signing secret over "<t>.<raw body>". We reject timestamps outside a
5-minute tolerance and accept any listed v1 signature (Stripe lists several while rotating secrets).
"""
from __future__ import annotations

import hashlib
import hmac
import json
import logging
import time
from typing import Any

import httpx

from app.core.config import get_settings
from app.core.exceptions import AppError
from app.services.payments import plan_for_price, price_id
from app.services.payments.events import ProviderEvent, ts

log = logging.getLogger("app.payments.stripe")

API_BASE = "https://api.stripe.com/v1"
SIGNATURE_HEADER = "Stripe-Signature"
TOLERANCE_SECONDS = 300
# Tests swap this for an httpx.MockTransport; None = real network.
TRANSPORT: httpx.BaseTransport | None = None


class SignatureError(Exception):
    pass


# ---------------------------------------------------------------- signatures
def sign(secret: str, raw: bytes, timestamp: int | None = None) -> str:
    """Build a Stripe-Signature header value (used by tests and local tooling)."""
    t = int(time.time()) if timestamp is None else timestamp
    mac = hmac.new(secret.encode(), f"{t}.".encode() + raw, hashlib.sha256).hexdigest()
    return f"t={t},v1={mac}"


def verify_signature(secret: str, header: str | None, raw: bytes, tolerance: int = TOLERANCE_SECONDS, now: float | None = None) -> None:
    if not secret:
        raise SignatureError("webhook secret not configured")
    if not header:
        raise SignatureError("missing signature header")
    t: int | None = None
    sigs: list[str] = []
    for part in header.split(","):
        k, _, v = part.strip().partition("=")
        if k == "t":
            try:
                t = int(v)
            except ValueError:
                raise SignatureError("bad timestamp")
        elif k == "v1" and v:
            sigs.append(v)
    if t is None or not sigs:
        raise SignatureError("malformed signature header")
    expected = hmac.new(secret.encode(), f"{t}.".encode() + raw, hashlib.sha256).hexdigest()
    if not any(hmac.compare_digest(expected, s) for s in sigs):
        raise SignatureError("signature mismatch")
    if abs((time.time() if now is None else now) - t) > tolerance:
        raise SignatureError("timestamp outside tolerance")


# ---------------------------------------------------------------- event parsing
_STATUS = {
    "active": "active",
    "trialing": "active",
    "past_due": "past_due",
    "unpaid": "past_due",
    "canceled": "canceled",
    "incomplete_expired": "canceled",
    # "incomplete" / "paused": no entitlement change
}


def _sub_price(obj: dict[str, Any]) -> str | None:
    items = ((obj.get("items") or {}).get("data") or [])
    if items:
        return ((items[0].get("price") or {}).get("id")) or None
    return None


def _sub_period_end(obj: dict[str, Any]) -> Any:
    if obj.get("current_period_end"):
        return obj["current_period_end"]
    items = ((obj.get("items") or {}).get("data") or [])
    return items[0].get("current_period_end") if items else None


def _invoice_parts(obj: dict[str, Any]) -> tuple[str | None, dict[str, Any], dict[str, Any]]:
    """(subscription id, subscription metadata, first line) across old and new invoice shapes."""
    parent = (obj.get("parent") or {}).get("subscription_details") or {}
    details = obj.get("subscription_details") or {}
    sub_id = obj.get("subscription") or parent.get("subscription")
    if isinstance(sub_id, dict):
        sub_id = sub_id.get("id")
    meta = details.get("metadata") or parent.get("metadata") or {}
    lines = ((obj.get("lines") or {}).get("data") or [])
    return sub_id, meta, (lines[0] if lines else {})


def _line_price(line: dict[str, Any]) -> str | None:
    price = line.get("price")
    if isinstance(price, dict) and price.get("id"):
        return price["id"]
    details = ((line.get("pricing") or {}).get("price_details") or {})
    return details.get("price")


def parse_event(raw: bytes) -> ProviderEvent:
    evt = json.loads(raw)
    typ = str(evt["type"])
    obj = evt["data"]["object"]
    base = {"provider": "stripe", "event_id": str(evt["id"]), "event_type": typ, "created": ts(evt.get("created")), "payload": evt}
    meta = obj.get("metadata") or {}

    if typ == "checkout.session.completed":
        if obj.get("mode") != "subscription" or obj.get("payment_status") not in ("paid", "no_payment_required"):
            # async payment methods: entitlements follow from invoice.paid instead
            return ProviderEvent(action="ignore", **base)
        return ProviderEvent(
            action="activate",
            workspace_id=meta.get("workspace_id"),
            plan_code=meta.get("plan_code"),
            billing_cycle=meta.get("billing_cycle"),
            subscription_id=obj.get("subscription"),
            customer_id=obj.get("customer"),
            checkout_id=obj.get("client_reference_id") or meta.get("checkout_id"),
            amount=obj.get("amount_total"),
            currency=obj.get("currency"),
            **base,
        )
    if typ in ("customer.subscription.updated", "customer.subscription.created", "customer.subscription.deleted"):
        mapped = plan_for_price("stripe", _sub_price(obj))
        status = "canceled" if typ.endswith(".deleted") else _STATUS.get(str(obj.get("status")))
        if status is None:
            return ProviderEvent(action="ignore", **base)
        return ProviderEvent(
            action="canceled" if status == "canceled" else "sync",
            status=status,
            workspace_id=meta.get("workspace_id"),
            plan_code=mapped[0] if mapped else meta.get("plan_code"),
            billing_cycle=mapped[1] if mapped else meta.get("billing_cycle"),
            subscription_id=obj.get("id"),
            customer_id=obj.get("customer"),
            period_end=ts(_sub_period_end(obj)),
            cancel_at_period_end=bool(obj.get("cancel_at_period_end") or obj.get("cancel_at")),
            **base,
        )
    if typ in ("invoice.paid", "invoice.payment_failed"):
        sub_id, sub_meta, line = _invoice_parts(obj)
        if not sub_id:
            return ProviderEvent(action="ignore", **base)  # one-off invoice, not a subscription
        mapped = plan_for_price("stripe", _line_price(line))
        period = line.get("period") or {}
        paid = typ == "invoice.paid"
        return ProviderEvent(
            action="paid" if paid else "payment_failed",
            workspace_id=sub_meta.get("workspace_id"),
            plan_code=mapped[0] if mapped else sub_meta.get("plan_code"),
            billing_cycle=mapped[1] if mapped else sub_meta.get("billing_cycle"),
            subscription_id=sub_id,
            customer_id=obj.get("customer"),
            checkout_id=sub_meta.get("checkout_id"),
            period_start=ts(period.get("start")),
            period_end=ts(period.get("end")),
            amount=obj.get("amount_paid") if paid else obj.get("amount_due"),
            currency=obj.get("currency"),
            invoice_key=f"stripe:{obj.get('id')}:{'paid' if paid else 'failed'}",
            receipt_url=obj.get("hosted_invoice_url") if paid else None,
            **base,
        )
    return ProviderEvent(action="ignore", **base)


# ---------------------------------------------------------------- REST calls
def _call(method: str, path: str, data: dict[str, Any] | None = None, idempotency_key: str | None = None) -> dict[str, Any]:
    key = get_settings().stripe_secret_key.strip()
    if not key:
        raise AppError(503, "PROVIDER_NOT_CONFIGURED", "Payments are not configured yet. Please contact support.")
    headers = {"Stripe-Version": "2024-06-20"}
    if idempotency_key:
        headers["Idempotency-Key"] = idempotency_key
    try:
        with httpx.Client(base_url=API_BASE, auth=(key, ""), timeout=20, transport=TRANSPORT) as c:
            r = c.request(method, path, data=data, headers=headers)
    except httpx.HTTPError as exc:
        log.warning("stripe %s %s failed: %s", method, path, exc)
        raise AppError(502, "PAYMENT_PROVIDER_ERROR", "We couldn't reach the payment provider. Please try again.")
    try:
        body = r.json()
    except ValueError:
        body = {}
    if r.status_code >= 400:
        msg = ((body.get("error") or {}).get("message")) or f"HTTP {r.status_code}"
        log.warning("stripe %s %s -> %s: %s", method, path, r.status_code, msg)
        raise AppError(502, "PAYMENT_PROVIDER_ERROR", f"The payment provider rejected the request: {msg}")
    return body


class StripeProvider:
    name = "stripe"

    def create_checkout(self, *, checkout_id: str, workspace_id: str, plan_code: str, billing_cycle: str, email: str,
                        customer_id: str | None, success_url: str, cancel_url: str) -> tuple[str, str]:
        meta = {"workspace_id": workspace_id, "plan_code": plan_code, "billing_cycle": billing_cycle, "checkout_id": checkout_id}
        data: dict[str, Any] = {
            "mode": "subscription",
            "line_items[0][price]": price_id("stripe", plan_code, billing_cycle),
            "line_items[0][quantity]": "1",
            "success_url": success_url,
            "cancel_url": cancel_url,
            "client_reference_id": checkout_id,
            "allow_promotion_codes": "true",
            "billing_address_collection": "auto",
        }
        if customer_id:
            data["customer"] = customer_id
        else:
            data["customer_email"] = email
        for k, v in meta.items():
            data[f"metadata[{k}]"] = v
            data[f"subscription_data[metadata][{k}]"] = v
        out = _call("POST", "/checkout/sessions", data, idempotency_key=f"checkout-{checkout_id}")
        if not out.get("url"):
            raise AppError(502, "PAYMENT_PROVIDER_ERROR", "The payment provider did not return a checkout page.")
        return out["url"], str(out.get("id") or "")

    def cancel(self, subscription_id: str, at_period_end: bool) -> None:
        if at_period_end:
            _call("POST", f"/subscriptions/{subscription_id}", {"cancel_at_period_end": "true"})
        else:
            _call("DELETE", f"/subscriptions/{subscription_id}")

    def resume(self, subscription_id: str) -> None:
        _call("POST", f"/subscriptions/{subscription_id}", {"cancel_at_period_end": "false"})

    def change_plan(self, subscription_id: str, plan_code: str, billing_cycle: str, upgrade: bool) -> None:
        current = _call("GET", f"/subscriptions/{subscription_id}")
        items = ((current.get("items") or {}).get("data") or [])
        if not items:
            raise AppError(502, "PAYMENT_PROVIDER_ERROR", "The subscription has no items to change.")
        _call(
            "POST",
            f"/subscriptions/{subscription_id}",
            {
                "items[0][id]": items[0]["id"],
                "items[0][price]": price_id("stripe", plan_code, billing_cycle),
                # upgrades are charged now (prorated); downgrades are credited against the next invoice
                "proration_behavior": "always_invoice" if upgrade else "create_prorations",
                "cancel_at_period_end": "false",
                "metadata[plan_code]": plan_code,
                "metadata[billing_cycle]": billing_cycle,
            },
        )

    def portal_url(self, customer_id: str, return_url: str) -> str:
        out = _call("POST", "/billing_portal/sessions", {"customer": customer_id, "return_url": return_url})
        if not out.get("url"):
            raise AppError(502, "PAYMENT_PROVIDER_ERROR", "The payment provider did not return a billing portal link.")
        return out["url"]
