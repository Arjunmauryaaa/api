"""Notification channels (email, signed webhooks, Slack, Teams, Discord, Telegram, SMS / WhatsApp),
test sends and delivery logs.

Secrets (chat webhook URLs, bot tokens, webhook signing secrets) are stored encrypted and never
returned in full. Only admins / owners see channel targets at all; other roles get masked targets,
limited to the channels of the clients they can see (audit A-06).
"""
from __future__ import annotations

import re
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import EmailStr, Field
from sqlalchemy import or_, select

from app.core.deps import WorkspaceContext, get_workspace_context
from app.core.exceptions import AppError, bad_request, ok
from app.core.ratelimit import hit
from app.core.security import encrypt_json, new_token
from app.models import Client, NotificationChannel, NotificationDelivery
from app.modules.common import Schema, audit, iso, paginate
from app.services.chat_channels import (
    CHAT_KINDS,
    ChannelConfigError,
    mask_token,
    mask_url,
    target_hint,
    twilio_available,
    validate_webhook_url,
)
from app.services.entitlements import require_capacity, require_feature
from app.services.notifications import EVENTS, enqueue_test
from app.services.ssrf import BlockedDestination, parse_target

router = APIRouter(tags=["notifications"])

Kind = Literal["email", "webhook", "slack", "teams", "discord", "telegram", "sms"]
PHONE_RE = re.compile(r"^\+[1-9]\d{6,14}$")
TELEGRAM_TOKEN_RE = re.compile(r"^\d{5,12}:[A-Za-z0-9_-]{30,60}$")
TELEGRAM_CHAT_RE = re.compile(r"^(-?\d{1,20}|@[A-Za-z0-9_]{5,32})$")


class ChannelIn(Schema):
    kind: Kind
    name: str = Field(min_length=1, max_length=120)
    recipients: list[EmailStr] = Field(default_factory=list, max_length=20)
    url: str | None = Field(default=None, max_length=2000)
    bot_token: str | None = Field(default=None, max_length=100)
    chat_id: str | None = Field(default=None, max_length=40)
    phone: str | None = Field(default=None, max_length=20)
    via: Literal["sms", "whatsapp"] = "sms"
    events: list[str] = Field(default_factory=lambda: ["incident.opened", "incident.resolved"])
    client_id: uuid.UUID | None = None
    is_default: bool = True
    enabled: bool = True


class ChannelPatch(Schema):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    recipients: list[EmailStr] | None = Field(default=None, max_length=20)
    url: str | None = Field(default=None, max_length=2000)
    bot_token: str | None = Field(default=None, max_length=100)
    chat_id: str | None = Field(default=None, max_length=40)
    phone: str | None = Field(default=None, max_length=20)
    via: Literal["sms", "whatsapp"] | None = None
    events: list[str] | None = None
    client_id: uuid.UUID | None = None
    is_default: bool | None = None
    enabled: bool | None = None
    rotate_secret: bool = False


def _mask_email(e: str) -> str:
    local, _, domain = e.partition("@")
    return f"{local[:1]}•••@{domain}"


def channel_out(c: NotificationChannel, client_name: str | None = None, *, full: bool = True) -> dict:
    """`full=False` (non-admin roles): targets masked, no URLs or addresses."""
    target = None
    url = None
    recipients: list[str] = []
    if c.kind == "email":
        recipients = c.config.get("recipients", [])
        if not full:
            recipients = [_mask_email(r) for r in recipients]
        target = ", ".join(recipients)
    elif c.kind == "webhook":
        url = c.config.get("url")
        if not full and url:
            url = mask_url(url)
        target = url
    else:
        target = target_hint(c.kind, c.config)
        if not full and c.kind == "sms":
            phone = c.config.get("phone", "")
            target = f"{'WhatsApp' if c.config.get('via') == 'whatsapp' else 'SMS'} to {phone[:3]}•••{phone[-2:]}"
    return {
        "id": str(c.id),
        "kind": c.kind,
        "name": c.name,
        "recipients": recipients,
        "url": url,
        "target": target,
        "chat_id": c.config.get("chat_id") if c.kind == "telegram" and full else None,
        "phone": c.config.get("phone") if c.kind == "sms" and full else None,
        "via": c.config.get("via") if c.kind == "sms" else None,
        "has_secret": bool(c.secret_encrypted),
        "events": c.events,
        "client_id": str(c.client_id) if c.client_id else None,
        "client_name": client_name,
        "is_default": c.is_default,
        "enabled": c.enabled,
        "created_at": iso(c.created_at),
    }


def _check_events(events: list[str]) -> None:
    bad = [e for e in events if e not in EVENTS]
    if bad:
        raise bad_request("INVALID_EVENT", f"Unknown events: {', '.join(bad)}")


def _check_url(url: str | None) -> str:
    if not url:
        raise bad_request("URL_REQUIRED", "Webhook URL is required.")
    try:
        t = parse_target(url)
    except BlockedDestination as e:
        raise AppError(400, "BLOCKED_DESTINATION", str(e))
    # http:// is accepted only for development allowlisted receivers (A-07); production requires https.
    if t.scheme != "https" and not t.allowlisted:
        raise bad_request("HTTPS_REQUIRED", "Webhook URLs must use https://")
    return url


def _chat_url(kind: str, url: str | None) -> str:
    try:
        return validate_webhook_url(kind, url or "")
    except ChannelConfigError as e:
        raise bad_request("INVALID_WEBHOOK_URL", str(e))


def _telegram(token: str | None, chat_id: str | None, require_token: bool = True) -> tuple[str | None, str]:
    token = (token or "").strip() or None
    chat = (chat_id or "").strip()
    if require_token and not token:
        raise bad_request("TOKEN_REQUIRED", "Paste the bot token from @BotFather.")
    if token and not TELEGRAM_TOKEN_RE.match(token):
        raise bad_request("INVALID_TOKEN", "That doesn't look like a Telegram bot token (it looks like 123456:ABC-...).")
    if not TELEGRAM_CHAT_RE.match(chat):
        raise bad_request("INVALID_CHAT_ID", "Enter the chat id (a number like -1001234567890) or a @channelname.")
    return token, chat


def _phone(phone: str | None, via: str) -> str:
    p = re.sub(r"[\s()-]", "", phone or "")
    if not PHONE_RE.match(p):
        raise bad_request("INVALID_PHONE", "Enter the number in international format, e.g. +919812345678.")
    if not twilio_available(via):
        raise AppError(400, "SMS_NOT_CONFIGURED",
                       f"{'WhatsApp' if via == 'whatsapp' else 'SMS'} alerts aren't set up on this server yet "
                       "(the server owner needs to add Twilio credentials).")
    return p


@router.get("/notification-channels/kinds")
def channel_kinds(ctx: WorkspaceContext = Depends(get_workspace_context)):
    return ok({
        "kinds": ["email", "webhook", *CHAT_KINDS],
        "sms": twilio_available("sms"),
        "whatsapp": twilio_available("whatsapp"),
        "events": list(EVENTS),
    })


@router.get("/notification-channels")
def list_channels(ctx: WorkspaceContext = Depends(get_workspace_context)):
    stmt = select(NotificationChannel).where(NotificationChannel.workspace_id == ctx.ws_id)
    visible = ctx.visible_client_ids()
    if visible is not None:  # client-restricted members: only global channels and their clients' channels
        stmt = stmt.where(or_(NotificationChannel.client_id.is_(None), NotificationChannel.client_id.in_(visible or [uuid.UUID(int=0)])))
    rows = list(ctx.db.execute(stmt.order_by(NotificationChannel.created_at)).scalars())
    names = dict(ctx.db.execute(select(Client.id, Client.name).where(Client.workspace_id == ctx.ws_id)).all())
    full = ctx.can("manage")
    return ok([channel_out(c, names.get(c.client_id), full=full) for c in rows])


@router.post("/notification-channels", status_code=201)
def create_channel(body: ChannelIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    _check_events(body.events)
    require_capacity(ctx.db, ctx.ws_id, "notification_channels")
    if body.client_id:
        ctx.get_or_404(Client, body.client_id, "Client")
    secret = None
    secret_blob: dict | None = None
    if body.kind == "email":
        if not body.recipients:
            raise bad_request("RECIPIENTS_REQUIRED", "Add at least one email recipient.")
        config = {"recipients": [r.lower() for r in body.recipients]}
    elif body.kind == "webhook":
        require_feature(ctx.db, ctx.ws_id, "webhooks", "Webhook notifications")
        config = {"url": _check_url(body.url)}
        secret = "whsec_" + new_token(24)
        secret_blob = {"secret": secret}
    elif body.kind in ("slack", "teams", "discord"):
        url = _chat_url(body.kind, body.url)
        config = {"hint": mask_url(url)}
        secret_blob = {"url": url}
    elif body.kind == "telegram":
        token, chat = _telegram(body.bot_token, body.chat_id)
        config = {"chat_id": chat, "hint": mask_token(token or "")}
        secret_blob = {"bot_token": token}
    else:  # sms / whatsapp via Twilio
        config = {"phone": _phone(body.phone, body.via), "via": body.via}
    c = NotificationChannel(
        workspace_id=ctx.ws_id,
        kind=body.kind,
        name=body.name,
        config=config,
        secret_encrypted=encrypt_json(secret_blob) if secret_blob else None,
        events=body.events,
        client_id=body.client_id,
        is_default=body.is_default,
        enabled=body.enabled,
    )
    ctx.db.add(c)
    ctx.db.flush()
    audit(ctx.db, ctx.ws_id, ctx.user.id, "channel.created", "channel", c.id, f"Created {c.kind} channel {c.name}")
    ctx.db.commit()
    data = channel_out(c)
    if secret:
        data["signing_secret"] = secret  # shown once, never returned again
    return ok(data, "Notification channel created.")


@router.patch("/notification-channels/{channel_id}")
def patch_channel(channel_id: str, body: ChannelPatch, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    c = ctx.get_or_404(NotificationChannel, channel_id, "Notification channel")
    data = body.model_dump(exclude_unset=True)
    if "events" in data and data["events"] is not None:
        _check_events(data["events"])
        c.events = data["events"]
    if data.get("name"):
        c.name = data["name"]
    if "client_id" in data:
        if data["client_id"]:
            ctx.get_or_404(Client, data["client_id"], "Client")
        c.client_id = data["client_id"]
    for k in ("is_default", "enabled"):
        if data.get(k) is not None:
            setattr(c, k, data[k])
    if c.kind == "email" and body.recipients is not None:
        if not body.recipients:
            raise bad_request("RECIPIENTS_REQUIRED", "Add at least one email recipient.")
        c.config = {"recipients": [r.lower() for r in body.recipients]}
    if c.kind == "webhook" and body.url:
        c.config = {"url": _check_url(body.url)}
    if c.kind in ("slack", "teams", "discord") and body.url:  # empty = keep the stored URL
        url = _chat_url(c.kind, body.url)
        c.config = {"hint": mask_url(url)}
        c.secret_encrypted = encrypt_json({"url": url})
    if c.kind == "telegram" and (body.bot_token or body.chat_id):
        token, chat = _telegram(body.bot_token, body.chat_id or c.config.get("chat_id"), require_token=False)
        cfg = dict(c.config, chat_id=chat)
        if token:
            c.secret_encrypted = encrypt_json({"bot_token": token})
            cfg["hint"] = mask_token(token)
        c.config = cfg
    if c.kind == "sms" and (body.phone or body.via):
        via = body.via or c.config.get("via", "sms")
        c.config = {"phone": _phone(body.phone or c.config.get("phone"), via), "via": via}
    secret = None
    if c.kind == "webhook" and body.rotate_secret:
        secret = "whsec_" + new_token(24)
        c.secret_encrypted = encrypt_json({"secret": secret})
    audit(ctx.db, ctx.ws_id, ctx.user.id, "channel.updated", "channel", c.id, f"Updated channel {c.name}")
    ctx.db.commit()
    out = channel_out(c)
    if secret:
        out["signing_secret"] = secret
    return ok(out, "Channel updated.")


@router.delete("/notification-channels/{channel_id}")
def delete_channel(channel_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    c = ctx.get_or_404(NotificationChannel, channel_id, "Notification channel")
    ctx.db.delete(c)
    audit(ctx.db, ctx.ws_id, ctx.user.id, "channel.deleted", "channel", channel_id, f"Deleted channel {c.name}")
    ctx.db.commit()
    return ok(None, "Channel deleted.")


@router.post("/notification-channels/{channel_id}/test")
def test_channel(channel_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    c = ctx.get_or_404(NotificationChannel, channel_id, "Notification channel")
    hit(f"channel-test:{c.id}", 5, 300)
    d = enqueue_test(ctx.db, c)
    ctx.db.commit()
    return ok({"delivery_id": str(d.id)}, "Test notification queued. Check the delivery log in a few seconds.")


@router.get("/notification-deliveries")
def deliveries(
    channel_id: uuid.UUID | None = None,
    status: str | None = Query(None, pattern="^(pending|sent|failed)$"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    ctx: WorkspaceContext = Depends(get_workspace_context),
):
    stmt = select(NotificationDelivery).where(NotificationDelivery.workspace_id == ctx.ws_id)
    visible = ctx.visible_client_ids()
    if visible is not None:
        allowed = select(NotificationChannel.id).where(
            NotificationChannel.workspace_id == ctx.ws_id,
            or_(NotificationChannel.client_id.is_(None), NotificationChannel.client_id.in_(visible or [uuid.UUID(int=0)])),
        )
        stmt = stmt.where(NotificationDelivery.channel_id.in_(allowed))
    if channel_id:
        stmt = stmt.where(NotificationDelivery.channel_id == channel_id)
    if status:
        stmt = stmt.where(NotificationDelivery.status == status)
    stmt = stmt.order_by(NotificationDelivery.created_at.desc())
    rows, meta = paginate(ctx.db, stmt, page, page_size)
    names = dict(ctx.db.execute(select(NotificationChannel.id, NotificationChannel.name).where(NotificationChannel.workspace_id == ctx.ws_id)).all())
    full = ctx.can("manage")
    return ok(
        [
            {
                "id": str(d.id),
                "channel_id": str(d.channel_id),
                "channel_name": names.get(d.channel_id),
                "incident_id": str(d.incident_id) if d.incident_id else None,
                "event": d.event,
                "status": d.status,
                "attempts": d.attempts,
                "response_code": d.response_code,
                "last_error": d.last_error if full else ("Delivery failed" if d.last_error else None),
                "created_at": iso(d.created_at),
                "sent_at": iso(d.sent_at),
                "next_attempt_at": iso(d.next_attempt_at) if d.status == "pending" else None,
            }
            for d in rows
        ],
        meta=meta,
    )
