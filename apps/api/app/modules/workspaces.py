"""Workspaces, members, roles, client-scoped access, invitations, usage and audit log."""
from __future__ import annotations

import re
import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query, Request
from pydantic import EmailStr, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import WorkspaceContext, get_current_user, get_current_user_unverified, get_workspace_context
from app.core.exceptions import AppError, bad_request, conflict, forbidden, not_found, ok
from app.core.permissions import ROLE_RANK, ROLES, can_assign_role
from app.core.ratelimit import limit
from app.core.security import hash_token, new_token
from app.models import (
    AuditLog,
    Client,
    MemberClientAccess,
    NotificationChannel,
    Subscription,
    User,
    Workspace,
    WorkspaceInvitation,
    WorkspaceMember,
)
from app.modules.common import Schema, audit, iso, paginate, sid
from app.services.entitlements import entitlements, require_capacity, require_feature, usage
from app.services.mailer import send_email, simple_html

router = APIRouter(tags=["workspaces"])


class WorkspaceIn(Schema):
    name: str = Field(min_length=2, max_length=120)
    timezone: str = Field(default="UTC", max_length=64)


class WorkspacePatch(Schema):
    name: str | None = Field(default=None, min_length=2, max_length=120)
    timezone: str | None = Field(default=None, max_length=64)
    brand_color: str | None = Field(default=None, pattern=r"^#[0-9a-fA-F]{6}$")
    logo_url: str | None = Field(default=None, max_length=500)
    retain_response_bodies: bool | None = None


class InviteIn(Schema):
    email: EmailStr
    role: str = Field(pattern="^(admin|member|viewer)$")


class MemberPatch(Schema):
    role: str | None = Field(default=None, pattern="^(owner|admin|member|viewer)$")
    all_clients: bool | None = None
    client_ids: list[uuid.UUID] | None = None


def ws_out(ws: Workspace, role: str | None = None) -> dict:
    return {
        "id": str(ws.id),
        "name": ws.name,
        "slug": ws.slug,
        "timezone": ws.timezone,
        "brand_color": ws.brand_color,
        "logo_url": ws.logo_url,
        "retain_response_bodies": ws.retain_response_bodies,
        "created_at": iso(ws.created_at),
        "role": role,
    }


def _slugify(db: Session, name: str) -> str:
    base = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60] or "workspace"
    slug = base
    while db.execute(select(Workspace.id).where(Workspace.slug == slug)).first():
        slug = f"{base}-{uuid.uuid4().hex[:5]}"
    return slug


def _validate_tz(tz: str) -> None:
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

    try:
        ZoneInfo(tz)
    except (ZoneInfoNotFoundError, ValueError):
        raise bad_request("INVALID_TIMEZONE", "Unknown time zone.")


@router.get("/workspaces")
def list_workspaces(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.execute(
        select(Workspace, WorkspaceMember.role)
        .join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
        .where(WorkspaceMember.user_id == user.id, Workspace.deleted_at.is_(None))
        .order_by(Workspace.created_at)
    ).all()
    return ok([ws_out(w, r) for w, r in rows])


@router.post("/workspaces", status_code=201)
def create_workspace(body: WorkspaceIn, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    _validate_tz(body.timezone)
    # Workspace capacity is governed by the plan of the workspaces this user owns.
    owned = list(
        db.execute(
            select(WorkspaceMember.workspace_id)
            .join(Workspace, Workspace.id == WorkspaceMember.workspace_id)
            .where(WorkspaceMember.user_id == user.id, WorkspaceMember.role == "owner", Workspace.deleted_at.is_(None))
        ).scalars()
    )
    if owned:
        allowed = max(entitlements(db, w)["limits"]["workspaces"] for w in owned)
        if len(owned) >= allowed:
            raise AppError(
                402,
                "WORKSPACES_LIMIT_REACHED",
                f"Your plan allows {allowed} workspace{'' if allowed == 1 else 's'}. Upgrade to Agency Pro for more.",
                {"limit": allowed, "current": len(owned)},
            )
    ws = Workspace(name=body.name, slug=_slugify(db, body.name), timezone=body.timezone, created_by=user.id)
    db.add(ws)
    db.flush()
    db.add(WorkspaceMember(workspace_id=ws.id, user_id=user.id, role="owner"))
    db.add(Subscription(workspace_id=ws.id, plan_code="free", status="active"))
    db.add(
        NotificationChannel(
            workspace_id=ws.id,
            kind="email",
            name="Owner email",
            config={"recipients": [user.email]},
            events=["incident.opened", "incident.resolved"],
            is_default=True,
        )
    )
    user.last_workspace_id = ws.id
    audit(db, ws.id, user.id, "workspace.created", "workspace", ws.id, f"Created workspace {ws.name}")
    db.commit()
    return ok(ws_out(ws, "owner"), "Workspace created.")


@router.get("/workspaces/{workspace_id}")
def get_workspace(workspace_id: uuid.UUID, user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    m = db.execute(
        select(WorkspaceMember).where(WorkspaceMember.workspace_id == workspace_id, WorkspaceMember.user_id == user.id)
    ).scalar_one_or_none()
    if not m:
        raise not_found("Workspace")
    ws = db.get(Workspace, workspace_id)
    if ws is None or ws.deleted_at is not None:
        raise not_found("Workspace")
    user.last_workspace_id = ws.id
    db.commit()
    ent = entitlements(db, ws.id)
    return ok({**ws_out(ws, m.role), "plan": ent["plan"], "plan_name": ent["name"], "member_id": str(m.id), "all_clients": m.all_clients})


@router.patch("/workspaces/{workspace_id}")
def patch_workspace(workspace_id: uuid.UUID, body: WorkspacePatch, ctx: WorkspaceContext = Depends(get_workspace_context)):
    if ctx.ws_id != workspace_id:
        raise not_found("Workspace")
    ctx.require("workspace.settings")
    ws = ctx.workspace
    data = body.model_dump(exclude_unset=True)
    if "timezone" in data and data["timezone"]:
        _validate_tz(data["timezone"])
    if ("brand_color" in data or "logo_url" in data) and (data.get("brand_color") or data.get("logo_url")):
        require_feature(ctx.db, ws.id, "branded_reports", "Branded reports")
    for k, v in data.items():
        if v is not None or k in ("brand_color", "logo_url"):
            setattr(ws, k, v)
    audit(ctx.db, ws.id, ctx.user.id, "workspace.updated", "workspace", ws.id, "Updated workspace settings", data)
    ctx.db.commit()
    return ok(ws_out(ws, ctx.role), "Workspace updated.")


@router.get("/workspaces/{workspace_id}/usage")
def get_usage(workspace_id: uuid.UUID, ctx: WorkspaceContext = Depends(get_workspace_context)):
    if ctx.ws_id != workspace_id:
        raise not_found("Workspace")
    return ok({**entitlements(ctx.db, ctx.ws_id), "usage": usage(ctx.db, ctx.ws_id)})


# ---------------------------------------------------------------- members
def _member_out(db: Session, m: WorkspaceMember) -> dict:
    client_ids = [
        str(c) for c in db.execute(select(MemberClientAccess.client_id).where(MemberClientAccess.member_id == m.id)).scalars()
    ]
    return {
        "id": str(m.id),
        "user_id": str(m.user_id),
        "email": m.user.email,
        "full_name": m.user.full_name,
        "role": m.role,
        "all_clients": m.all_clients,
        "client_ids": client_ids,
        "joined_at": iso(m.created_at),
    }


@router.get("/workspaces/{workspace_id}/members")
def list_members(workspace_id: uuid.UUID, ctx: WorkspaceContext = Depends(get_workspace_context)):
    if ctx.ws_id != workspace_id:
        raise not_found("Workspace")
    rows = ctx.db.execute(
        select(WorkspaceMember).where(WorkspaceMember.workspace_id == ctx.ws_id).order_by(WorkspaceMember.created_at)
    ).scalars()
    invitations = []
    if ctx.can("members.manage"):
        invitations = [
            {
                "id": str(i.id),
                "email": i.email,
                "role": i.role,
                "expires_at": iso(i.expires_at),
                "created_at": iso(i.created_at),
                "expired": i.expires_at < datetime.now(timezone.utc),
            }
            for i in ctx.db.execute(
                select(WorkspaceInvitation)
                .where(
                    WorkspaceInvitation.workspace_id == ctx.ws_id,
                    WorkspaceInvitation.accepted_at.is_(None),
                    WorkspaceInvitation.revoked_at.is_(None),
                )
                .order_by(WorkspaceInvitation.created_at.desc())
            ).scalars()
        ]
    return ok({"members": [_member_out(ctx.db, m) for m in rows], "invitations": invitations})


@router.patch("/workspaces/{workspace_id}/members/{member_id}")
def patch_member(
    workspace_id: uuid.UUID, member_id: uuid.UUID, body: MemberPatch, ctx: WorkspaceContext = Depends(get_workspace_context)
):
    if ctx.ws_id != workspace_id:
        raise not_found("Workspace")
    ctx.require("members.manage")
    m = ctx.db.get(WorkspaceMember, member_id)
    if not m or m.workspace_id != ctx.ws_id:
        raise not_found("Member")
    if m.user_id == ctx.user.id and body.role and body.role != m.role:
        raise forbidden("You cannot change your own role.")
    if ROLE_RANK[m.role] >= ROLE_RANK[ctx.role] and ctx.role != "owner":
        raise forbidden("You cannot modify a member with an equal or higher role.")
    if body.role and body.role != m.role:
        if not can_assign_role(ctx.role, body.role):
            raise forbidden("You cannot grant this role.")
        if m.role == "owner":
            owners = ctx.db.execute(
                select(func.count()).select_from(WorkspaceMember).where(
                    WorkspaceMember.workspace_id == ctx.ws_id, WorkspaceMember.role == "owner"
                )
            ).scalar_one()
            if owners <= 1:
                raise conflict("LAST_OWNER", "A workspace must keep at least one owner.")
        m.role = body.role
    if body.all_clients is not None:
        m.all_clients = body.all_clients
    if body.client_ids is not None:
        valid = set(
            ctx.db.execute(
                select(Client.id).where(Client.workspace_id == ctx.ws_id, Client.id.in_(body.client_ids))
            ).scalars()
        )
        ctx.db.execute(delete(MemberClientAccess).where(MemberClientAccess.member_id == m.id))
        for cid in valid:
            ctx.db.add(MemberClientAccess(member_id=m.id, client_id=cid, workspace_id=ctx.ws_id))
    audit(ctx.db, ctx.ws_id, ctx.user.id, "member.updated", "member", m.id, f"Updated {m.user.email}",
          body.model_dump(exclude_unset=True, mode="json"))
    ctx.db.commit()
    return ok(_member_out(ctx.db, m), "Member updated.")


@router.delete("/workspaces/{workspace_id}/members/{member_id}")
def remove_member(workspace_id: uuid.UUID, member_id: uuid.UUID, ctx: WorkspaceContext = Depends(get_workspace_context)):
    if ctx.ws_id != workspace_id:
        raise not_found("Workspace")
    m = ctx.db.get(WorkspaceMember, member_id)
    if not m or m.workspace_id != ctx.ws_id:
        raise not_found("Member")
    leaving_self = m.user_id == ctx.user.id
    if not leaving_self:
        ctx.require("members.manage")
        if ROLE_RANK[m.role] >= ROLE_RANK[ctx.role] and ctx.role != "owner":
            raise forbidden("You cannot remove a member with an equal or higher role.")
    if m.role == "owner":
        owners = ctx.db.execute(
            select(func.count()).select_from(WorkspaceMember).where(
                WorkspaceMember.workspace_id == ctx.ws_id, WorkspaceMember.role == "owner"
            )
        ).scalar_one()
        if owners <= 1:
            raise conflict("LAST_OWNER", "Transfer ownership before removing the last owner.")
    email = m.user.email
    ctx.db.delete(m)
    audit(ctx.db, ctx.ws_id, ctx.user.id, "member.removed", "member", member_id, f"Removed {email}")
    ctx.db.commit()
    return ok(None, "Member removed.")


# ---------------------------------------------------------------- invitations
@router.post("/workspaces/{workspace_id}/invitations", status_code=201)
def invite(workspace_id: uuid.UUID, body: InviteIn, request: Request, ctx: WorkspaceContext = Depends(get_workspace_context)):
    if ctx.ws_id != workspace_id:
        raise not_found("Workspace")
    ctx.require("members.manage")
    limit(request, "invite", 30, 3600)
    if not can_assign_role(ctx.role, body.role):
        raise forbidden("You cannot invite someone with this role.")
    email = body.email.lower()
    existing = ctx.db.execute(
        select(WorkspaceMember).join(User, User.id == WorkspaceMember.user_id).where(
            WorkspaceMember.workspace_id == ctx.ws_id, User.email == email
        )
    ).scalar_one_or_none()
    if existing:
        raise conflict("ALREADY_MEMBER", "This person is already a member of the workspace.")
    # revoke older pending invitations for the same email (doesn't count twice)
    for old in ctx.db.execute(
        select(WorkspaceInvitation).where(
            WorkspaceInvitation.workspace_id == ctx.ws_id,
            WorkspaceInvitation.email == email,
            WorkspaceInvitation.accepted_at.is_(None),
            WorkspaceInvitation.revoked_at.is_(None),
        )
    ).scalars():
        old.revoked_at = datetime.now(timezone.utc)
    ctx.db.flush()
    require_capacity(ctx.db, ctx.ws_id, "team_members")
    token = new_token()
    inv = WorkspaceInvitation(
        workspace_id=ctx.ws_id,
        email=email,
        role=body.role,
        token_hash=hash_token(token),
        invited_by=ctx.user.id,
        expires_at=datetime.now(timezone.utc) + timedelta(days=7),
    )
    ctx.db.add(inv)
    link = f"{get_settings().public_web_url}/invite?token={token}"
    lines = [
        f"{ctx.user.full_name} invited you to join {ctx.workspace.name} as {body.role}.",
        "The invitation expires in 7 days.",
    ]
    send_email(ctx.db, email, f"You're invited to {ctx.workspace.name}", "\n".join(lines) + f"\n\n{link}",
               simple_html("Workspace invitation", lines, ("Accept invitation", link)), category="invite")
    audit(ctx.db, ctx.ws_id, ctx.user.id, "member.invited", "invitation", inv.id, f"Invited {email} as {body.role}")
    ctx.db.commit()
    data = {"id": str(inv.id), "email": email, "role": body.role, "expires_at": iso(inv.expires_at)}
    if get_settings().app_env != "production":
        data["dev_invite_link"] = link  # convenience for local testing only
    return ok(data, f"Invitation sent to {email}.")


@router.delete("/workspaces/{workspace_id}/invitations/{invitation_id}")
def revoke_invitation(workspace_id: uuid.UUID, invitation_id: uuid.UUID, ctx: WorkspaceContext = Depends(get_workspace_context)):
    if ctx.ws_id != workspace_id:
        raise not_found("Workspace")
    ctx.require("members.manage")
    inv = ctx.db.get(WorkspaceInvitation, invitation_id)
    if not inv or inv.workspace_id != ctx.ws_id:
        raise not_found("Invitation")
    inv.revoked_at = datetime.now(timezone.utc)
    audit(ctx.db, ctx.ws_id, ctx.user.id, "member.invitation_revoked", "invitation", inv.id, f"Revoked invite for {inv.email}")
    ctx.db.commit()
    return ok(None, "Invitation revoked.")


def _valid_invitation(db: Session, token: str) -> WorkspaceInvitation:
    inv = db.execute(select(WorkspaceInvitation).where(WorkspaceInvitation.token_hash == hash_token(token))).scalar_one_or_none()
    if not inv or inv.revoked_at or inv.accepted_at or inv.expires_at < datetime.now(timezone.utc):
        raise bad_request("INVALID_INVITATION", "This invitation is invalid, expired or has already been used.")
    return inv


@router.get("/invitations/{token}")
def preview_invitation(token: str, request: Request, db: Session = Depends(get_db)):
    limit(request, "invite-preview", 30, 600)
    inv = _valid_invitation(db, token)
    ws = db.get(Workspace, inv.workspace_id)
    return ok({"workspace_name": ws.name, "email": inv.email, "role": inv.role, "expires_at": iso(inv.expires_at)})


@router.post("/invitations/{token}/accept")
def accept_invitation(token: str, user: User = Depends(get_current_user_unverified), db: Session = Depends(get_db)):
    inv = _valid_invitation(db, token)
    if inv.email.lower() != user.email.lower():
        raise forbidden(f"This invitation was sent to {inv.email}. Sign in with that email to accept it.")
    if user.email_verified_at is None:
        # the invite link was delivered to this address: following it proves ownership (A-18)
        user.email_verified_at = datetime.now(timezone.utc)
    exists = db.execute(
        select(WorkspaceMember).where(WorkspaceMember.workspace_id == inv.workspace_id, WorkspaceMember.user_id == user.id)
    ).scalar_one_or_none()
    if not exists:
        db.add(WorkspaceMember(workspace_id=inv.workspace_id, user_id=user.id, role=inv.role))
    inv.accepted_at = datetime.now(timezone.utc)
    user.last_workspace_id = inv.workspace_id
    audit(db, inv.workspace_id, user.id, "member.joined", "member", user.id, f"{user.email} joined as {inv.role}")
    db.commit()
    return ok({"workspace_id": str(inv.workspace_id)}, "Invitation accepted.")


# ---------------------------------------------------------------- audit
@router.get("/workspaces/{workspace_id}/audit-logs")
def audit_logs(
    workspace_id: uuid.UUID,
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    ctx: WorkspaceContext = Depends(get_workspace_context),
):
    if ctx.ws_id != workspace_id:
        raise not_found("Workspace")
    ctx.require("audit.read")
    require_feature(ctx.db, ctx.ws_id, "audit_logs", "Audit logs")
    stmt = select(AuditLog).where(AuditLog.workspace_id == ctx.ws_id).order_by(AuditLog.created_at.desc())
    rows, meta = paginate(ctx.db, stmt, page, page_size)
    users = {u.id: u for u in ctx.db.execute(select(User).where(User.id.in_({r.user_id for r in rows if r.user_id}))).scalars()}
    return ok(
        [
            {
                "id": str(r.id),
                "action": r.action,
                "summary": r.summary,
                "target_type": r.target_type,
                "target_id": r.target_id,
                "user": users[r.user_id].email if r.user_id in users else None,
                "created_at": iso(r.created_at),
            }
            for r in rows
        ],
        meta=meta,
    )


_ = (ROLES, sid)
