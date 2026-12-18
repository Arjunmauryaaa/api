"""Request dependencies: current user, workspace context and authorisation.

All tenant data access goes through `WorkspaceContext`, which is resolved from the
`X-Workspace-Id` header and verified against workspace_members on every request.
"""
from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone

from fastapi import Depends, Header, Request
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.exceptions import AppError, forbidden, not_found
from app.core.permissions import role_allows
from app.core.security import decode_session_jwt
from app.models import Client, MemberClientAccess, User, UserSession, Workspace, WorkspaceMember


def _unauth() -> AppError:
    return AppError(401, "UNAUTHENTICATED", "Please sign in to continue.")


def get_optional_user(request: Request, db: Session = Depends(get_db)) -> User | None:
    token = request.cookies.get(get_settings().session_cookie_name)
    if not token:
        auth = request.headers.get("authorization", "")
        if auth.lower().startswith("bearer "):
            token = auth[7:]
    if not token:
        return None
    claims = decode_session_jwt(token)
    if not claims:
        return None
    try:
        sid = uuid.UUID(claims["sid"])
        uid = uuid.UUID(claims["sub"])
    except (KeyError, ValueError):
        return None
    sess = db.get(UserSession, sid)
    now = datetime.now(timezone.utc)
    if not sess or sess.user_id != uid or sess.revoked_at is not None or sess.expires_at < now:
        return None
    user = db.get(User, uid)
    if user is None or user.deleted_at is not None:
        return None
    request.state.session_id = sid
    return user


def get_current_user_unverified(user: User | None = Depends(get_optional_user)) -> User:
    if not user:
        raise _unauth()
    return user


def get_current_user(user: User = Depends(get_current_user_unverified)) -> User:
    if get_settings().require_email_verification and user.email_verified_at is None:
        raise AppError(403, "EMAIL_NOT_VERIFIED", "Please verify your email address to continue.")
    return user


@dataclass
class WorkspaceContext:
    user: User
    workspace: Workspace
    member: WorkspaceMember
    db: Session
    _visible: set[uuid.UUID] | None = field(default=None, init=False)
    _visible_loaded: bool = field(default=False, init=False)

    @property
    def role(self) -> str:
        return self.member.role

    @property
    def ws_id(self) -> uuid.UUID:
        return self.workspace.id

    def require(self, permission: str) -> None:
        if not role_allows(self.role, permission):
            raise forbidden()

    def can(self, permission: str) -> bool:
        return role_allows(self.role, permission)

    @property
    def restricted(self) -> bool:
        return self.role in ("member", "viewer") and not self.member.all_clients

    def visible_client_ids(self) -> set[uuid.UUID] | None:
        """None = all clients in the workspace. Otherwise the set of assigned client ids."""
        if not self.restricted:
            return None
        if not self._visible_loaded:
            rows = self.db.execute(
                select(MemberClientAccess.client_id).where(MemberClientAccess.member_id == self.member.id)
            ).scalars()
            self._visible = set(rows)
            self._visible_loaded = True
        return self._visible

    def scope(self, stmt, model):
        """Apply workspace + client-visibility filters to a select() over a tenant model."""
        stmt = stmt.where(model.workspace_id == self.ws_id)
        visible = self.visible_client_ids()
        if visible is not None:
            col = model.id if model is Client else getattr(model, "client_id", None)
            if col is not None:
                stmt = stmt.where(col.in_(visible or [uuid.UUID(int=0)]))
        return stmt

    def get_or_404(self, model, obj_id, what: str):
        """Fetch a tenant record by id, enforcing workspace isolation and client visibility."""
        try:
            oid = obj_id if isinstance(obj_id, uuid.UUID) else uuid.UUID(str(obj_id))
        except ValueError:
            raise not_found(what)
        obj = self.db.get(model, oid)
        if obj is None or obj.workspace_id != self.ws_id or getattr(obj, "deleted_at", None) is not None:
            raise not_found(what)
        visible = self.visible_client_ids()
        if visible is not None:
            cid = obj.id if model is Client else getattr(obj, "client_id", None)
            if cid is not None and cid not in visible:
                raise not_found(what)
        return obj


def get_workspace_context(
    x_workspace_id: str | None = Header(default=None, alias="X-Workspace-Id"),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> WorkspaceContext:
    if not x_workspace_id:
        raise AppError(400, "WORKSPACE_REQUIRED", "Select a workspace first.")
    try:
        wid = uuid.UUID(x_workspace_id)
    except ValueError:
        raise not_found("Workspace")
    member = db.execute(
        select(WorkspaceMember).where(WorkspaceMember.workspace_id == wid, WorkspaceMember.user_id == user.id)
    ).scalar_one_or_none()
    if member is None:
        # Same response whether the workspace exists or not: no tenant enumeration.
        raise not_found("Workspace")
    ws = db.get(Workspace, wid)
    if ws is None or ws.deleted_at is not None:
        raise not_found("Workspace")
    return WorkspaceContext(user=user, workspace=ws, member=member, db=db)
