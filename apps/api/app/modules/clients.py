"""Clients and projects (agency hierarchy)."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Query
from pydantic import EmailStr, Field, field_validator
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.deps import WorkspaceContext, get_workspace_context
from app.core.exceptions import bad_request, conflict, ok
from app.models import Client, Incident, Monitor, Project
from app.modules.common import Schema, audit, iso, paginate
from app.services.entitlements import require_capacity

router = APIRouter(tags=["clients"])

ENVIRONMENTS = ("development", "staging", "production", "custom")


def rollup(statuses: list[str]) -> str:
    live = [s for s in statuses if s not in ("paused",)]
    if not statuses:
        return "no_monitors"
    if not live:
        return "paused"
    if "down" in live:
        return "down"
    if "degraded" in live:
        return "degraded"
    if all(s == "pending" for s in live):
        return "pending"
    return "operational"


def _monitor_stats(db: Session, ws_id: uuid.UUID, column, ids: list[uuid.UUID]) -> dict[uuid.UUID, list[str]]:
    out: dict[uuid.UUID, list[str]] = {i: [] for i in ids}
    if not ids:
        return out
    for key, status in db.execute(
        select(column, Monitor.status).where(Monitor.workspace_id == ws_id, Monitor.archived_at.is_(None), column.in_(ids))
    ):
        out.setdefault(key, []).append(status)
    return out


def _validate_url(v: str | None) -> str | None:
    if v in (None, ""):
        return None
    if not v.lower().startswith(("http://", "https://")):
        raise ValueError("URL must start with http:// or https://")
    return v


def _validate_tz(tz: str) -> None:
    from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

    try:
        ZoneInfo(tz)
    except (ZoneInfoNotFoundError, ValueError):
        raise bad_request("INVALID_TIMEZONE", "Unknown time zone.")


# ================================================================ clients
class ClientIn(Schema):
    name: str = Field(min_length=1, max_length=160)
    website: str | None = Field(default=None, max_length=500)
    logo_url: str | None = Field(default=None, max_length=500)
    contact_name: str | None = Field(default=None, max_length=160)
    contact_email: EmailStr | None = None
    notes: str | None = Field(default=None, max_length=5000)
    timezone: str = Field(default="UTC", max_length=64)

    @field_validator("website", "logo_url")
    @classmethod
    def _url(cls, v):
        return _validate_url(v)

    @field_validator("contact_email", mode="before")
    @classmethod
    def _empty_email(cls, v):
        return v or None


class ClientPatch(ClientIn):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    timezone: str | None = Field(default=None, max_length=64)
    status: str | None = Field(default=None, pattern="^(active|archived)$")


def client_out(c: Client, statuses: list[str] | None = None, projects: int = 0, active_incidents: int = 0) -> dict:
    statuses = statuses or []
    return {
        "id": str(c.id),
        "name": c.name,
        "website": c.website,
        "logo_url": c.logo_url,
        "contact_name": c.contact_name,
        "contact_email": c.contact_email,
        "notes": c.notes,
        "timezone": c.timezone,
        "status": c.status,
        "health": rollup(statuses),
        "projects_count": projects,
        "monitors_count": len(statuses),
        "active_incidents": active_incidents,
        "created_at": iso(c.created_at),
    }


def _client_counts(db: Session, ws_id, ids):
    statuses = _monitor_stats(db, ws_id, Monitor.client_id, ids)
    projects = dict(
        db.execute(
            select(Project.client_id, func.count())
            .where(Project.workspace_id == ws_id, Project.deleted_at.is_(None), Project.client_id.in_(ids))
            .group_by(Project.client_id)
        ).all()
    ) if ids else {}
    incidents = dict(
        db.execute(
            select(Incident.client_id, func.count())
            .where(
                Incident.workspace_id == ws_id,
                Incident.client_id.in_(ids),
                Incident.status.in_(("open", "acknowledged", "investigating")),
            )
            .group_by(Incident.client_id)
        ).all()
    ) if ids else {}
    return statuses, projects, incidents


@router.get("/clients")
def list_clients(
    q: str | None = Query(None, max_length=100),
    status: str | None = Query(None, pattern="^(active|archived|all)$"),
    sort: str = Query("name", pattern="^(name|-name|created_at|-created_at)$"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    ctx: WorkspaceContext = Depends(get_workspace_context),
):
    stmt = ctx.scope(select(Client).where(Client.deleted_at.is_(None)), Client)
    if status != "all":
        stmt = stmt.where(Client.status == (status or "active"))
    if q:
        like = f"%{q}%"
        stmt = stmt.where(or_(Client.name.ilike(like), Client.contact_name.ilike(like), Client.website.ilike(like)))
    col = getattr(Client, sort.lstrip("-"))
    stmt = stmt.order_by(col.desc() if sort.startswith("-") else col.asc())
    rows, meta = paginate(ctx.db, stmt, page, page_size)
    ids = [c.id for c in rows]
    statuses, projects, incidents = _client_counts(ctx.db, ctx.ws_id, ids)
    return ok([client_out(c, statuses.get(c.id), projects.get(c.id, 0), incidents.get(c.id, 0)) for c in rows], meta=meta)


@router.post("/clients", status_code=201)
def create_client(body: ClientIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    _validate_tz(body.timezone)
    require_capacity(ctx.db, ctx.ws_id, "clients")
    c = Client(workspace_id=ctx.ws_id, **body.model_dump())
    ctx.db.add(c)
    ctx.db.flush()
    audit(ctx.db, ctx.ws_id, ctx.user.id, "client.created", "client", c.id, f"Created client {c.name}")
    ctx.db.commit()
    return ok(client_out(c), "Client created.")


@router.get("/clients/{client_id}")
def get_client(client_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    c = ctx.get_or_404(Client, client_id, "Client")
    statuses, projects, incidents = _client_counts(ctx.db, ctx.ws_id, [c.id])
    return ok(client_out(c, statuses.get(c.id), projects.get(c.id, 0), incidents.get(c.id, 0)))


@router.patch("/clients/{client_id}")
def patch_client(client_id: str, body: ClientPatch, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    c = ctx.get_or_404(Client, client_id, "Client")
    data = body.model_dump(exclude_unset=True)
    if data.get("timezone"):
        _validate_tz(data["timezone"])
    if data.get("status") == "active" and c.status == "archived":
        require_capacity(ctx.db, ctx.ws_id, "clients", 0)
    for k, v in data.items():
        if k in ("name", "timezone", "status") and v is None:
            continue
        setattr(c, k, v)
    if data.get("status") == "archived":
        # Archiving a client pauses its monitors so they stop consuming checks.
        for m in ctx.db.execute(select(Monitor).where(Monitor.client_id == c.id, Monitor.archived_at.is_(None))).scalars():
            m.is_paused = True
            m.status = "paused"
    audit(ctx.db, ctx.ws_id, ctx.user.id, "client.updated", "client", c.id, f"Updated client {c.name}")
    ctx.db.commit()
    return get_client(str(c.id), ctx)


@router.delete("/clients/{client_id}")
def delete_client(client_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    c = ctx.get_or_404(Client, client_id, "Client")
    active_monitors = ctx.db.execute(
        select(func.count()).select_from(Monitor).where(Monitor.client_id == c.id, Monitor.archived_at.is_(None))
    ).scalar_one()
    if active_monitors:
        raise conflict(
            "CLIENT_HAS_MONITORS",
            f"This client still has {active_monitors} monitor(s). Archive or delete them first, or archive the client.",
        )
    now = datetime.now(timezone.utc)
    c.deleted_at = now
    for p in ctx.db.execute(select(Project).where(Project.client_id == c.id, Project.deleted_at.is_(None))).scalars():
        p.deleted_at = now
    audit(ctx.db, ctx.ws_id, ctx.user.id, "client.deleted", "client", c.id, f"Deleted client {c.name}")
    ctx.db.commit()
    return ok(None, "Client deleted.")


# ================================================================ projects
class ProjectIn(Schema):
    client_id: uuid.UUID
    name: str = Field(min_length=1, max_length=160)
    environment: str = Field(default="production", max_length=32)
    base_url: str | None = Field(default=None, max_length=500)
    description: str | None = Field(default=None, max_length=5000)
    timezone: str = Field(default="UTC", max_length=64)

    @field_validator("base_url")
    @classmethod
    def _url(cls, v):
        return _validate_url(v)

    @field_validator("environment")
    @classmethod
    def _env(cls, v: str):
        v = v.strip().lower()
        if not v or len(v) > 32:
            raise ValueError("Environment is required.")
        return v


class ProjectPatch(Schema):
    client_id: uuid.UUID | None = None
    name: str | None = Field(default=None, min_length=1, max_length=160)
    environment: str | None = Field(default=None, max_length=32)
    base_url: str | None = Field(default=None, max_length=500)
    description: str | None = Field(default=None, max_length=5000)
    timezone: str | None = Field(default=None, max_length=64)
    status: str | None = Field(default=None, pattern="^(active|archived)$")

    @field_validator("base_url")
    @classmethod
    def _url(cls, v):
        return _validate_url(v)


def project_out(p: Project, client_name: str | None = None, statuses: list[str] | None = None, incidents: int = 0) -> dict:
    statuses = statuses or []
    return {
        "id": str(p.id),
        "client_id": str(p.client_id),
        "client_name": client_name,
        "name": p.name,
        "environment": p.environment,
        "base_url": p.base_url,
        "description": p.description,
        "timezone": p.timezone,
        "status": p.status,
        "health": rollup(statuses),
        "monitors_count": len(statuses),
        "active_incidents": incidents,
        "created_at": iso(p.created_at),
    }


@router.get("/projects")
def list_projects(
    client_id: uuid.UUID | None = None,
    environment: str | None = Query(None, max_length=32),
    q: str | None = Query(None, max_length=100),
    status: str | None = Query(None, pattern="^(active|archived|all)$"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    ctx: WorkspaceContext = Depends(get_workspace_context),
):
    stmt = ctx.scope(select(Project).where(Project.deleted_at.is_(None)), Project)
    if status != "all":
        stmt = stmt.where(Project.status == (status or "active"))
    if client_id:
        stmt = stmt.where(Project.client_id == client_id)
    if environment:
        stmt = stmt.where(Project.environment == environment.lower())
    if q:
        stmt = stmt.where(Project.name.ilike(f"%{q}%"))
    stmt = stmt.order_by(Project.name)
    rows, meta = paginate(ctx.db, stmt, page, page_size)
    ids = [p.id for p in rows]
    names = dict(ctx.db.execute(select(Client.id, Client.name).where(Client.id.in_({p.client_id for p in rows}))).all()) if rows else {}
    statuses = _monitor_stats(ctx.db, ctx.ws_id, Monitor.project_id, ids)
    inc = dict(
        ctx.db.execute(
            select(Incident.project_id, func.count())
            .where(Incident.project_id.in_(ids), Incident.status.in_(("open", "acknowledged", "investigating")))
            .group_by(Incident.project_id)
        ).all()
    ) if ids else {}
    return ok([project_out(p, names.get(p.client_id), statuses.get(p.id), inc.get(p.id, 0)) for p in rows], meta=meta)


@router.post("/projects", status_code=201)
def create_project(body: ProjectIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    client = ctx.get_or_404(Client, body.client_id, "Client")
    _validate_tz(body.timezone)
    require_capacity(ctx.db, ctx.ws_id, "projects")
    p = Project(workspace_id=ctx.ws_id, **body.model_dump())
    ctx.db.add(p)
    ctx.db.flush()
    audit(ctx.db, ctx.ws_id, ctx.user.id, "project.created", "project", p.id, f"Created project {p.name} for {client.name}")
    ctx.db.commit()
    return ok(project_out(p, client.name), "Project created.")


@router.get("/projects/{project_id}")
def get_project(project_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    p = ctx.get_or_404(Project, project_id, "Project")
    client = ctx.db.get(Client, p.client_id)
    statuses = _monitor_stats(ctx.db, ctx.ws_id, Monitor.project_id, [p.id])
    inc = ctx.db.execute(
        select(func.count()).select_from(Incident).where(
            Incident.project_id == p.id, Incident.status.in_(("open", "acknowledged", "investigating"))
        )
    ).scalar_one()
    return ok(project_out(p, client.name if client else None, statuses.get(p.id), inc))


@router.patch("/projects/{project_id}")
def patch_project(project_id: str, body: ProjectPatch, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    p = ctx.get_or_404(Project, project_id, "Project")
    data = body.model_dump(exclude_unset=True)
    if data.get("timezone"):
        _validate_tz(data["timezone"])
    if data.get("client_id") and data["client_id"] != p.client_id:
        target = ctx.get_or_404(Client, data["client_id"], "Client")
        p.client_id = target.id
        # Monitors and open incidents follow their project to the new client.
        for m in ctx.db.execute(select(Monitor).where(Monitor.project_id == p.id)).scalars():
            m.client_id = target.id
        for i in ctx.db.execute(select(Incident).where(Incident.project_id == p.id)).scalars():
            i.client_id = target.id
    data.pop("client_id", None)
    for k, v in data.items():
        if k in ("name", "environment", "timezone", "status") and v is None:
            continue
        setattr(p, k, v.lower() if k == "environment" else v)
    if data.get("status") == "archived":
        # Archiving a project pauses its monitors, like archiving a client.
        for m in ctx.db.execute(select(Monitor).where(Monitor.project_id == p.id, Monitor.archived_at.is_(None))).scalars():
            m.is_paused = True
            m.status = "paused"
    audit(ctx.db, ctx.ws_id, ctx.user.id, "project.updated", "project", p.id, f"Updated project {p.name}")
    ctx.db.commit()
    return get_project(str(p.id), ctx)


@router.delete("/projects/{project_id}")
def delete_project(project_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    p = ctx.get_or_404(Project, project_id, "Project")
    active = ctx.db.execute(
        select(func.count()).select_from(Monitor).where(Monitor.project_id == p.id, Monitor.archived_at.is_(None))
    ).scalar_one()
    if active:
        raise conflict("PROJECT_HAS_MONITORS", f"This project still has {active} monitor(s). Archive them first.")
    p.deleted_at = datetime.now(timezone.utc)
    audit(ctx.db, ctx.ws_id, ctx.user.id, "project.deleted", "project", p.id, f"Deleted project {p.name}")
    ctx.db.commit()
    return ok(None, "Project deleted.")
