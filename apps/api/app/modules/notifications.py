"""Notification channels (email, signed webhooks), test sends and delivery logs."""
from __future__ import annotations

import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Query
from pydantic import EmailStr, Field
from sqlalchemy import select

from app.core.deps import WorkspaceContext, get_workspace_context
from app.core.exceptions import AppError, bad_request, ok
from app.core.ratelimit import hit
from app.core.security import encrypt_json, new_token
from app.models import Client, NotificationChannel, NotificationDelivery
from app.modules.common import Schema, audit, iso, paginate
from app.services.entitlements import require_capacity, require_feature
from app.services.notifications import EVENTS, enqueue_test
from app.services.ssrf import BlockedDestination, parse_target

router = APIRouter(tags=["notifications"])


class ChannelIn(Schema):
    kind: Literal["email", "webhook"]
    name: str = Field(min_length=1, max_length=120)
    recipients: list[EmailStr] = Field(default_factory=list, max_length=20)
    url: str | None = Field(default=None, max_length=2000)
    events: list[str] = Field(default_factory=lambda: ["incident.opened", "incident.resolved"])
    client_id: uuid.UUID | None = None
    is_default: bool = True
    enabled: bool = True


class ChannelPatch(Schema):
    name: str | None = Field(default=None, min_length=1, max_length=120)
    recipients: list[EmailStr] | None = Field(default=None, max_length=20)
    url: str | None = Field(default=None, max_length=2000)
    events: list[str] | None = None
    client_id: uuid.UUID | None = None
    is_default: bool | None = None
    enabled: bool | None = None
    rotate_secret: bool = False


def channel_out(c: NotificationChannel, client_name: str | None = None) -> dict:
    return {
        "id": str(c.id),
        "kind": c.kind,
        "name": c.name,
        "recipients": c.config.get("recipients", []) if c.kind == "email" else [],
        "url": c.config.get("url") if c.kind == "webhook" else None,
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
    if t.scheme != "https" and not t.allowlisted:
        raise bad_request("HTTPS_REQUIRED", "Webhook URLs must use https://")
    return url


@router.get("/notification-channels")
def list_channels(ctx: WorkspaceContext = Depends(get_workspace_context)):
    rows = list(
        ctx.db.execute(
            select(NotificationChannel).where(NotificationChannel.workspace_id == ctx.ws_id).order_by(NotificationChannel.created_at)
        ).scalars()
    )
    names = dict(ctx.db.execute(select(Client.id, Client.name).where(Client.workspace_id == ctx.ws_id)).all())
    return ok([channel_out(c, names.get(c.client_id)) for c in rows])


@router.post("/notification-channels", status_code=201)
def create_channel(body: ChannelIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    _check_events(body.events)
    require_capacity(ctx.db, ctx.ws_id, "notification_channels")
    if body.client_id:
        ctx.get_or_404(Client, body.client_id, "Client")
    secret = None
    if body.kind == "email":
        if not body.recipients:
            raise bad_request("RECIPIENTS_REQUIRED", "Add at least one email recipient.")
        config = {"recipients": [r.lower() for r in body.recipients]}
    else:
        require_feature(ctx.db, ctx.ws_id, "webhooks", "Webhook notifications")
        config = {"url": _check_url(body.url)}
        secret = "whsec_" + new_token(24)
    c = NotificationChannel(
        workspace_id=ctx.ws_id,
        kind=body.kind,
        name=body.name,
        config=config,
        secret_encrypted=encrypt_json({"secret": secret}) if secret else None,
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
    if channel_id:
        stmt = stmt.where(NotificationDelivery.channel_id == channel_id)
    if status:
        stmt = stmt.where(NotificationDelivery.status == status)
    stmt = stmt.order_by(NotificationDelivery.created_at.desc())
    rows, meta = paginate(ctx.db, stmt, page, page_size)
    names = dict(ctx.db.execute(select(NotificationChannel.id, NotificationChannel.name).where(NotificationChannel.workspace_id == ctx.ws_id)).all())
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
                "last_error": d.last_error,
                "created_at": iso(d.created_at),
                "sent_at": iso(d.sent_at),
                "next_attempt_at": iso(d.next_attempt_at) if d.status == "pending" else None,
            }
            for d in rows
        ],
        meta=meta,
    )
