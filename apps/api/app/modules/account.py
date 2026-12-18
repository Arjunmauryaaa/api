"""Account security and data rights: TOTP two-factor auth, sessions, data export, deletion.

Deletion is soft first (hidden and signed out immediately, subscriptions canceled), then the
worker purges the rows for good after ACCOUNT_PURGE_DAYS (default 7).
"""
from __future__ import annotations

import json
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, Request, Response
from pydantic import Field
from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import WorkspaceContext, get_current_user_unverified, get_workspace_context
from app.core.exceptions import AppError, bad_request, conflict, forbidden, not_found, ok
from app.core.ratelimit import hit, limit
from app.core.security import decrypt_json, encrypt_json, verify_password
from app.core import totp
from app.models import (
    AuditLog,
    Client,
    Incident,
    Invoice,
    Monitor,
    MonitorAssertion,
    MonitorResult,
    NotificationChannel,
    Project,
    Report,
    ReportShare,
    Subscription,
    User,
    UserRecoveryCode,
    UserSession,
    Workspace,
    WorkspaceInvitation,
    WorkspaceMember,
)
from app.modules.common import Schema, audit, iso
from app.services.mailer import send_email, simple_html
from app.services.payments.events import cancel_subscription_now

router = APIRouter(prefix="/account", tags=["account"])

TOTP_ATTEMPTS = 5  # per user per 5 minutes


class PasswordIn(Schema):
    password: str = Field(min_length=1, max_length=128)


class CodeIn(Schema):
    code: str = Field(min_length=6, max_length=20)


class PasswordCodeIn(Schema):
    password: str = Field(min_length=1, max_length=128)
    code: str = Field(min_length=6, max_length=20)


class DeleteAccountIn(Schema):
    password: str = Field(min_length=1, max_length=128)
    code: str | None = Field(default=None, max_length=20)
    confirm: str = Field(max_length=40)


class DeleteWorkspaceIn(Schema):
    password: str = Field(min_length=1, max_length=128)
    code: str | None = Field(default=None, max_length=20)
    confirm_name: str = Field(max_length=120)


# ---------------------------------------------------------------- 2FA helpers
def _secret(user: User) -> str | None:
    if not user.totp_secret_encrypted:
        return None
    try:
        return str(decrypt_json(user.totp_secret_encrypted)["secret"])
    except (ValueError, KeyError):
        return None


def check_second_factor(db: Session, user: User, code: str | None) -> bool:
    """Verify a TOTP code (or an unused recovery code) for a user with 2FA enabled.

    Rate-limited per user; an accepted TOTP step can't be reused, a recovery code is burned.
    Does not commit.
    """
    hit(f"totp-user:{user.id}", TOTP_ATTEMPTS, 300)
    code = (code or "").strip()
    secret = _secret(user)
    digits = code.replace(" ", "")
    if secret and digits.isdigit():
        step = totp.verify(secret, digits, last_step=user.totp_last_step)
        if step is not None:
            user.totp_last_step = step
            return True
        return False
    if len(totp.normalize_recovery_code(code)) == 10:
        row = db.execute(
            select(UserRecoveryCode).where(
                UserRecoveryCode.user_id == user.id,
                UserRecoveryCode.code_hash == totp.hash_recovery_code(code),
                UserRecoveryCode.used_at.is_(None),
            )
        ).scalar_one_or_none()
        if row:
            row.used_at = datetime.now(timezone.utc)
            return True
    return False


def _require_password(user: User, password: str) -> None:
    if not verify_password(password, user.password_hash):
        raise AppError(400, "INVALID_PASSWORD", "That password is incorrect.")


def _require_2fa_if_enabled(db: Session, user: User, code: str | None) -> None:
    if user.totp_enabled_at is None:
        return
    if not code:
        raise AppError(400, "CODE_REQUIRED", "Enter the 6-digit code from your authenticator app.")
    if not check_second_factor(db, user, code):
        db.commit()  # keep the consumed step / attempt state
        raise AppError(400, "INVALID_CODE", "That code didn't work. Check your authenticator app and try again.")


def _new_recovery_codes(db: Session, user: User) -> list[str]:
    db.query(UserRecoveryCode).filter(UserRecoveryCode.user_id == user.id).delete()
    codes = totp.new_recovery_codes(10)
    for c in codes:
        db.add(UserRecoveryCode(user_id=user.id, code_hash=totp.hash_recovery_code(c)))
    return codes


def _remaining_codes(db: Session, user: User) -> int:
    return int(
        db.execute(
            select(func.count()).select_from(UserRecoveryCode).where(UserRecoveryCode.user_id == user.id, UserRecoveryCode.used_at.is_(None))
        ).scalar_one()
    )


# ---------------------------------------------------------------- overview
@router.get("/security")
def security(request: Request, user: User = Depends(get_current_user_unverified), db: Session = Depends(get_db)):
    return ok(
        {
            "two_factor_enabled": user.totp_enabled_at is not None,
            "two_factor_enabled_at": iso(user.totp_enabled_at),
            "recovery_codes_remaining": _remaining_codes(db, user) if user.totp_enabled_at else 0,
        }
    )


# ---------------------------------------------------------------- 2FA
@router.post("/2fa/setup")
def twofa_setup(body: PasswordIn, request: Request, user: User = Depends(get_current_user_unverified), db: Session = Depends(get_db)):
    """Start 2FA setup: returns a new secret + otpauth:// URI (rendered as a QR code by the browser)."""
    limit(request, "2fa-setup", 10, 600)
    if user.totp_enabled_at:
        raise conflict("TWO_FACTOR_ALREADY_ON", "Two-factor authentication is already on.")
    _require_password(user, body.password)
    secret = totp.generate_secret()
    user.totp_secret_encrypted = encrypt_json({"secret": secret})
    user.totp_last_step = None
    db.commit()
    return ok({"secret": secret, "otpauth_uri": totp.provisioning_uri(secret, user.email, get_settings().app_name)})


@router.post("/2fa/enable")
def twofa_enable(body: CodeIn, request: Request, user: User = Depends(get_current_user_unverified), db: Session = Depends(get_db)):
    limit(request, "2fa-enable", 10, 300)
    if user.totp_enabled_at:
        raise conflict("TWO_FACTOR_ALREADY_ON", "Two-factor authentication is already on.")
    secret = _secret(user)
    if not secret:
        raise bad_request("SETUP_NOT_STARTED", "Start the setup again.")
    hit(f"totp-user:{user.id}", TOTP_ATTEMPTS, 300)
    step = totp.verify(secret, body.code)
    if step is None:
        raise AppError(400, "INVALID_CODE", "That code didn't work. Make sure your phone's clock is set automatically and try the newest code.")
    user.totp_enabled_at = datetime.now(timezone.utc)
    user.totp_last_step = step
    codes = _new_recovery_codes(db, user)
    audit(db, None, user.id, "user.2fa_enabled", "user", user.id, "Two-factor authentication turned on")
    _notify(db, user, "Two-factor authentication is on",
            ["Two-factor authentication was turned on for your account.", "If this wasn't you, reset your password now and contact support."])
    db.commit()
    return ok({"recovery_codes": codes}, "Two-factor authentication is on.")


@router.post("/2fa/disable")
def twofa_disable(body: PasswordCodeIn, request: Request, user: User = Depends(get_current_user_unverified), db: Session = Depends(get_db)):
    limit(request, "2fa-disable", 10, 600)
    if not user.totp_enabled_at:
        raise bad_request("TWO_FACTOR_OFF", "Two-factor authentication is already off.")
    _require_password(user, body.password)
    _require_2fa_if_enabled(db, user, body.code)
    user.totp_enabled_at = None
    user.totp_secret_encrypted = None
    user.totp_last_step = None
    db.query(UserRecoveryCode).filter(UserRecoveryCode.user_id == user.id).delete()
    audit(db, None, user.id, "user.2fa_disabled", "user", user.id, "Two-factor authentication turned off")
    _notify(db, user, "Two-factor authentication was turned off",
            ["Two-factor authentication was turned off for your account.", "If this wasn't you, reset your password now and contact support."])
    db.commit()
    return ok({"two_factor_enabled": False}, "Two-factor authentication is off.")


@router.post("/2fa/recovery-codes")
def twofa_new_codes(body: PasswordCodeIn, request: Request, user: User = Depends(get_current_user_unverified), db: Session = Depends(get_db)):
    limit(request, "2fa-codes", 10, 600)
    if not user.totp_enabled_at:
        raise bad_request("TWO_FACTOR_OFF", "Turn on two-factor authentication first.")
    _require_password(user, body.password)
    _require_2fa_if_enabled(db, user, body.code)
    codes = _new_recovery_codes(db, user)
    db.commit()
    return ok({"recovery_codes": codes}, "New recovery codes created. The old ones no longer work.")


def _notify(db: Session, user: User, subject: str, lines: list[str]) -> None:
    s = get_settings()
    send_email(db, user.email, f"{subject} · {s.app_name}", "\n".join(lines), simple_html(subject, lines), category="auth")


# ---------------------------------------------------------------- sessions
def _device(ua: str | None) -> str:
    u = (ua or "").lower()
    browser = next((n for k, n in (("edg/", "Edge"), ("opr/", "Opera"), ("chrome", "Chrome"), ("firefox", "Firefox"), ("safari", "Safari")) if k in u), "Browser")
    os_ = next((n for k, n in (("windows", "Windows"), ("iphone", "iPhone"), ("ipad", "iPad"), ("android", "Android"), ("mac os", "macOS"), ("linux", "Linux")) if k in u), "")
    if not u:
        return "Unknown device"
    return f"{browser} on {os_}" if os_ else browser


@router.get("/sessions")
def sessions(request: Request, user: User = Depends(get_current_user_unverified), db: Session = Depends(get_db)):
    now = datetime.now(timezone.utc)
    current = getattr(request.state, "session_id", None)
    rows = db.execute(
        select(UserSession)
        .where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None), UserSession.expires_at > now)
        .order_by(UserSession.created_at.desc())
    ).scalars()
    return ok(
        [
            {"id": str(r.id), "device": _device(r.user_agent), "ip": r.ip, "created_at": iso(r.created_at),
             "expires_at": iso(r.expires_at), "current": r.id == current}
            for r in rows
        ]
    )


@router.delete("/sessions/{session_id}")
def revoke_session(session_id: uuid.UUID, request: Request, user: User = Depends(get_current_user_unverified), db: Session = Depends(get_db)):
    sess = db.get(UserSession, session_id)
    if sess is None or sess.user_id != user.id:
        raise not_found("Session")
    if sess.id == getattr(request.state, "session_id", None):
        raise bad_request("CURRENT_SESSION", "Use Sign out to end this session.")
    sess.revoked_at = datetime.now(timezone.utc)
    db.commit()
    return ok(None, "Session signed out.")


@router.post("/sessions/revoke-others")
def revoke_others(request: Request, user: User = Depends(get_current_user_unverified), db: Session = Depends(get_db)):
    current = getattr(request.state, "session_id", None)
    res = db.execute(
        update(UserSession)
        .where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None), UserSession.id != current)
        .values(revoked_at=datetime.now(timezone.utc))
    )
    audit(db, None, user.id, "user.sessions_revoked", "user", user.id, "Signed out other sessions")
    db.commit()
    n = res.rowcount or 0
    return ok({"revoked": n}, f"Signed out {n} other session{'s' if n != 1 else ''}.")


# ---------------------------------------------------------------- export
_SENSITIVE = ("authorization", "cookie", "token", "secret", "key", "password", "signature", "session", "auth")


def _safe_headers(headers: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    out = []
    for h in headers or []:
        name = str(h.get("name") or h.get("key") or "")
        sensitive = any(m in name.lower() for m in _SENSITIVE)
        out.append({"name": name, "value": "[redacted]" if sensitive else h.get("value")})
    return out


@router.get("/export")
def export_workspace(ctx: WorkspaceContext = Depends(get_workspace_context)):
    """JSON export of the workspace's data. Owner only. Credentials and secrets are never included."""
    if ctx.role != "owner":
        raise forbidden("Only workspace owners can export workspace data.")
    db, ws = ctx.db, ctx.workspace
    hit(f"export:{ws.id}", 10, 3600)

    def rows(model, *order):
        return list(db.execute(select(model).where(model.workspace_id == ws.id).order_by(*order)).scalars())

    clients = [c for c in rows(Client, Client.created_at) if c.deleted_at is None]
    projects = [p for p in rows(Project, Project.created_at) if p.deleted_at is None]
    monitors = rows(Monitor, Monitor.created_at)
    assertions: dict[uuid.UUID, list[dict[str, Any]]] = {}
    for a in rows(MonitorAssertion, MonitorAssertion.position):
        assertions.setdefault(a.monitor_id, []).append({"source": a.source, "path": a.path, "operator": a.operator, "expected": a.expected, "enabled": a.enabled})
    summary = {
        r.monitor_id: r
        for r in db.execute(
            select(
                MonitorResult.monitor_id,
                func.count().label("checks"),
                func.count().filter(MonitorResult.outcome == "up").label("up"),
                func.count().filter(MonitorResult.outcome == "degraded").label("degraded"),
                func.count().filter(MonitorResult.outcome == "down").label("down"),
                func.avg(MonitorResult.latency_ms).label("avg_latency_ms"),
                func.min(MonitorResult.checked_at).label("first"),
                func.max(MonitorResult.checked_at).label("last"),
            )
            .where(MonitorResult.workspace_id == ws.id)
            .group_by(MonitorResult.monitor_id)
        ).all()
    }
    members = db.execute(
        select(WorkspaceMember, User).join(User, User.id == WorkspaceMember.user_id).where(WorkspaceMember.workspace_id == ws.id)
    ).all()
    sub = db.execute(select(Subscription).where(Subscription.workspace_id == ws.id)).scalar_one_or_none()

    def mon(m: Monitor) -> dict[str, Any]:
        s = summary.get(m.id)
        return {
            "id": str(m.id), "name": m.name, "kind": m.kind, "client_id": str(m.client_id), "project_id": str(m.project_id),
            "url": m.url, "method": m.method, "headers": _safe_headers(m.headers), "query_params": m.query_params,
            "has_request_body": bool(m.body), "auth_type": m.auth_type, "auth_credentials": "not exported",
            "timeout_ms": m.timeout_ms, "interval_seconds": m.interval_seconds, "expected_statuses": m.expected_statuses,
            "expected_content_type": m.expected_content_type, "max_response_ms": m.max_response_ms, "json_schema": m.json_schema,
            "assertions": assertions.get(m.id, []), "status": m.status, "is_paused": m.is_paused,
            "archived_at": iso(m.archived_at), "created_at": iso(m.created_at),
            "results_summary": {
                "checks": s.checks, "up": s.up, "degraded": s.degraded, "down": s.down,
                "avg_latency_ms": round(float(s.avg_latency_ms), 1) if s.avg_latency_ms is not None else None,
                "first_check": iso(s.first), "last_check": iso(s.last),
            } if s else {"checks": 0},
        }

    data = {
        "export_version": 1,
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "exported_by": ctx.user.email,
        "workspace": {"id": str(ws.id), "name": ws.name, "slug": ws.slug, "timezone": ws.timezone, "created_at": iso(ws.created_at),
                      "retain_response_bodies": ws.retain_response_bodies, "brand_color": ws.brand_color, "logo_url": ws.logo_url},
        "members": [{"email": u.email, "name": u.full_name, "role": m.role, "joined_at": iso(m.created_at)} for m, u in members],
        "clients": [{"id": str(c.id), "name": c.name, "website": c.website, "contact_name": c.contact_name, "contact_email": c.contact_email,
                     "notes": c.notes, "timezone": c.timezone, "status": c.status, "created_at": iso(c.created_at)} for c in clients],
        "projects": [{"id": str(p.id), "client_id": str(p.client_id), "name": p.name, "environment": p.environment, "base_url": p.base_url,
                      "description": p.description, "status": p.status, "created_at": iso(p.created_at)} for p in projects],
        "monitors": [mon(m) for m in monitors],
        "incidents": [{"id": str(i.id), "monitor_id": str(i.monitor_id), "title": i.title, "status": i.status, "severity": i.severity,
                       "cause": i.cause, "started_at": iso(i.started_at), "resolved_at": iso(i.resolved_at),
                       "duration_seconds": i.duration_seconds, "failure_count": i.failure_count, "last_failure_reason": i.last_failure_reason,
                       "resolution_note": i.resolution_note} for i in rows(Incident, Incident.started_at)],
        "notification_channels": [{"name": n.name, "kind": n.kind, "events": n.events, "enabled": n.enabled,
                                   "recipients": (n.config or {}).get("recipients") if n.kind == "email" else None,
                                   "secrets": "not exported"} for n in rows(NotificationChannel, NotificationChannel.created_at)],
        "reports": [{"id": str(r.id), "title": r.title, "kind": r.kind, "period_start": iso(r.period_start), "period_end": iso(r.period_end),
                     "status": r.status, "created_at": iso(r.created_at)} for r in rows(Report, Report.created_at)],
        "subscription": {"plan_code": sub.plan_code, "status": sub.status, "billing_cycle": sub.billing_cycle,
                         "current_period_end": iso(sub.current_period_end), "provider": sub.provider} if sub else None,
        "invoices": [{"number": i.number, "plan_code": i.plan_code, "amount": i.amount, "currency": i.currency, "status": i.status,
                      "period_start": iso(i.period_start), "period_end": iso(i.period_end)} for i in rows(Invoice, Invoice.created_at)],
        "audit_log": [{"at": iso(a.created_at), "action": a.action, "summary": a.summary}
                      for a in db.execute(select(AuditLog).where(AuditLog.workspace_id == ws.id).order_by(AuditLog.created_at.desc()).limit(5000)).scalars()],
    }
    audit(db, ws.id, ctx.user.id, "workspace.exported", "workspace", ws.id, "Workspace data exported")
    db.commit()
    name = f"pulseboard-{ws.slug}-{datetime.now(timezone.utc):%Y%m%d}.json"
    return Response(
        content=json.dumps(data, indent=2, default=str),
        media_type="application/json",
        headers={"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store"},
    )


# ---------------------------------------------------------------- deletion
def soft_delete_workspace(db: Session, ws: Workspace, actor_id: uuid.UUID | None, reason: str) -> None:
    """Hide a workspace now, stop its checks, kill public links and cancel billing; purge later. Does not commit."""
    now = datetime.now(timezone.utc)
    if ws.deleted_at is not None:
        return
    cancel_subscription_now(db, ws.id, reason)
    ws.deleted_at = now
    ws.purge_after = now + timedelta(days=get_settings().account_purge_days)
    db.execute(update(Monitor).where(Monitor.workspace_id == ws.id).values(is_paused=True))
    db.execute(update(ReportShare).where(ReportShare.workspace_id == ws.id, ReportShare.revoked_at.is_(None)).values(revoked_at=now))
    db.execute(update(WorkspaceInvitation).where(WorkspaceInvitation.workspace_id == ws.id, WorkspaceInvitation.revoked_at.is_(None))
               .values(revoked_at=now))
    audit(db, ws.id, actor_id, "workspace.deleted", "workspace", ws.id, reason)


def _sole_owned(db: Session, user: User) -> tuple[list[Workspace], list[WorkspaceMember]]:
    """(workspaces the user is the only owner of, other memberships)."""
    mine = db.execute(
        select(WorkspaceMember, Workspace).join(Workspace, Workspace.id == WorkspaceMember.workspace_id)
        .where(WorkspaceMember.user_id == user.id, Workspace.deleted_at.is_(None))
    ).all()
    sole, other = [], []
    for m, ws in mine:
        if m.role == "owner":
            owners = db.execute(
                select(func.count()).select_from(WorkspaceMember).where(WorkspaceMember.workspace_id == ws.id, WorkspaceMember.role == "owner")
            ).scalar_one()
            if owners <= 1:
                sole.append(ws)
                continue
        other.append(m)
    return sole, other


@router.get("/deletion-preview")
def deletion_preview(user: User = Depends(get_current_user_unverified), db: Session = Depends(get_db)):
    sole, other = _sole_owned(db, user)
    return ok(
        {
            "workspaces_deleted": [{"id": str(w.id), "name": w.name} for w in sole],
            "workspaces_left": len(other),
            "purge_days": get_settings().account_purge_days,
            "purge_on": iso(datetime.now(timezone.utc) + timedelta(days=get_settings().account_purge_days)),
            "two_factor_required": user.totp_enabled_at is not None,
        }
    )


@router.post("/delete")
def delete_account(body: DeleteAccountIn, request: Request, response: Response,
                   user: User = Depends(get_current_user_unverified), db: Session = Depends(get_db)):
    limit(request, "account-delete", 5, 600)
    if body.confirm.strip().upper() != "DELETE":
        raise bad_request("CONFIRMATION_REQUIRED", 'Type DELETE to confirm.')
    _require_password(user, body.password)
    _require_2fa_if_enabled(db, user, body.code)
    now = datetime.now(timezone.utc)
    sole, other = _sole_owned(db, user)
    for ws in sole:
        soft_delete_workspace(db, ws, user.id, f"Deleted with the account of {user.email}")
    for m in other:
        db.delete(m)
    user.deleted_at = now
    user.purge_after = now + timedelta(days=get_settings().account_purge_days)
    user.last_workspace_id = None
    db.execute(update(UserSession).where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None)).values(revoked_at=now))
    audit(db, None, user.id, "user.deleted", "user", user.id, f"{user.email} deleted their account")
    _notify(db, user, "Your account is scheduled for deletion",
            [f"Your {get_settings().app_name} account and the workspaces you owned have been closed.",
             f"All data is permanently erased on {user.purge_after:%d %b %Y}. Contact support before then if this was a mistake."])
    db.commit()
    response.delete_cookie(get_settings().session_cookie_name, path="/")
    return ok({"purge_after": iso(user.purge_after)}, "Your account has been deleted.")


@router.post("/workspace/delete")
def delete_workspace(body: DeleteWorkspaceIn, request: Request, ctx: WorkspaceContext = Depends(get_workspace_context)):
    limit(request, "workspace-delete", 5, 600)
    if ctx.role != "owner":
        raise forbidden("Only workspace owners can delete a workspace.")
    if body.confirm_name.strip() != ctx.workspace.name.strip():
        raise bad_request("CONFIRMATION_REQUIRED", "Type the workspace name exactly to confirm.")
    _require_password(ctx.user, body.password)
    _require_2fa_if_enabled(ctx.db, ctx.user, body.code)
    soft_delete_workspace(ctx.db, ctx.workspace, ctx.user.id, f"{ctx.user.email} deleted the workspace")
    if ctx.user.last_workspace_id == ctx.ws_id:
        ctx.user.last_workspace_id = None
    ctx.db.commit()
    return ok({"purge_after": iso(ctx.workspace.purge_after)}, f"{ctx.workspace.name} has been deleted.")


# ---------------------------------------------------------------- purge (worker)
def purge_deleted(db: Session) -> dict[str, int]:
    """Hard-delete soft-deleted workspaces and users whose grace window has passed. Commits."""
    now = datetime.now(timezone.utc)
    ws_ids = list(db.execute(select(Workspace.id).where(Workspace.deleted_at.is_not(None), Workspace.purge_after < now)).scalars())
    if ws_ids:
        db.execute(delete(Workspace).where(Workspace.id.in_(ws_ids)))  # tenant tables cascade
    user_ids = list(db.execute(select(User.id).where(User.deleted_at.is_not(None), User.purge_after < now)).scalars())
    if user_ids:
        # sessions, memberships, recovery codes cascade; rows they authored are set null
        db.execute(delete(User).where(User.id.in_(user_ids)))
    db.commit()
    return {"workspaces": len(ws_ids), "users": len(user_ids)}
