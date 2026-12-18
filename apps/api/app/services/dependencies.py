"""Third-party services your clients' apps depend on: a curated catalog of public status endpoints.

Every entry is a public, unauthenticated status endpoint run by the provider itself. Entries are
marked `verified: True` only when the URL was fetched successfully (through the SSRF-safe probe)
and returned the expected JSON format; `verified_at` records when. Providers whose status endpoint
could not be verified (e.g. Stripe, Razorpay, PayPal, Auth0, AWS, Firebase at the time of writing)
are deliberately left out rather than guessed.

Formats:
- statuspage:     Atlassian Statuspage `/api/v2/status.json` -> {"status": {"indicator", "description"}}
                  indicator none = working, minor/maintenance = slow or partly degraded, major/critical = down
- slack:          slack-status.com `/api/v2.0.0/current` -> {"status": "ok"|"active", "active_incidents": [...]}
- gcp_incidents:  status.cloud.google.com `/incidents.json` -> list of incidents; ongoing ones have no "end"
"""
from __future__ import annotations

import json
from dataclasses import dataclass
from typing import Any

VERIFIED_AT = "2026-12-18"

# key, name, category, url, format, homepage (status page for people), note
_RAW: list[tuple[str, str, str, str, str, str, str | None]] = [
    # payments
    ("square", "Square", "Payments", "https://www.issquareup.com/api/v2/status.json", "statuspage", "https://www.issquareup.com", None),
    ("paddle", "Paddle", "Payments", "https://paddlestatus.com/api/v2/status.json", "statuspage", "https://paddlestatus.com", None),
    ("plaid", "Plaid", "Payments", "https://status.plaid.com/api/v2/status.json", "statuspage", "https://status.plaid.com", None),
    # email, SMS, messaging
    ("twilio", "Twilio", "Messaging", "https://status.twilio.com/api/v2/status.json", "statuspage", "https://status.twilio.com", None),
    ("sendgrid", "SendGrid", "Email", "https://status.twilio.com/api/v2/status.json", "statuspage", "https://status.twilio.com",
     "SendGrid is part of Twilio and reports on Twilio's status page."),
    ("mailgun", "Mailgun", "Email", "https://status.mailgun.com/api/v2/status.json", "statuspage", "https://status.mailgun.com", None),
    ("resend", "Resend", "Email", "https://resend-status.com/api/v2/status.json", "statuspage", "https://resend-status.com", None),
    ("pusher", "Pusher", "Messaging", "https://status.pusher.com/api/v2/status.json", "statuspage", "https://status.pusher.com", None),
    ("slack", "Slack", "Messaging", "https://slack-status.com/api/v2.0.0/current", "slack", "https://slack-status.com", None),
    # hosting, cloud, CDN
    ("cloudflare", "Cloudflare", "Hosting & CDN", "https://www.cloudflarestatus.com/api/v2/status.json", "statuspage", "https://www.cloudflarestatus.com", None),
    ("vercel", "Vercel", "Hosting & CDN", "https://www.vercel-status.com/api/v2/status.json", "statuspage", "https://www.vercel-status.com", None),
    ("netlify", "Netlify", "Hosting & CDN", "https://www.netlifystatus.com/api/v2/status.json", "statuspage", "https://www.netlifystatus.com", None),
    ("digitalocean", "DigitalOcean", "Hosting & CDN", "https://status.digitalocean.com/api/v2/status.json", "statuspage", "https://status.digitalocean.com", None),
    ("render", "Render", "Hosting & CDN", "https://status.render.com/api/v2/status.json", "statuspage", "https://status.render.com", None),
    ("flyio", "Fly.io", "Hosting & CDN", "https://status.flyio.net/api/v2/status.json", "statuspage", "https://status.flyio.net", None),
    ("google-cloud", "Google Cloud", "Hosting & CDN", "https://status.cloud.google.com/incidents.json", "gcp_incidents", "https://status.cloud.google.com", None),
    ("cloudinary", "Cloudinary", "Hosting & CDN", "https://status.cloudinary.com/api/v2/status.json", "statuspage", "https://status.cloudinary.com", None),
    # databases & backend platforms
    ("supabase", "Supabase", "Databases & backend", "https://status.supabase.com/api/v2/status.json", "statuspage", "https://status.supabase.com", None),
    ("mongodb-atlas", "MongoDB Atlas", "Databases & backend", "https://status.mongodb.com/api/v2/status.json", "statuspage", "https://status.mongodb.com", None),
    ("planetscale", "PlanetScale", "Databases & backend", "https://www.planetscalestatus.com/api/v2/status.json", "statuspage", "https://www.planetscalestatus.com", None),
    ("upstash", "Upstash", "Databases & backend", "https://status.upstash.com/api/v2/status.json", "statuspage", "https://status.upstash.com", None),
    ("elastic-cloud", "Elastic Cloud", "Databases & backend", "https://status.elastic.co/api/v2/status.json", "statuspage", "https://status.elastic.co", None),
    # auth
    ("clerk", "Clerk", "Sign-in & auth", "https://status.clerk.com/api/v2/status.json", "statuspage", "https://status.clerk.com", None),
    # AI
    ("openai", "OpenAI", "AI", "https://status.openai.com/api/v2/status.json", "statuspage", "https://status.openai.com", None),
    ("anthropic", "Anthropic (Claude)", "AI", "https://status.claude.com/api/v2/status.json", "statuspage", "https://status.claude.com", None),
    # commerce, CMS, marketing
    ("shopify", "Shopify", "Commerce & content", "https://www.shopifystatus.com/api/v2/status.json", "statuspage", "https://www.shopifystatus.com", None),
    ("contentful", "Contentful", "Commerce & content", "https://www.contentfulstatus.com/api/v2/status.json", "statuspage", "https://www.contentfulstatus.com", None),
    ("sanity", "Sanity", "Commerce & content", "https://www.sanity-status.com/api/v2/status.json", "statuspage", "https://www.sanity-status.com", None),
    ("hubspot", "HubSpot", "Commerce & content", "https://status.hubspot.com/api/v2/status.json", "statuspage", "https://status.hubspot.com", None),
    ("segment", "Segment", "Commerce & content", "https://status.segment.com/api/v2/status.json", "statuspage", "https://status.segment.com", None),
    ("mapbox", "Mapbox", "Commerce & content", "https://status.mapbox.com/api/v2/status.json", "statuspage", "https://status.mapbox.com", None),
    ("zapier", "Zapier", "Commerce & content", "https://status.zapier.com/api/v2/status.json", "statuspage", "https://status.zapier.com", None),
    # developer tools
    ("github", "GitHub", "Developer tools", "https://www.githubstatus.com/api/v2/status.json", "statuspage", "https://www.githubstatus.com", None),
    ("bitbucket", "Bitbucket", "Developer tools", "https://bitbucket.status.atlassian.com/api/v2/status.json", "statuspage", "https://bitbucket.status.atlassian.com", None),
    ("npm", "npm", "Developer tools", "https://status.npmjs.org/api/v2/status.json", "statuspage", "https://status.npmjs.org", None),
    ("docker", "Docker Hub", "Developer tools", "https://www.dockerstatus.com/api/v2/status.json", "statuspage", "https://www.dockerstatus.com", None),
    ("circleci", "CircleCI", "Developer tools", "https://status.circleci.com/api/v2/status.json", "statuspage", "https://status.circleci.com", None),
    ("sentry", "Sentry", "Developer tools", "https://status.sentry.io/api/v2/status.json", "statuspage", "https://status.sentry.io", None),
]

CATALOG: dict[str, dict[str, Any]] = {
    k: {"key": k, "name": n, "category": cat, "url": u, "format": f, "status_page": home, "note": note,
        "verified": True, "verified_at": VERIFIED_AT}
    for k, n, cat, u, f, home, note in _RAW
}


def public_catalog() -> list[dict[str, Any]]:
    return [{k: v for k, v in e.items()} for e in CATALOG.values()]


@dataclass
class ProviderStatus:
    outcome: str  # up | degraded | down
    indicator: str  # none | minor | major | critical | maintenance | ok | incident | outage
    description: str  # the provider's own words, e.g. "Partial System Outage"


def _clean(s: Any, limit: int = 160) -> str:
    return " ".join(str(s or "").split())[:limit]


def read_status(fmt: str, body: bytes | str | None) -> ProviderStatus | None:
    """Interpret a provider status document. None when it isn't in the expected shape."""
    try:
        doc = json.loads(body.decode("utf-8", errors="replace") if isinstance(body, bytes) else (body or ""))
    except (ValueError, AttributeError):
        return None
    if fmt == "statuspage":
        st = doc.get("status") if isinstance(doc, dict) else None
        if not isinstance(st, dict) or "indicator" not in st:
            return None
        ind = str(st.get("indicator") or "none").lower()
        desc = _clean(st.get("description")) or "Status reported"
        if ind == "none":
            return ProviderStatus("up", ind, desc)
        if ind in ("minor", "maintenance"):
            return ProviderStatus("degraded", ind, desc)
        return ProviderStatus("down", ind, desc)  # major | critical | anything unknown and alarming
    if fmt == "slack":
        if not isinstance(doc, dict) or "status" not in doc:
            return None
        incidents = [i for i in doc.get("active_incidents") or [] if isinstance(i, dict)]
        if doc.get("status") == "ok" and not incidents:
            return ProviderStatus("up", "ok", "All systems operational")
        title = _clean(incidents[0].get("title")) if incidents else ""
        if any(str(i.get("type", "")).lower() == "outage" for i in incidents):
            return ProviderStatus("down", "outage", title or "Slack reports an outage")
        return ProviderStatus("degraded", "incident", title or "Slack reports an incident")
    if fmt == "gcp_incidents":
        if not isinstance(doc, list):
            return None
        ongoing = [i for i in doc if isinstance(i, dict) and not i.get("end")]
        if not ongoing:
            return ProviderStatus("up", "none", "No ongoing incidents")
        desc = _clean(ongoing[0].get("external_desc")) or "Google Cloud reports an ongoing incident"
        if any(str(i.get("severity", "")).lower() == "high" for i in ongoing):
            return ProviderStatus("down", "major", desc)
        return ProviderStatus("degraded", "minor", desc)
    return None


def third_party_diagnosis(entry: dict[str, Any], st: ProviderStatus) -> dict[str, Any]:
    """Diagnosis for a provider that reports a problem on its own status page (who = third_party)."""
    name = entry["name"]
    slow = st.outcome == "degraded"
    headline = f"{name} reports: {st.description}"
    expl = (
        f"{name} is a service your app depends on. Its own status page says “{st.description}”, so features that use "
        f"{name} may be {'slow or partly unavailable' if slow else 'failing'}. This is on {name}'s side, not yours."
    )
    return {
        "code": "third_party_incident",
        "headline": headline[:140],
        "explanation": expl,
        "phase": "response",
        "who": "third_party",
        "suggestions": [
            f"Follow updates on {entry.get('status_page') or name + ' status page'}.",
            "Tell your client it's a provider issue so they aren't surprised; nothing needs fixing in their app.",
            "If your app can, show a friendly message or retry later for the affected feature.",
        ],
        "details": {"provider": name, "provider_indicator": st.indicator, "provider_status": st.description,
                    "status_page": entry.get("status_page")},
    }
