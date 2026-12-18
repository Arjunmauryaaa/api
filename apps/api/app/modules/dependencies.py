"""Watch the third-party services your clients' apps depend on (Stripe-style status pages)."""
from __future__ import annotations

import uuid

from fastapi import APIRouter, Depends
from pydantic import Field, model_validator
from sqlalchemy import select

from app.core.deps import WorkspaceContext, get_workspace_context
from app.core.exceptions import bad_request, conflict, ok
from app.core.ratelimit import hit
from app.models import Client, Monitor, Project
from app.modules.common import Schema, audit
from app.modules.monitors import INTERVALS, MonitorIn, _names, create_monitor_record, monitor_out
from app.services.dependencies import CATALOG, public_catalog
from app.services.entitlements import require_capacity

router = APIRouter(tags=["dependencies"])
DEFAULT_PROJECT = "Third-party services"


class DependencyIn(Schema):
    key: str = Field(min_length=1, max_length=48)
    client_id: uuid.UUID | None = None
    project_id: uuid.UUID | None = None
    interval_seconds: int = 300

    @model_validator(mode="after")
    def _check(self):
        if not self.client_id and not self.project_id:
            raise ValueError("Choose a client (or a project).")
        if self.interval_seconds not in INTERVALS:
            raise ValueError(f"Interval must be one of {INTERVALS} seconds")
        return self


def description(entry: dict) -> str:
    return (f"Watches {entry['name']}'s own status page. If {entry['name']} has problems, you'll know it's on their "
            f"side, not your client's app.")


@router.get("/dependencies/catalog")
def catalog(ctx: WorkspaceContext = Depends(get_workspace_context)):
    """Curated services with public status endpoints, plus which clients already watch each one."""
    rows = ctx.db.execute(
        ctx.scope(select(Monitor.dependency_key, Monitor.client_id, Monitor.id), Monitor).where(
            Monitor.dependency_key.is_not(None), Monitor.archived_at.is_(None)
        )
    ).all()
    watched: dict[str, list[dict]] = {}
    for key, client_id, mid in rows:
        watched.setdefault(key, []).append({"client_id": str(client_id), "monitor_id": str(mid)})
    items = [{**e, "description": description(e), "watched_by": watched.get(e["key"], [])} for e in public_catalog()]
    return ok(items, meta={"total": len(items)})


def _project_for(ctx: WorkspaceContext, body: DependencyIn) -> Project:
    if body.project_id:
        return ctx.get_or_404(Project, body.project_id, "Project")
    client = ctx.get_or_404(Client, body.client_id, "Client")
    existing = ctx.db.execute(
        select(Project).where(Project.client_id == client.id, Project.deleted_at.is_(None))
        .order_by((Project.name == DEFAULT_PROJECT).desc(), Project.created_at)
    ).scalars().first()
    if existing:
        return existing
    require_capacity(ctx.db, ctx.ws_id, "projects")
    p = Project(workspace_id=ctx.ws_id, client_id=client.id, name=DEFAULT_PROJECT, environment="production",
                description="Services this client's apps depend on (payments, email, hosting, ...).")
    ctx.db.add(p)
    ctx.db.flush()
    return p


@router.post("/dependencies", status_code=201)
async def add_dependency(body: DependencyIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    hit(f"monitor-create:{ctx.ws_id}", 60, 3600)
    entry = CATALOG.get(body.key)
    if not entry:
        raise bad_request("UNKNOWN_SERVICE", "We don't have that service in the list yet.")
    project = _project_for(ctx, body)
    dup = ctx.db.execute(
        select(Monitor.id).where(Monitor.workspace_id == ctx.ws_id, Monitor.client_id == project.client_id,
                                 Monitor.dependency_key == entry["key"], Monitor.archived_at.is_(None))
    ).first()
    if dup:
        raise conflict("ALREADY_WATCHING", f"This client already watches {entry['name']}.")
    m = await create_monitor_record(
        ctx,
        MonitorIn(
            name=f"{entry['name']} (third-party)",
            project_id=project.id,
            kind="dependency",
            url=entry["url"],
            method="GET",
            interval_seconds=body.interval_seconds,
            timeout_ms=15000,
            # the provider's own status page decides working / slow / down (see check_runner)
            expected_statuses=[],
            degraded_creates_incident=False,
        ),
        project=project,
    )
    m.dependency_key = entry["key"]
    audit(ctx.db, ctx.ws_id, ctx.user.id, "monitor.created", "monitor", m.id, f"Watching {entry['name']} (third-party)")
    ctx.db.commit()
    out = monitor_out(ctx.db, m, _names(ctx.db, [m]), full=True)
    out["description"] = description(entry)
    return ok(out, f"Now watching {entry['name']}. The first check runs within seconds.")
