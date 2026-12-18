"""Real payment providers (Stripe, Razorpay) behind one small interface.

Flow, for every provider:
  1. the API creates a checkout/subscription server-side; the browser only receives a redirect URL;
  2. the provider calls our webhook; we verify its signature with the provider's own scheme;
  3. the event is normalised to a `ProviderEvent`, de-duplicated on its event id and applied
     (`events.apply_provider_event`). Only step 3 ever changes a workspace's entitlements.

No provider SDKs: REST calls go through httpx; signatures are checked with hmac/hashlib.
"""
from __future__ import annotations

from typing import Any, Protocol

from app.core.config import get_settings
from app.core.exceptions import AppError

REAL_PROVIDERS = ("stripe", "razorpay")
CURRENCY = {"stripe": "USD", "razorpay": "INR", "sandbox": "INR"}


class Provider(Protocol):
    name: str

    def create_checkout(self, *, checkout_id: str, workspace_id: str, plan_code: str, billing_cycle: str, email: str,
                        customer_id: str | None, success_url: str, cancel_url: str) -> tuple[str, str]: ...

    def cancel(self, subscription_id: str, at_period_end: bool) -> None: ...

    def resume(self, subscription_id: str) -> None: ...

    def change_plan(self, subscription_id: str, plan_code: str, billing_cycle: str, upgrade: bool) -> None: ...

    def portal_url(self, customer_id: str, return_url: str) -> str: ...


def active_provider_name() -> str:
    return get_settings().payment_provider.strip().lower() or "sandbox"


def get_provider(name: str | None = None) -> Any:
    name = (name or active_provider_name()).lower()
    if name == "stripe":
        from app.services.payments import stripe

        return stripe.StripeProvider()
    if name == "razorpay":
        from app.services.payments import razorpay

        return razorpay.RazorpayProvider()
    raise AppError(400, "PROVIDER_UNAVAILABLE", f"The {name} payment provider does not support this action.")


def price_id(provider: str, plan_code: str, billing_cycle: str) -> str:
    kind = "price" if provider == "stripe" else "plan"
    value = str(getattr(get_settings(), f"{provider}_{kind}_{plan_code}_{billing_cycle}", "") or "").strip()
    if not value:
        raise AppError(
            503,
            "PLAN_NOT_CONFIGURED",
            "This plan isn't available for purchase yet. Please contact support.",
            {"env": f"{provider}_{kind}_{plan_code}_{billing_cycle}".upper()},
        )
    return value


def plan_for_price(provider: str, pid: str | None) -> tuple[str, str] | None:
    """Reverse lookup: provider price/plan id -> (plan_code, billing_cycle)."""
    if not pid:
        return None
    s = get_settings()
    kind = "price" if provider == "stripe" else "plan"
    for plan in ("developer", "agency", "agency_pro"):
        for cycle in ("monthly", "annual"):
            if str(getattr(s, f"{provider}_{kind}_{plan}_{cycle}", "") or "").strip() == pid:
                return plan, cycle
    return None
