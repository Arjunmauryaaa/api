"""Deep analytics API: portfolio, client, monitor and incident analytics.

All queries are workspace-scoped and respect restricted members' client visibility
(`WorkspaceContext.visible_client_ids`). Ranges are clamped to the plan's history.
"""
from __future__ import annotations

import time
import uuid

from fastapi import APIRouter, Depends, Query

from app.core.deps import WorkspaceContext, get_workspace_context
from app.core.exceptions import ok
from app.models import Client, Monitor, Project
from app.services import analytics as an
from app.services.entitlements import entitlements

router = APIRouter(prefix="/analytics", tags=["analytics"])

RANGE_PATTERN = "^(24h|7d|30d|90d)$"


def _window(ctx: WorkspaceContext, range_: str, from_: str | None, to: str | None) -> an.Window:
    history = entitlements(ctx.db, ctx.ws_id)["limits"]["history_days"]
    return an.resolve_window(range_, from_, to, history)


def _scope(ctx: WorkspaceContext, **kw) -> an.Scope:
    return an.Scope(ws_id=ctx.ws_id, visible=ctx.visible_client_ids(), **kw)


def _done(data: dict, t0: float) -> dict:
    data.pop("_internal", None)
    return ok(data, meta={"query_ms": round((time.perf_counter() - t0) * 1000, 1)})


@router.get("/portfolio")
def portfolio(
    range: str = Query("7d", pattern=RANGE_PATTERN),
    from_: str | None = Query(None, alias="from"),
    to: str | None = None,
    client_id: uuid.UUID | None = None,
    project_id: uuid.UUID | None = None,
    ctx: WorkspaceContext = Depends(get_workspace_context),
):
    t0 = time.perf_counter()
    if client_id:
        ctx.get_or_404(Client, client_id, "Client")
    if project_id:
        ctx.get_or_404(Project, project_id, "Project")
    win = _window(ctx, range, from_, to)
    data = an.portfolio(ctx.db, _scope(ctx, client_id=client_id, project_id=project_id), win,
                        tz=an.safe_tz(ctx.workspace.timezone))
    return _done(data, t0)


@router.get("/clients/{client_id}")
def client_analytics(
    client_id: str,
    range: str = Query("7d", pattern=RANGE_PATTERN),
    from_: str | None = Query(None, alias="from"),
    to: str | None = None,
    target: float = Query(99.9, gt=0, lt=100),
    ctx: WorkspaceContext = Depends(get_workspace_context),
):
    t0 = time.perf_counter()
    c = ctx.get_or_404(Client, client_id, "Client")
    win = _window(ctx, range, from_, to)
    data = an.client_detail(
        ctx.db, _scope(ctx, client_id=c.id), win, tz=an.safe_tz(ctx.workspace.timezone), target=target,
        client={"id": str(c.id), "name": c.name, "website": c.website, "status": c.status, "timezone": c.timezone},
    )
    return _done(data, t0)


@router.get("/monitors/{monitor_id}")
def monitor_analytics(
    monitor_id: str,
    range: str = Query("7d", pattern=RANGE_PATTERN),
    from_: str | None = Query(None, alias="from"),
    to: str | None = None,
    target: float = Query(99.9, gt=0, lt=100),
    ctx: WorkspaceContext = Depends(get_workspace_context),
):
    t0 = time.perf_counter()
    m = ctx.get_or_404(Monitor, monitor_id, "Monitor")
    win = _window(ctx, range, from_, to)
    client = ctx.db.get(Client, m.client_id)
    project = ctx.db.get(Project, m.project_id)
    data = an.monitor_detail(
        ctx.db, _scope(ctx, monitor_id=m.id), win, tz=an.safe_tz(ctx.workspace.timezone), target=target, monitor=m,
        client_name=client.name if client else "", project_name=project.name if project else "",
    )
    return _done(data, t0)


@router.get("/incidents/summary")
def incidents_summary(
    range: str = Query("7d", pattern=RANGE_PATTERN),
    from_: str | None = Query(None, alias="from"),
    to: str | None = None,
    client_id: uuid.UUID | None = None,
    project_id: uuid.UUID | None = None,
    monitor_id: uuid.UUID | None = None,
    ctx: WorkspaceContext = Depends(get_workspace_context),
):
    t0 = time.perf_counter()
    if client_id:
        ctx.get_or_404(Client, client_id, "Client")
    if project_id:
        ctx.get_or_404(Project, project_id, "Project")
    if monitor_id:
        ctx.get_or_404(Monitor, monitor_id, "Monitor")
    win = _window(ctx, range, from_, to)
    data = an.incidents_summary(ctx.db, _scope(ctx, client_id=client_id, project_id=project_id, monitor_id=monitor_id), win)
    return _done(data, t0)
