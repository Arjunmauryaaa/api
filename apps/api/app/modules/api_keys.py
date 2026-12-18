"""Workspace API keys (Settings → API keys). Keys are hashed; the full key is shown exactly once."""
from __future__ import annotations

import secrets
import uuid
from datetime import datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, Request
from pydantic import Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.deps import WorkspaceContext, get_workspace_context
from app.core.exceptions import AppError, bad_request, ok
from app.core.ratelimit import client_ip, hit
from app.core.security import hash_token
from app.models import ApiKey, Project, Workspace
from app.modules.common import Schema, audit, iso

router = APIRouter(tags=["api-keys"])
KEY_PREFIX = "pbk_"
SCOPES = ("checks:run",)
MAX_ACTIVE_KEYS = 20


class ApiKeyIn(Schema):
    name: str = Field(min_length=1, max_length=120)
    scopes: list[Literal["checks:run"]] = Field(default_factory=lambda: ["checks:run"], min_length=1)
    project_id: uuid.UUID | None = None  # optional: restrict the key to one project


def key_out(k: ApiKey, project_name: str | None = None) -> dict:
    return {
        "id": str(k.id),
        "name": k.name,
        "prefix": k.prefix,
        "scopes": k.scopes,
        "project_id": str(k.project_id) if k.project_id else None,
        "project_name": project_name,
        "created_at": iso(k.created_at),
        "last_used_at": iso(k.last_used_at),
        "revoked_at": iso(k.revoked_at),
        "active": k.revoked_at is None,
    }


@router.get("/api-keys")
def list_keys(ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("workspace.settings")
    keys = list(ctx.db.execute(
        select(ApiKey).where(ApiKey.workspace_id == ctx.ws_id).order_by(ApiKey.revoked_at.is_not(None), ApiKey.created_at.desc())
    ).scalars())
    pids = {k.project_id for k in keys if k.project_id}
    names = dict(ctx.db.execute(select(Project.id, Project.name).where(Project.id.in_(pids))).all()) if pids else {}
    return ok([key_out(k, names.get(k.project_id)) for k in keys])


@router.post("/api-keys", status_code=201)
def create_key(body: ApiKeyIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("workspace.settings")
    hit(f"api-key-create:{ctx.ws_id}", 20, 3600)
    active = ctx.db.execute(
        select(func.count()).select_from(ApiKey).where(ApiKey.workspace_id == ctx.ws_id, ApiKey.revoked_at.is_(None))
    ).scalar_one()
    if active >= MAX_ACTIVE_KEYS:
        raise bad_request("TOO_MANY_KEYS", f"A workspace can have {MAX_ACTIVE_KEYS} active keys. Revoke one you no longer use.")
    project_name = None
    if body.project_id:
        project_name = ctx.get_or_404(Project, body.project_id, "Project").name
    raw = KEY_PREFIX + secrets.token_urlsafe(30)
    k = ApiKey(workspace_id=ctx.ws_id, name=body.name, prefix=raw[:12], key_hash=hash_token(raw),
               scopes=sorted(set(body.scopes)), project_id=body.project_id, created_by=ctx.user.id)
    ctx.db.add(k)
    ctx.db.flush()
    audit(ctx.db, ctx.ws_id, ctx.user.id, "api_key.created", "api_key", k.id, f"Created API key {k.name} ({k.prefix}…)")
    ctx.db.commit()
    out = key_out(k, project_name)
    out["key"] = raw  # shown once; only the hash is stored
    return ok(out, "API key created. Copy it now: it won't be shown again.")


@router.delete("/api-keys/{key_id}")
def revoke_key(key_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("workspace.settings")
    k = ctx.get_or_404(ApiKey, key_id, "API key")
    if k.revoked_at is None:
        k.revoked_at = datetime.now(timezone.utc)
        audit(ctx.db, ctx.ws_id, ctx.user.id, "api_key.revoked", "api_key", k.id, f"Revoked API key {k.name} ({k.prefix}…)")
        ctx.db.commit()
    return ok(key_out(k), "API key revoked. Anything using it stops working right away.")


# ---------------------------------------------------------------- authentication for key-based routes
class KeyContext:
    def __init__(self, key: ApiKey, workspace: Workspace, db: Session):
        self.key, self.workspace, self.db = key, workspace, db

    @property
    def ws_id(self) -> uuid.UUID:
        return self.workspace.id


def _bad_key() -> AppError:
    return AppError(401, "INVALID_API_KEY", "This API key is missing, wrong or revoked. Create one in Settings → API keys.")


def api_key_auth(scope: str):
    def dep(request: Request, db: Session = Depends(get_db)) -> KeyContext:
        hit(f"api-key-auth:{client_ip(request)}", 60, 60)  # slows down key guessing
        raw = request.headers.get("x-api-key") or ""
        auth = request.headers.get("authorization", "")
        if not raw and auth.lower().startswith("bearer "):
            raw = auth[7:].strip()
        if not raw.startswith(KEY_PREFIX) or len(raw) > 100:
            raise _bad_key()
        k = db.execute(select(ApiKey).where(ApiKey.key_hash == hash_token(raw))).scalar_one_or_none()
        if k is None or k.revoked_at is not None:
            raise _bad_key()
        if scope not in (k.scopes or []):
            raise AppError(403, "MISSING_SCOPE", f"This API key doesn't have the {scope} permission.")
        ws = db.get(Workspace, k.workspace_id)
        if ws is None:
            raise _bad_key()
        k.last_used_at = datetime.now(timezone.utc)
        db.commit()
        return KeyContext(k, ws, db)

    return dep
