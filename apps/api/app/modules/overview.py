"""Agency overview dashboard, recent activity and global search. All values are calculated."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, or_, select

from app.core.deps import WorkspaceContext, get_workspace_context
from app.core.exceptions import ok
from app.models import AuditLog, Client, Incident, IncidentEvent, Monitor, MonitorResult, Project, Report, User
from app.modules.common import bucket_for, iso, resolve_range
from app.modules.monitors import stats_for
from app.services.entitlements import entitlements

router = APIRouter(tags=["overview"])


@router.get("/overview")
def overview(
    range: str | None = Query("24h"),
    start: str | None = None,
    end: str | None = None,
    client_id: uuid.UUID | None = None,
    project_id: uuid.UUID | None = None,
    ctx: WorkspaceContext = Depends(get_workspace_context),
):
    """Workspace overview; optionally narrowed to one client or project (same calculations)."""
    db = ctx.db
    s, e = resolve_range(range, start, end, entitlements(db, ctx.ws_id)["limits"]["history_days"])
    visible = ctx.visible_client_ids()

    def scoped(stmt, model):
        stmt = ctx.scope(stmt, model)
        if client_id is not None:
            col = model.id if model is Client else getattr(model, "client_id", None)
            if col is not None:
                stmt = stmt.where(col == client_id)
        if project_id is not None:
            col = model.id if model is Project else getattr(model, "project_id", None)
            if col is not None:
                stmt = stmt.where(col == project_id)
        return stmt

    clients = db.execute(scoped(select(func.count()).select_from(Client).where(Client.deleted_at.is_(None), Client.status == "active"), Client)).scalar_one()
    projects = db.execute(scoped(select(func.count()).select_from(Project).where(Project.deleted_at.is_(None), Project.status == "active"), Project)).scalar_one()
    status_rows = db.execute(
        scoped(
            select(Monitor.status, Monitor.is_paused, func.count()).where(Monitor.archived_at.is_(None)).group_by(Monitor.status, Monitor.is_paused),
            Monitor,
        )
    ).all()
    dist = {"operational": 0, "degraded": 0, "down": 0, "paused": 0, "pending": 0}
    for status, paused, n in status_rows:
        dist["paused" if paused else status] = dist.get("paused" if paused else status, 0) + n
    total_monitors = sum(dist.values())
    active_monitors = total_monitors - dist["paused"]
    active_incidents = db.execute(
        scoped(select(func.count()).select_from(Incident).where(Incident.status.in_(("open", "acknowledged", "investigating"))), Incident)
    ).scalar_one()

    where = [MonitorResult.workspace_id == ctx.ws_id]
    if visible is not None:
        where.append(MonitorResult.client_id.in_(visible or [ctx.ws_id]))
    if client_id is not None:
        where.append(MonitorResult.client_id == client_id)
    if project_id is not None:
        where.append(MonitorResult.project_id == project_id)
    stats = stats_for(db, where, s, e)

    unit = bucket_for(s, e)
    bucket = func.date_trunc(unit, Incident.started_at).label("b")
    inc_series = [
        {"time": iso(b), "incidents": n}
        for b, n in db.execute(
            scoped(select(bucket, func.count()).where(Incident.started_at >= s, Incident.started_at <= e).group_by(bucket).order_by(bucket), Incident)
        )
    ]

    # per-client status list
    client_rows = db.execute(
        scoped(select(Client.id, Client.name).where(Client.deleted_at.is_(None), Client.status == "active").order_by(Client.name).limit(12), Client)
    ).all()
    per_client = []
    if client_rows:
        ms = db.execute(
            select(Monitor.client_id, Monitor.status, Monitor.is_paused).where(
                Monitor.client_id.in_([c[0] for c in client_rows]), Monitor.archived_at.is_(None)
            )
        ).all()
        from app.modules.clients import rollup

        for cid, name in client_rows:
            sts = ["paused" if p else st for c, st, p in ms if c == cid]
            per_client.append({"id": str(cid), "name": name, "health": rollup(sts), "monitors": len(sts)})

    return ok(
        {
            "range_start": iso(s),
            "range_end": iso(e),
            "counts": {
                "clients": clients,
                "projects": projects,
                "monitors": total_monitors,
                "active_monitors": active_monitors,
                "operational": dist["operational"],
                "degraded": dist["degraded"],
                "failing": dist["down"],
                "paused": dist["paused"],
                "pending": dist["pending"],
                "active_incidents": active_incidents,
            },
            "uptime_pct": stats["uptime_pct"],
            "avg_latency_ms": stats["avg_latency_ms"],
            "p95_latency_ms": stats["p95_latency_ms"],
            "total_checks": stats["total_checks"],
            "bucket": stats["bucket"],
            "series": stats["series"],
            "incident_series": inc_series,
            "status_distribution": dist,
            "clients": per_client,
            "activity": _activity(ctx, 15),
        }
    )


def _activity(ctx: WorkspaceContext, n: int) -> list[dict]:
    db = ctx.db
    items: list[dict] = []
    ev_stmt = (
        select(IncidentEvent, Incident)
        .join(Incident, Incident.id == IncidentEvent.incident_id)
        .where(IncidentEvent.workspace_id == ctx.ws_id, IncidentEvent.kind.in_(("opened", "resolved", "acknowledged")))
        .order_by(IncidentEvent.created_at.desc())
        .limit(n)
    )
    visible = ctx.visible_client_ids()
    if visible is not None:
        ev_stmt = ev_stmt.where(Incident.client_id.in_(visible or [ctx.ws_id]))
    for ev, inc in db.execute(ev_stmt):
        kind = {"opened": "incident_opened", "resolved": "monitor_recovered", "acknowledged": "incident_acknowledged"}[ev.kind]
        items.append({"kind": kind, "message": f"{inc.title.replace(' is down', '').replace(' is degraded', '')}: {ev.message}",
                      "at": iso(ev.created_at), "link": f"/app/incidents/{inc.id}"})
    if visible is None:
        for a in db.execute(
            select(AuditLog)
            .where(AuditLog.workspace_id == ctx.ws_id, AuditLog.action.in_(("client.created", "monitor.created", "project.created", "member.joined", "monitor.baseline_approved")))
            .order_by(AuditLog.created_at.desc())
            .limit(n)
        ).scalars():
            link = {"client": "/app/clients/", "monitor": "/app/monitors/", "project": "/app/projects/"}.get(a.target_type or "", None)
            items.append({"kind": a.action.replace(".", "_"), "message": a.summary, "at": iso(a.created_at),
                          "link": f"{link}{a.target_id}" if link and a.target_id else None})
    failures = db.execute(
        ctx.scope(select(MonitorResult.checked_at, MonitorResult.monitor_id, MonitorResult.failures), MonitorResult)
        .where(MonitorResult.validation_passed.is_(False), MonitorResult.checked_at >= datetime.now(timezone.utc) - timedelta(days=1))
        .order_by(MonitorResult.checked_at.desc())
        .limit(5)
    ).all()
    if failures:
        names = dict(db.execute(select(Monitor.id, Monitor.name).where(Monitor.id.in_({f[1] for f in failures}))).all())
        for at, mid, fl in failures:
            msg = fl[0]["message"] if fl else "Validation failed"
            items.append({"kind": "validation_failed", "message": f"{names.get(mid, 'Monitor')}: {msg}", "at": iso(at), "link": f"/app/monitors/{mid}"})
    items.sort(key=lambda x: x["at"] or "", reverse=True)
    return items[:n]


@router.get("/activity")
def activity(limit: int = Query(30, ge=1, le=100), ctx: WorkspaceContext = Depends(get_workspace_context)):
    return ok(_activity(ctx, limit))


@router.get("/search")
def search(q: str = Query(min_length=1, max_length=100), ctx: WorkspaceContext = Depends(get_workspace_context)):
    like = f"%{q}%"
    db = ctx.db
    out: list[dict] = []
    for c in db.execute(ctx.scope(select(Client).where(Client.deleted_at.is_(None), Client.name.ilike(like)), Client).limit(5)).scalars():
        out.append({"type": "client", "id": str(c.id), "title": c.name, "subtitle": c.website or "Client", "href": f"/app/clients/{c.id}"})
    for p in db.execute(ctx.scope(select(Project).where(Project.deleted_at.is_(None), Project.name.ilike(like)), Project).limit(5)).scalars():
        out.append({"type": "project", "id": str(p.id), "title": p.name, "subtitle": p.environment.capitalize(), "href": f"/app/projects/{p.id}"})
    for m in db.execute(
        ctx.scope(select(Monitor).where(Monitor.archived_at.is_(None), or_(Monitor.name.ilike(like), Monitor.url.ilike(like))), Monitor).limit(6)
    ).scalars():
        out.append({"type": "monitor", "id": str(m.id), "title": m.name, "subtitle": f"{m.method} {m.url}", "href": f"/app/monitors/{m.id}", "status": "paused" if m.is_paused else m.status})
    for i in db.execute(ctx.scope(select(Incident).where(Incident.title.ilike(like)), Incident).order_by(Incident.started_at.desc()).limit(5)).scalars():
        out.append({"type": "incident", "id": str(i.id), "title": i.title, "subtitle": i.status.capitalize(), "href": f"/app/incidents/{i.id}"})
    rstmt = select(Report).where(Report.workspace_id == ctx.ws_id, Report.title.ilike(like))
    visible = ctx.visible_client_ids()
    if visible is not None:
        rstmt = rstmt.where(Report.client_id.in_(visible or [ctx.ws_id]))
    for r in db.execute(rstmt.order_by(Report.created_at.desc()).limit(5)).scalars():
        out.append({"type": "report", "id": str(r.id), "title": r.title, "subtitle": f"{r.period_start:%d %b} – {r.period_end:%d %b %Y}", "href": f"/app/reports/{r.id}"})
    return ok(out)


_ = User
