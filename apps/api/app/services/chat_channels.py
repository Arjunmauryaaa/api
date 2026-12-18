"""Chat alert channels: Slack, Microsoft Teams, Discord, Telegram and SMS / WhatsApp via Twilio.

Security rules (see also app.modules.notifications):
- Webhook URLs and bot tokens are stored encrypted (Fernet, `NotificationChannel.secret_encrypted`)
  and only ever returned masked.
- Every outbound request goes through the SSRF-safe `http_probe.probe` (DNS pinned, private ranges
  blocked, bounded time / size, no redirects).
- Messages contain only the plain diagnosis (headline, explanation, whose side, suggestions) and links.
  Never response evidence, headers, bodies or the raw technical reason.
"""
from __future__ import annotations

import base64
import json
from html import escape
from typing import Any
from urllib.parse import urlencode, urlsplit

from app.core.config import get_settings
from app.core.security import decrypt_json
from app.services.http_probe import ProbeRequest, probe

CHAT_KINDS = ("slack", "teams", "discord", "telegram", "sms")

# Allowed webhook hosts per kind (plus the development SSRF allowlist, used by tests).
HOSTS: dict[str, tuple[str, ...]] = {
    "slack": ("hooks.slack.com",),
    "discord": ("discord.com", "discordapp.com", "canary.discord.com", "ptb.discord.com"),
    # Teams: classic incoming webhooks (*.webhook.office.com) and Workflows / Power Automate URLs.
    "teams": (".webhook.office.com", ".logic.azure.com", ".powerplatform.com", ".powerautomate.com"),
}
PATH_PREFIX = {"slack": "/services/", "discord": "/api/webhooks/"}

WHO_LABEL = {
    "api_provider": "API provider's side",
    "your_settings": "Your settings",
    "network": "Network",
    "unknown": "Not sure yet",
}


class ChannelConfigError(ValueError):
    pass


def twilio_available(via: str | None = None) -> bool:
    s = get_settings()
    if not (s.twilio_account_sid and s.twilio_auth_token):
        return False
    if via == "whatsapp":
        return bool(s.twilio_whatsapp_from)
    if via == "sms":
        return bool(s.twilio_from_number)
    return bool(s.twilio_from_number or s.twilio_whatsapp_from)


def validate_webhook_url(kind: str, url: str) -> str:
    from app.services.ssrf import BlockedDestination, parse_target

    url = (url or "").strip()
    if not url:
        raise ChannelConfigError("Paste the webhook URL.")
    try:
        t = parse_target(url)
    except BlockedDestination as e:
        raise ChannelConfigError(str(e))
    if t.allowlisted:
        return url
    if t.scheme != "https":
        raise ChannelConfigError("The webhook URL must start with https://")
    allowed = HOSTS[kind]
    if not any(t.host == h or (h.startswith(".") and t.host.endswith(h)) for h in allowed):
        names = {"slack": "Slack", "teams": "Microsoft Teams", "discord": "Discord"}[kind]
        raise ChannelConfigError(f"That doesn't look like a {names} webhook URL. Copy it again from {names}.")
    prefix = PATH_PREFIX.get(kind)
    if prefix and not urlsplit(url).path.startswith(prefix):
        raise ChannelConfigError("The webhook URL looks incomplete. Copy the whole URL again.")
    return url


def mask_url(url: str) -> str:
    """https://hooks.slack.com/services/T0••••••/••••3f9a: host and the last 4 characters only."""
    p = urlsplit(url)
    tail = url[-4:] if len(url) > 12 else ""
    return f"{p.scheme}://{p.hostname}/••••••{tail}"


def mask_token(token: str) -> str:
    return "••••••" + token[-4:] if len(token) > 8 else "••••••"


def target_hint(kind: str, config: dict[str, Any]) -> str:
    if kind == "telegram":
        return f"Chat {config.get('chat_id', '?')} · bot {config.get('hint', '••••')}"
    if kind == "sms":
        return f"{'WhatsApp' if config.get('via') == 'whatsapp' else 'SMS'} to {config.get('phone', '')}"
    return config.get("hint", "")


# ---------------------------------------------------------------- message content
def _content(payload: dict[str, Any]) -> dict[str, Any]:
    """Plain, safe message parts shared by every chat format."""
    event = payload.get("event")
    name = payload.get("monitor_name") or "An API"
    client = payload.get("client_name")
    diag = payload.get("diagnosis") or {}
    web = get_settings().public_web_url
    links = []
    if payload.get("url"):
        links.append(("Open incident", payload["url"]))
    if payload.get("monitor_id"):
        links.append(("Open API", f"{web}/app/monitors/{payload['monitor_id']}"))
    facts = []
    if client:
        facts.append(("Client", client))
    if payload.get("project_name"):
        facts.append(("Project", payload["project_name"]))
    if event == "test":
        return {"tone": "info", "title": "Test alert from Pulseboard",
                "text": "Your channel is set up correctly. Real alerts will look like this.", "facts": [], "suggestions": [],
                "links": [("Open Pulseboard", f"{web}/app/integrations")]}
    if event == "incident.resolved":
        mins = max(1, round((payload.get("duration_seconds") or 0) / 60))
        took = f"{mins} min" if mins < 90 else f"{mins / 60:.1f} h"
        text = f"{name} is working again after {took}."
        if diag.get("headline"):
            text += f" It was failing because: {diag['headline']}"
        return {"tone": "ok", "title": f"Recovered: {name}", "text": text, "facts": facts, "suggestions": [], "links": links}
    headline = diag.get("headline") or f"{name} is failing."
    if diag.get("who"):
        facts.append(("Whose side", WHO_LABEL.get(diag["who"], WHO_LABEL["unknown"])))
    if event == "incident.reminder":
        mins = max(1, round((payload.get("open_seconds") or 0) / 60))
        took = f"{mins} min" if mins < 90 else f"{mins / 60:.1f} h"
        return {"tone": "bad", "title": f"Still down: {name}",
                "text": f"{headline} It has been failing for {took} and nobody has said they're on it yet. "
                        "Open the incident and press “I'm on it” to stop these reminders.",
                "facts": facts, "suggestions": (diag.get("suggestions") or [])[:3], "links": links}
    title = f"Down: {name}" if event == "incident.opened" else f"Update: {name}"
    text = headline + (f"\n{diag['explanation']}" if diag.get("explanation") else "")
    return {"tone": "bad", "title": title, "text": text, "facts": facts,
            "suggestions": (diag.get("suggestions") or [])[:4], "links": links}


COLORS = {"bad": ("#D64545", 0xD64545, "attention"), "ok": ("#2E9E5B", 0x2E9E5B, "good"), "info": ("#3859D6", 0x3859D6, "accent")}


def slack_message(payload: dict[str, Any]) -> dict[str, Any]:
    c = _content(payload)
    icon = {"bad": ":red_circle:", "ok": ":large_green_circle:", "info": ":large_blue_circle:"}[c["tone"]]
    blocks: list[dict[str, Any]] = [
        {"type": "header", "text": {"type": "plain_text", "text": f"{c['title']}"[:150], "emoji": True}},
        {"type": "section", "text": {"type": "mrkdwn", "text": f"{icon} {c['text']}"[:2900]}},
    ]
    if c["facts"]:
        blocks.append({"type": "section", "fields": [{"type": "mrkdwn", "text": f"*{k}*\n{v}"[:1900]} for k, v in c["facts"][:10]]})
    if c["suggestions"]:
        blocks.append({"type": "section", "text": {"type": "mrkdwn",
                       "text": ("*What you can do*\n" + "\n".join(f"• {s}" for s in c["suggestions"]))[:2900]}})
    if c["links"]:
        blocks.append({"type": "actions", "elements": [
            {"type": "button", "text": {"type": "plain_text", "text": label}, "url": url, **({"style": "primary"} if i == 0 else {})}
            for i, (label, url) in enumerate(c["links"])
        ]})
    return {"text": f"{c['title']}: {c['text']}"[:300], "blocks": blocks}


def teams_message(payload: dict[str, Any]) -> dict[str, Any]:
    c = _content(payload)
    body: list[dict[str, Any]] = [
        {"type": "TextBlock", "text": c["title"], "weight": "Bolder", "size": "Large", "wrap": True, "color": COLORS[c["tone"]][2]},
        {"type": "TextBlock", "text": c["text"], "wrap": True},
    ]
    if c["facts"]:
        body.append({"type": "FactSet", "facts": [{"title": k, "value": v} for k, v in c["facts"]]})
    if c["suggestions"]:
        body.append({"type": "TextBlock", "text": "What you can do", "weight": "Bolder", "spacing": "Medium"})
        body.append({"type": "TextBlock", "text": "\n".join(f"- {s}" for s in c["suggestions"]), "wrap": True})
    card = {
        "$schema": "http://adaptivecards.io/schemas/adaptive-card.json",
        "type": "AdaptiveCard",
        "version": "1.4",
        "body": body,
        "actions": [{"type": "Action.OpenUrl", "title": label, "url": url} for label, url in c["links"]],
    }
    return {"type": "message", "attachments": [{"contentType": "application/vnd.microsoft.card.adaptive", "content": card}]}


def discord_message(payload: dict[str, Any]) -> dict[str, Any]:
    c = _content(payload)
    desc = c["text"]
    if c["suggestions"]:
        desc += "\n\n**What you can do**\n" + "\n".join(f"• {s}" for s in c["suggestions"])
    if c["links"]:
        desc += "\n\n" + " · ".join(f"[{label}]({url})" for label, url in c["links"])
    embed = {
        "title": c["title"][:250],
        "description": desc[:4000],
        "color": COLORS[c["tone"]][1],
        "fields": [{"name": k, "value": v[:1000], "inline": True} for k, v in c["facts"][:10]],
    }
    if c["links"]:
        embed["url"] = c["links"][0][1]
    return {"username": "Pulseboard", "embeds": [embed], "allowed_mentions": {"parse": []}}


def telegram_text(payload: dict[str, Any]) -> str:
    c = _content(payload)
    lines = [f"<b>{escape(c['title'])}</b>", escape(c["text"])]
    if c["facts"]:
        lines.append("\n".join(f"<b>{escape(k)}:</b> {escape(v)}" for k, v in c["facts"]))
    if c["suggestions"]:
        lines.append("<b>What you can do</b>\n" + "\n".join(f"• {escape(s)}" for s in c["suggestions"]))
    if c["links"]:
        lines.append(" · ".join(f'<a href="{escape(u, quote=True)}">{escape(label)}</a>' for label, u in c["links"]))
    return "\n\n".join(lines)[:4000]


def sms_text(payload: dict[str, Any]) -> str:
    c = _content(payload)
    link = c["links"][0][1] if c["links"] else ""
    return f"{c['title']}. {c['text'].splitlines()[0]} {link}".strip()[:600]


# ---------------------------------------------------------------- sending
def _scrub(msg: str, *secrets: str) -> str:
    for s in secrets:
        if s:
            msg = msg.replace(s, "••••")
    return msg[:400]


async def send(kind: str, config: dict[str, Any], secret_encrypted: str | None, payload: dict[str, Any]) -> int | None:
    """Deliver one alert. Returns the HTTP status; raises RuntimeError (secret-free message) on failure."""
    s = get_settings()
    secret = decrypt_json(secret_encrypted) if secret_encrypted else {}
    headers = {"Content-Type": "application/json"}
    if kind in ("slack", "teams", "discord"):
        url = secret.get("url") or ""
        msg = {"slack": slack_message, "teams": teams_message, "discord": discord_message}[kind](payload)
        body = json.dumps(msg).encode()
        hide = (url,)
    elif kind == "telegram":
        token = secret.get("bot_token") or ""
        url = f"{s.telegram_api_base.rstrip('/')}/bot{token}/sendMessage"
        body = json.dumps({"chat_id": config.get("chat_id"), "text": telegram_text(payload), "parse_mode": "HTML",
                           "disable_web_page_preview": True}).encode()
        hide = (token, url)
    elif kind == "sms":
        via = config.get("via", "sms")
        if not twilio_available(via):
            raise RuntimeError("SMS / WhatsApp is not configured on this server (Twilio credentials missing).")
        sender = s.twilio_whatsapp_from if via == "whatsapp" else s.twilio_from_number
        to = config.get("phone", "")
        if via == "whatsapp":
            sender, to = f"whatsapp:{sender}", f"whatsapp:{to}"
        url = f"{s.twilio_api_base.rstrip('/')}/2010-04-01/Accounts/{s.twilio_account_sid}/Messages.json"
        body = urlencode({"From": sender, "To": to, "Body": sms_text(payload)}).encode()
        basic = base64.b64encode(f"{s.twilio_account_sid}:{s.twilio_auth_token}".encode()).decode()
        headers = {"Content-Type": "application/x-www-form-urlencoded", "Authorization": f"Basic {basic}"}
        hide = (s.twilio_auth_token, basic)
    else:
        raise RuntimeError(f"Unsupported channel kind {kind}")
    if not url or (kind == "telegram" and not secret.get("bot_token")):
        raise RuntimeError("Channel is missing its webhook URL or token. Edit the channel and paste it again.")
    res = await probe(ProbeRequest(url=url, method="POST", headers=headers, body=body, timeout_ms=10000, max_bytes=16384,
                                   follow_redirects=False))
    if not res.ok:
        raise RuntimeError(_scrub(res.error_message or "Request failed", *hide))
    code = res.status_code or 0
    if not 200 <= code < 300:
        hint = ""
        if code in (401, 403, 404, 410):
            hint = " The webhook or token may have been removed or revoked: create a new one and update the channel."
        raise RuntimeError(f"{kind.capitalize()} returned HTTP {code}.{hint}")
    if kind == "telegram":
        try:
            if not json.loads(res.body or b"{}").get("ok", False):
                raise RuntimeError("Telegram did not accept the message. Check the chat id and that the bot is in the chat.")
        except ValueError:
            pass
    return code
