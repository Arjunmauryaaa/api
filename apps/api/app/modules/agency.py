"""Agency features: white-label client status pages, public status API, scheduled client reports,
and a development-only webhook inbox.

Public endpoints (`/public/status-*`) are anonymous and return only the safe public view built by
`services.status_pages.public_view`; see that module for what is (never) exposed.
"""
from __future__ import annotations

import re
import uuid
from collections import deque
from datetime import datetime, timezone
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import EmailStr, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import WorkspaceContext, get_workspace_context
from app.core.exceptions import AppError, bad_request, conflict, not_found, ok
from app.core.ratelimit import hit, limit
from app.core.security import new_token
from app.models import (
    Client,
    ClientReportSchedule,
    Incident,
    Monitor,
    StatusPage,
    StatusPageSubscriber,
    StatusPageUpdate,
    User,
)
from app.modules.common import Schema, audit, iso
from app.services import report_schedules as rs
from app.services import status_pages as sp
from app.services.entitlements import has_feature, require_feature

router = APIRouter(tags=["agency"])
public_router = APIRouter(prefix="/public", tags=["public"])
dev_router = APIRouter(prefix="/dev", tags=["dev"])

HEX = re.compile(r"^#[0-9a-fA-F]{6}$")


def _https_or_none(v: str | None) -> str | None:
    if v in (None, ""):
        return None
    if not v.lower().startswith("https://"):
        raise ValueError("Use an https:// image URL.")
    return v


# ================================================================ status page management
class ComponentIn(Schema):
    monitor_id: uuid.UUID
    name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=300)
    visible: bool = True


class StatusPageIn(Schema):
    enabled: bool = False
    slug: str = Field(min_length=3, max_length=60)
    title: str | None = Field(default=None, max_length=160)
    intro: str | None = Field(default=None, max_length=1000)
    brand_color: str | None = Field(default=None, max_length=16)
    logo_url: str | None = Field(default=None, max_length=500)
    show_powered_by: bool = True
    components: list[ComponentIn] = Field(default_factory=list, max_length=100)

    @field_validator("brand_color")
    @classmethod
    def _color(cls, v):
        if v in (None, ""):
            return None
        if not HEX.match(v):
            raise ValueError("Use a hex colour like #3859D6.")
        return v

    @field_validator("logo_url")
    @classmethod
    def _logo(cls, v):
        return _https_or_none(v)

    @field_validator("slug")
    @classmethod
    def _slug(cls, v):
        v = v.lower()
        if not sp.valid_slug(v):
            raise ValueError("Use 3-60 lowercase letters, numbers and single dashes.")
        return v


def _client_monitors(ctx: WorkspaceContext, client_id: uuid.UUID) -> list[Monitor]:
    return list(
        ctx.db.execute(
            select(Monitor).where(Monitor.workspace_id == ctx.ws_id, Monitor.client_id == client_id, Monitor.archived_at.is_(None))
            .order_by(Monitor.name)
        ).scalars()
    )


def _page(ctx: WorkspaceContext, client_id: uuid.UUID) -> StatusPage | None:
    return ctx.db.execute(
        select(StatusPage).where(StatusPage.client_id == client_id, StatusPage.workspace_id == ctx.ws_id)
    ).scalar_one_or_none()


def _page_or_404(ctx: WorkspaceContext, client_id: str) -> tuple[Client, StatusPage]:
    c = ctx.get_or_404(Client, client_id, "Client")
    page = _page(ctx, c.id)
    if page is None:
        raise AppError(404, "STATUS_PAGE_NOT_FOUND", "Set up the status page first.")
    return c, page


def page_out(ctx: WorkspaceContext, c: Client, page: StatusPage | None) -> dict[str, Any]:
    monitors = _client_monitors(ctx, c.id)
    comps = {str(x.get("monitor_id")): x for x in (page.components if page else [])}
    rows = []
    for i, m in enumerate(monitors):
        cfg = comps.get(str(m.id))
        rows.append({
            "monitor_id": str(m.id),
            "monitor_name": m.name,  # internal name: only for the agency's own settings screen
            "name": (cfg or {}).get("name") or m.name,
            "description": (cfg or {}).get("description"),
            "visible": bool(cfg.get("visible", True)) if cfg else page is None,
            "position": (cfg or {}).get("position", 1000 + i),
            "on_page": cfg is not None,
        })
    rows.sort(key=lambda r: (r["position"], r["name"]))
    ent = {
        "custom_domains": has_feature(ctx.db, ctx.ws_id, "custom_domains"),
        "remove_powered_by": has_feature(ctx.db, ctx.ws_id, "remove_powered_by"),
    }
    subs = 0
    if page:
        subs = ctx.db.execute(
            select(func.count()).select_from(StatusPageSubscriber).where(
                StatusPageSubscriber.status_page_id == page.id, StatusPageSubscriber.confirmed_at.is_not(None),
                StatusPageSubscriber.unsubscribed_at.is_(None))
        ).scalar_one()
    base = {
        "exists": page is not None,
        "client_id": str(c.id),
        "client_name": c.name,
        "components": rows,
        "entitlements": ent,
        "cname_target": sp.cname_target(),
        "subscribers": int(subs),
        "agency_brand_color": ctx.workspace.brand_color,
        "agency_logo_url": ctx.workspace.logo_url,
        "client_logo_url": c.logo_url,
    }
    if page is None:
        return {**base, "id": None, "enabled": False, "slug": sp.unique_slug(ctx.db, c.name), "title": None, "intro": None,
                "brand_color": None, "logo_url": None, "show_powered_by": True, "public_url": None, "custom_domain": None,
                "domain": None}
    return {
        **base,
        "id": str(page.id),
        "enabled": page.enabled,
        "slug": page.slug,
        "title": page.title,
        "intro": page.intro,
        "brand_color": page.brand_color,
        "logo_url": page.logo_url,
        "show_powered_by": page.show_powered_by,
        "public_url": sp.public_url(page),
        "default_url": f"{get_settings().public_web_url}/s/{page.slug}",
        "custom_domain": page.custom_domain,
        "domain": {
            "name": page.custom_domain,
            "verified": page.domain_verified_at is not None,
            "verified_at": iso(page.domain_verified_at),
            "checked_at": iso(page.domain_checked_at),
            "message": page.domain_error,
            "cname": {"type": "CNAME", "name": page.custom_domain, "value": sp.cname_target()},
            "txt": sp.verification_record(page),
        } if page.custom_domain else None,
        "updated_at": iso(page.updated_at),
    }


@router.get("/clients/{client_id}/status-page")
def get_status_page(client_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    c = ctx.get_or_404(Client, client_id, "Client")
    return ok(page_out(ctx, c, _page(ctx, c.id)))


@router.put("/clients/{client_id}/status-page")
def put_status_page(client_id: str, body: StatusPageIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    c = ctx.get_or_404(Client, client_id, "Client")
    require_feature(ctx.db, ctx.ws_id, "status_pages", "Client status pages")
    if not body.show_powered_by:
        require_feature(ctx.db, ctx.ws_id, "remove_powered_by", "Removing the “Powered by” badge")
    page = _page(ctx, c.id)
    taken = ctx.db.execute(select(StatusPage.id).where(StatusPage.slug == body.slug)).scalar_one_or_none()
    if taken is not None and (page is None or taken != page.id):
        raise conflict("SLUG_TAKEN", "That address is already used by another status page. Try another one.",
                       {"suggestion": sp.unique_slug(ctx.db, body.slug)})
    mine = {m.id for m in _client_monitors(ctx, c.id)}
    comps = []
    for i, x in enumerate(body.components):
        if x.monitor_id not in mine:
            raise bad_request("INVALID_COMPONENT", "One of the APIs doesn't belong to this client.")
        comps.append({"monitor_id": str(x.monitor_id), "name": x.name, "description": x.description or None,
                      "visible": x.visible, "position": i})
    now = datetime.now(timezone.utc)
    if page is None:
        page = StatusPage(workspace_id=ctx.ws_id, client_id=c.id, slug=body.slug)
        ctx.db.add(page)
    if body.enabled and not page.enabled:
        page.enabled_at = now
    page.enabled = body.enabled
    page.slug = body.slug
    page.title = body.title or None
    page.intro = body.intro or None
    page.brand_color = body.brand_color
    page.logo_url = body.logo_url
    page.show_powered_by = body.show_powered_by
    page.components = comps
    page.updated_at = now
    ctx.db.flush()
    audit(ctx.db, ctx.ws_id, ctx.user.id, "status_page.updated", "status_page", page.id,
          f"{'Published' if page.enabled else 'Saved'} status page for {c.name}")
    ctx.db.commit()
    return ok(page_out(ctx, c, page), "Status page saved.")


@router.get("/clients/{client_id}/status-page/preview")
def preview_status_page(client_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    _, page = _page_or_404(ctx, client_id)
    return ok(sp.public_view(ctx.db, page))


class DomainIn(Schema):
    domain: str = Field(min_length=4, max_length=253)


@router.post("/clients/{client_id}/status-page/domain")
def set_domain(client_id: str, body: DomainIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    c, page = _page_or_404(ctx, client_id)
    require_feature(ctx.db, ctx.ws_id, "custom_domains", "Custom status page domains")
    d = sp.normalize_domain(body.domain)
    if not sp.DOMAIN_RE.match(d) or d == sp.app_host() or d.endswith("." + sp.app_host()):
        raise bad_request("INVALID_DOMAIN", "Enter a domain you own, like status.yourclient.com.")
    if d.count(".") < 2:
        raise bad_request("SUBDOMAIN_REQUIRED", "Use a subdomain, like status.yourclient.com (a bare domain can't use a CNAME).")
    other = ctx.db.execute(select(StatusPage.id).where(func.lower(StatusPage.custom_domain) == d)).scalar_one_or_none()
    if other is not None and other != page.id:
        raise conflict("DOMAIN_TAKEN", "That domain is already connected to another status page.")
    if page.custom_domain != d:
        page.custom_domain = d
        page.domain_token = new_token(18)
        page.domain_verified_at = None
        page.domain_checked_at = None
        page.domain_error = None
    audit(ctx.db, ctx.ws_id, ctx.user.id, "status_page.domain_set", "status_page", page.id, f"Custom domain {d}")
    ctx.db.commit()
    return ok(page_out(ctx, c, page), "Domain saved. Add the two DNS records, then press Check.")


@router.delete("/clients/{client_id}/status-page/domain")
def remove_domain(client_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    c, page = _page_or_404(ctx, client_id)
    page.custom_domain = page.domain_token = page.domain_error = None
    page.domain_verified_at = page.domain_checked_at = None
    ctx.db.commit()
    return ok(page_out(ctx, c, page), "Custom domain removed.")


@router.post("/clients/{client_id}/status-page/domain/verify")
def verify_domain(client_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    c, page = _page_or_404(ctx, client_id)
    if not page.custom_domain:
        raise bad_request("NO_DOMAIN", "Add a domain first.")
    hit(f"domain-verify:{page.id}", 10, 300)
    good, msg = sp.verify_domain(page)
    ctx.db.commit()
    return ok(page_out(ctx, c, page), "Domain verified." if good else (msg or "Not verified yet."))


# ---------------------------------------------------------------- public updates (agency side)
class UpdateIn(Schema):
    status: Literal["investigating", "identified", "monitoring", "resolved"]
    body: str = Field(min_length=3, max_length=2000)
    title: str | None = Field(default=None, max_length=200)
    incident_id: uuid.UUID | None = None
    thread_id: uuid.UUID | None = None


def _update_out(u: StatusPageUpdate, users: dict) -> dict:
    return {"id": str(u.id), "thread_id": str(u.thread_id), "incident_id": str(u.incident_id) if u.incident_id else None,
            "title": u.title, "status": u.status, "label": sp.UPDATE_LABEL.get(u.status), "body": u.body,
            "author": users.get(u.created_by), "created_at": iso(u.created_at), "emailed": u.notified_at is not None}


@router.get("/clients/{client_id}/status-page/updates")
def list_updates(client_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    c, page = _page_or_404(ctx, client_id)
    rows = list(ctx.db.execute(select(StatusPageUpdate).where(StatusPageUpdate.status_page_id == page.id)
                               .order_by(StatusPageUpdate.created_at.desc()).limit(100)).scalars())
    uids = {u.created_by for u in rows if u.created_by}
    users = dict(ctx.db.execute(select(User.id, User.full_name).where(User.id.in_(uids))).all()) if uids else {}
    names = {uuid.UUID(str(x["monitor_id"])): x.get("name") for x in page.components if x.get("visible", True)}
    active = list(ctx.db.execute(select(Incident).where(Incident.client_id == c.id, Incident.status.in_(sp.ACTIVE))
                                 .order_by(Incident.started_at.desc())).scalars())
    ack_ids = {i.acknowledged_by for i in active if i.acknowledged_by}
    ackers = dict(ctx.db.execute(select(User.id, User.full_name).where(User.id.in_(ack_ids))).all()) if ack_ids else {}
    problems = []
    for i in active:
        comp = names.get(i.monitor_id)
        problems.append({
            "incident_id": str(i.id), "internal_title": i.title, "status": i.status, "started_at": iso(i.started_at),
            "on_page": comp is not None,
            "public_title": sp.public_problem(comp, sp.problem_kind(i))[0] if comp else None,
            "acknowledged_by_name": ackers.get(i.acknowledged_by),
        })
    return ok({"updates": [_update_out(u, users) for u in rows], "active_problems": problems})


@router.post("/clients/{client_id}/status-page/updates", status_code=201)
def post_update(client_id: str, body: UpdateIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("incident.update")
    c, page = _page_or_404(ctx, client_id)
    hit(f"status-update:{page.id}", 30, 3600)
    title = body.title
    incident_id = None
    if body.incident_id:
        inc = ctx.get_or_404(Incident, body.incident_id, "Incident")
        if inc.client_id != c.id:
            raise bad_request("WRONG_CLIENT", "That problem belongs to another client.")
        incident_id = thread = inc.id
        if not title:
            names = {str(x["monitor_id"]): x.get("name") for x in page.components}
            title = sp.public_problem(names.get(str(inc.monitor_id)) or "Service", sp.problem_kind(inc))[0]
    elif body.thread_id:
        first = ctx.db.execute(select(StatusPageUpdate).where(StatusPageUpdate.status_page_id == page.id,
                                                              StatusPageUpdate.thread_id == body.thread_id)
                               .order_by(StatusPageUpdate.created_at).limit(1)).scalar_one_or_none()
        if first is None:
            raise not_found("Notice")
        thread, incident_id, title = first.thread_id, first.incident_id, title or first.title
    else:
        if not title:
            raise bad_request("TITLE_REQUIRED", "Give the notice a short title, e.g. “Scheduled maintenance on Sunday”.")
        thread = uuid.uuid4()
    u = StatusPageUpdate(workspace_id=ctx.ws_id, status_page_id=page.id, incident_id=incident_id, thread_id=thread,
                         title=title or "Update", status=body.status, body=body.body, created_by=ctx.user.id)
    if not page.enabled:
        u.notified_at = datetime.now(timezone.utc)  # page is off: nobody to email
    ctx.db.add(u)
    ctx.db.flush()
    audit(ctx.db, ctx.ws_id, ctx.user.id, "status_page.update_posted", "status_page", page.id, f"Posted '{u.status}' update")
    ctx.db.commit()
    return ok(_update_out(u, {ctx.user.id: ctx.user.full_name}),
              "Update posted." + (" Subscribers will be emailed shortly." if page.enabled else ""))


@router.delete("/status-page-updates/{update_id}")
def delete_update(update_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    try:
        uid = uuid.UUID(update_id)
    except ValueError:
        raise not_found("Update")
    u = ctx.db.get(StatusPageUpdate, uid)
    if u is None or u.workspace_id != ctx.ws_id:
        raise not_found("Update")
    page = ctx.db.get(StatusPage, u.status_page_id)
    if page:
        ctx.get_or_404(Client, page.client_id, "Update")
    ctx.db.delete(u)
    ctx.db.commit()
    return ok(None, "Update removed from the status page.")


@router.get("/clients/{client_id}/status-page/subscribers")
def list_subscribers(client_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    _, page = _page_or_404(ctx, client_id)
    rows = ctx.db.execute(select(StatusPageSubscriber).where(StatusPageSubscriber.status_page_id == page.id)
                          .order_by(StatusPageSubscriber.created_at.desc()).limit(500)).scalars()
    return ok([{"id": str(s.id), "email": s.email, "confirmed": s.confirmed_at is not None,
                "unsubscribed": s.unsubscribed_at is not None, "created_at": iso(s.created_at)} for s in rows])


@router.delete("/status-page-subscribers/{sub_id}")
def delete_subscriber(sub_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    try:
        sid = uuid.UUID(sub_id)
    except ValueError:
        raise not_found("Subscriber")
    s = ctx.db.get(StatusPageSubscriber, sid)
    if s is None or s.workspace_id != ctx.ws_id:
        raise not_found("Subscriber")
    ctx.db.delete(s)
    ctx.db.commit()
    return ok(None, "Subscriber removed.")


# ================================================================ public status pages (anonymous)
def _public_page(db: Session, slug: str) -> StatusPage:
    if not sp.SLUG_RE.match(slug or ""):
        raise not_found("Status page")
    page = db.execute(select(StatusPage).where(StatusPage.slug == slug.lower())).scalar_one_or_none()
    if page is None or not page.enabled:
        raise not_found("Status page")
    return page


@public_router.get("/status-pages/{slug}")
def public_status_page(slug: str, request: Request, db: Session = Depends(get_db)):
    limit(request, "public-status", 120, 60)
    return ok(sp.public_view(db, _public_page(db, slug)))


@public_router.get("/status-domains/resolve")
def resolve_domain(request: Request, host: str | None = Query(None, max_length=253),
                   domain: str | None = Query(None, max_length=253), db: Session = Depends(get_db)):
    """Maps a verified custom domain to its page slug (nothing else).

    Used by the web proxy (`?host=`) and as Caddy's on-demand TLS `ask` endpoint (`?domain=`): a 200 means
    "issue a certificate for this host", a 404 means "don't".
    """
    limit(request, "status-resolve", 600, 60)
    page = sp.page_for_host(db, host or domain or "")
    if page is None:
        raise not_found("Status page")
    return ok({"slug": page.slug})


class SubscribeIn(Schema):
    email: EmailStr


SUBSCRIBE_MSG = "Almost done: check your inbox and click the link to confirm."


@public_router.post("/status-pages/{slug}/subscribe")
def subscribe(slug: str, body: SubscribeIn, request: Request, db: Session = Depends(get_db)):
    limit(request, "status-subscribe", 5, 3600)
    page = _public_page(db, slug)
    email = str(body.email).lower()
    hit(f"status-subscribe-email:{page.id}:{email}", 3, 86400)
    sub = db.execute(select(StatusPageSubscriber).where(StatusPageSubscriber.status_page_id == page.id,
                                                        StatusPageSubscriber.email == email)).scalar_one_or_none()
    if sub is not None and sub.confirmed_at and not sub.unsubscribed_at:
        return ok(None, SUBSCRIBE_MSG)  # same answer either way: no address enumeration
    if sub is None:
        sub = StatusPageSubscriber(workspace_id=page.workspace_id, status_page_id=page.id, email=email)
        db.add(sub)
        db.flush()
    sub.unsubscribed_at = None
    sub.confirmed_at = None
    sp.send_confirmation(db, page, sub)
    db.commit()
    return ok(None, SUBSCRIBE_MSG)


class TokenIn(Schema):
    token: str = Field(min_length=10, max_length=120)


@public_router.post("/status-subscriptions/{action}")
def subscription_action(action: Literal["confirm", "unsubscribe"], body: TokenIn, request: Request, db: Session = Depends(get_db)):
    limit(request, "status-sub-action", 30, 300)
    sid = sp.parse_sub_token(action, body.token)
    sub = db.get(StatusPageSubscriber, sid) if sid else None
    if sub is None:
        raise AppError(400, "INVALID_TOKEN", "This link is invalid or has expired.")
    page = db.get(StatusPage, sub.status_page_id)
    name = sp.branding(db, page)["name"] if page else "this service"
    now = datetime.now(timezone.utc)
    if action == "confirm":
        if sub.unsubscribed_at:
            raise AppError(400, "INVALID_TOKEN", "You unsubscribed. Subscribe again on the status page.")
        if not sub.confirmed_at:
            if not sub.confirm_sent_at or now - sub.confirm_sent_at > sp.CONFIRM_TTL:
                raise AppError(400, "INVALID_TOKEN", "This link has expired. Subscribe again on the status page.")
            sub.confirmed_at = now
        msg = f"You're subscribed. We'll email you when {name} has a problem."
    else:
        sub.unsubscribed_at = sub.unsubscribed_at or now
        msg = f"You're unsubscribed from {name} status updates."
    db.commit()
    return ok({"name": name, "slug": page.slug if page and page.enabled else None}, msg)


# ================================================================ scheduled client reports
class ScheduleIn(Schema):
    enabled: bool = False
    frequency: Literal["weekly", "monthly"] = "monthly"
    day: int = Field(default=1, ge=0, le=28)
    recipients: list[EmailStr] = Field(default_factory=list, max_length=20)


def schedule_out(ctx: WorkspaceContext, c: Client, s: ClientReportSchedule | None) -> dict:
    allowed = has_feature(ctx.db, ctx.ws_id, "client_reports")
    if s is None:
        return {"exists": False, "enabled": False, "frequency": "monthly", "day": 1,
                "recipients": [c.contact_email] if c.contact_email else [], "next_run_at": None, "last_sent_at": None,
                "last_error": None, "last_report_id": None, "description": None, "allowed": allowed,
                "branded": has_feature(ctx.db, ctx.ws_id, "branded_reports"),
                "shareable": has_feature(ctx.db, ctx.ws_id, "report_sharing"), "timezone": c.timezone}
    return {"exists": True, "enabled": s.enabled, "frequency": s.frequency, "day": s.day, "recipients": s.recipients,
            "next_run_at": iso(s.next_run_at) if s.enabled else None, "last_sent_at": iso(s.last_sent_at),
            "last_error": s.last_error, "last_report_id": str(s.last_report_id) if s.last_report_id else None,
            "description": rs.describe(s), "allowed": allowed,
            "branded": has_feature(ctx.db, ctx.ws_id, "branded_reports"),
            "shareable": has_feature(ctx.db, ctx.ws_id, "report_sharing"), "timezone": c.timezone}


def _schedule(ctx: WorkspaceContext, client_id: uuid.UUID) -> ClientReportSchedule | None:
    return ctx.db.execute(select(ClientReportSchedule).where(ClientReportSchedule.client_id == client_id,
                                                             ClientReportSchedule.workspace_id == ctx.ws_id)).scalar_one_or_none()


@router.get("/clients/{client_id}/report-schedule")
def get_schedule(client_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    c = ctx.get_or_404(Client, client_id, "Client")
    return ok(schedule_out(ctx, c, _schedule(ctx, c.id)))


@router.put("/clients/{client_id}/report-schedule")
def put_schedule(client_id: str, body: ScheduleIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    c = ctx.get_or_404(Client, client_id, "Client")
    if body.enabled:
        require_feature(ctx.db, ctx.ws_id, "client_reports", "Scheduled client reports")
        if not body.recipients:
            raise bad_request("RECIPIENTS_REQUIRED", "Add at least one email address to send the report to.")
    day = body.day % 7 if body.frequency == "weekly" else max(1, body.day)
    s = _schedule(ctx, c.id)
    if s is None:
        s = ClientReportSchedule(workspace_id=ctx.ws_id, client_id=c.id, created_by=ctx.user.id)
        ctx.db.add(s)
    s.enabled, s.frequency, s.day = body.enabled, body.frequency, day
    s.recipients = sorted({str(r).lower() for r in body.recipients})
    s.next_run_at = rs.next_run(s.frequency, s.day, c.timezone, datetime.now(timezone.utc)) if s.enabled else None
    s.updated_at = datetime.now(timezone.utc)
    if s.enabled:
        s.last_error = None
    ctx.db.flush()
    audit(ctx.db, ctx.ws_id, ctx.user.id, "report_schedule.updated", "client", c.id,
          f"{'Turned on' if s.enabled else 'Saved'} automatic {s.frequency} reports for {c.name}")
    ctx.db.commit()
    return ok(schedule_out(ctx, c, s), "Report schedule saved.")


@router.post("/clients/{client_id}/report-schedule/test")
def test_schedule(client_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    """Generate the report now and email it ONLY to the signed-in user, so they see what the client gets."""
    ctx.require("manage")
    c = ctx.get_or_404(Client, client_id, "Client")
    require_feature(ctx.db, ctx.ws_id, "client_reports", "Scheduled client reports")
    hit(f"report-schedule-test:{c.id}", 5, 3600)
    s = _schedule(ctx, c.id) or ClientReportSchedule(workspace_id=ctx.ws_id, client_id=c.id, frequency="monthly", day=1,
                                                     created_by=ctx.user.id)
    report = rs.run_schedule(ctx.db, s, test_to=ctx.user.email)
    ctx.db.commit()
    return ok({"report_id": str(report.id), "sent_to": ctx.user.email}, f"Test report sent to {ctx.user.email}.")


# ================================================================ development webhook inbox (A-07)
_INBOX: deque[dict[str, Any]] = deque(maxlen=100)


def _dev_only() -> None:
    if get_settings().app_env != "development":
        raise AppError(404, "NOT_FOUND", "Not found.")


@dev_router.post("/webhook-inbox/{key}")
async def dev_inbox_receive(key: str, request: Request):
    """Local development only: a webhook receiver for testing signed webhooks end to end.

    Point a webhook channel at http://127.0.0.1:8000/api/v1/dev/webhook-inbox/<anything> (that host:port
    must be in SSRF_DEV_ALLOWLIST) and read what arrived with GET /api/v1/dev/webhook-inbox.
    """
    _dev_only()
    raw = await request.body()
    _INBOX.appendleft({
        "key": key[:60],
        "received_at": datetime.now(timezone.utc).isoformat(),
        "headers": {k: v for k, v in request.headers.items() if k.lower().startswith(("x-pulseboard", "content-type", "user-agent"))},
        "body": raw[:20000].decode(errors="replace"),
    })
    return ok({"received": True})


@dev_router.get("/webhook-inbox")
def dev_inbox_list(key: str | None = None):
    _dev_only()
    return ok([m for m in _INBOX if key is None or m["key"] == key])
