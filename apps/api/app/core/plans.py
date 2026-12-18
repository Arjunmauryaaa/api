"""Central plan catalogue. The ONLY place subscription limits and features are defined.

Prices are illustrative hypotheses (INR for India/Razorpay, USD for Stripe) to be validated with customers.
The amount actually charged comes from the price/plan configured in the payment provider.
"""
from __future__ import annotations

from typing import Any

PLANS: dict[str, dict[str, Any]] = {
    "free": {
        "name": "Free",
        "price_monthly": 0,
        "price_annual": 0,
        "price_usd_monthly": 0,
        "price_usd_annual": 0,
        "description": "For trying the platform on a handful of endpoints.",
        "limits": {
            "workspaces": 1,
            "clients": 3,
            "projects": 5,
            "monitors": 3,
            "team_members": 1,
            "history_days": 7,
            "min_interval_seconds": 300,
            "notification_channels": 2,
        },
        "features": {
            "api_monitoring": True,
            "response_validation": True,
            "schema_validation": False,
            "response_comparison": False,
            "webhooks": False,
            "client_reports": False,
            "branded_reports": False,
            "report_sharing": False,
            "status_pages": True,  # white-label client status pages
            "custom_domains": False,  # status.client.com for status pages
            "remove_powered_by": False,  # hide the "Powered by" badge
            "audit_logs": False,
            "ai_features": False,
        },
        "highlights": ["3 monitors", "5-minute checks", "7-day history", "Basic response validation", "Email alerts"],
    },
    "developer": {
        "name": "Developer",
        "price_monthly": 499,
        "price_annual": 4990,
        "price_usd_monthly": 9,
        "price_usd_annual": 90,
        "description": "For independent developers looking after a few clients.",
        "limits": {
            "workspaces": 1,
            "clients": 5,
            "projects": 20,
            "monitors": 20,
            "team_members": 1,
            "history_days": 30,
            "min_interval_seconds": 60,
            "notification_channels": 5,
        },
        "features": {
            "api_monitoring": True,
            "response_validation": True,
            "schema_validation": True,
            "response_comparison": True,
            "webhooks": True,
            "client_reports": True,
            "branded_reports": False,
            "report_sharing": False,
            "status_pages": True,  # white-label client status pages
            "custom_domains": False,  # status.client.com for status pages
            "remove_powered_by": False,  # hide the "Powered by" badge
            "audit_logs": False,
            "ai_features": False,
        },
        "highlights": ["20 monitors", "1-minute checks", "30-day history", "JSON Schema validation", "Webhook alerts", "Basic reports"],
    },
    "agency": {
        "name": "Agency",
        "price_monthly": 1999,
        "price_annual": 19990,
        "price_usd_monthly": 29,
        "price_usd_annual": 290,
        "description": "For agencies managing reliability across many client projects.",
        "limits": {
            "workspaces": 1,
            "clients": 25,
            "projects": 100,
            "monitors": 100,
            "team_members": 5,
            "history_days": 90,
            "min_interval_seconds": 60,
            "notification_channels": 20,
        },
        "features": {
            "api_monitoring": True,
            "response_validation": True,
            "schema_validation": True,
            "response_comparison": True,
            "webhooks": True,
            "client_reports": True,
            "branded_reports": True,
            "report_sharing": True,
            "status_pages": True,  # white-label client status pages
            "custom_domains": True,  # status.client.com for status pages
            "remove_powered_by": True,  # hide the "Powered by" badge
            "audit_logs": False,
            "ai_features": False,
        },
        "highlights": ["100 monitors", "Team access (5 members)", "90-day history", "Branded client reports", "Shareable report links"],
    },
    "agency_pro": {
        "name": "Agency Pro",
        "price_monthly": 4999,
        "price_annual": 49990,
        "price_usd_monthly": 79,
        "price_usd_annual": 790,
        "description": "For larger agencies with more clients, members and history.",
        "limits": {
            "workspaces": 3,
            "clients": 100,
            "projects": 400,
            "monitors": 250,
            "team_members": 20,
            "history_days": 365,
            "min_interval_seconds": 60,
            "notification_channels": 50,
        },
        "features": {
            "api_monitoring": True,
            "response_validation": True,
            "schema_validation": True,
            "response_comparison": True,
            "webhooks": True,
            "client_reports": True,
            "branded_reports": True,
            "report_sharing": True,
            "status_pages": True,  # white-label client status pages
            "custom_domains": True,  # status.client.com for status pages
            "remove_powered_by": True,  # hide the "Powered by" badge
            "audit_logs": True,
            "ai_features": False,  # future optional add-on; disabled for the initial release
        },
        "highlights": ["250 monitors", "20 members", "1-year history", "Audit logs", "Advanced reporting"],
    },
}

PLAN_ORDER = ["free", "developer", "agency", "agency_pro"]


def plan_or_free(code: str | None) -> dict[str, Any]:
    return PLANS.get(code or "free", PLANS["free"])


def public_plans() -> list[dict[str, Any]]:
    return [{"code": code, **{k: v for k, v in PLANS[code].items()}} for code in PLAN_ORDER]
