"""Incidents: list, detail with timeline, acknowledge / investigate / resolve / close, comments."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, Query
from pydantic import Field
from sqlalchemy import select

from app.core.deps import WorkspaceContext, get_workspace_context
from app.core.exceptions import conflict, ok
from app.models import (
    Client,
    Incident,
    IncidentComment,
    IncidentEvent,
    Monitor,
    MonitorResponseSample,
    MonitorResult,
    NotificationDelivery,
    Project,
    User,
)
from app.modules.common import Schema, audit, iso, paginate, resolve_range
from app.services.diagnosis import from_stored, same_cause
from app.services.incident_engine import manual_event


def result_diagnosis(r: MonitorResult, monitor: Monitor | None, sample: MonitorResponseSample | None) -> dict | None:
    if r.diagnosis is not None:
        return r.diagnosis
    try:
        return from_stored(r, monitor, sample)
    except Exception:  # noqa: BLE001
        return None

router = APIRouter(tags=["incidents"])
ACTIVE = ("open", "acknowledged", "investigating")


class NoteIn(Schema):
    note: str | None = Field(default=None, max_length=2000)


class CommentIn(Schema):
    body: str = Field(min_length=1, max_length=5000)


def _causes(i: Incident, fallback: dict | None = None) -> tuple[dict | None, dict | None]:
    root = i.root_cause or fallback
    latest = i.latest_cause
    if latest is not None and same_cause(latest, root):
        latest = None  # only reported when it differs from the root cause
    return root, latest


def _fallback_causes(ctx: WorkspaceContext, rows: list[Incident]) -> dict:
    """Older incidents (before diagnosis existed): diagnose the result that opened them, on the fly."""
    todo = [i for i in rows if i.root_cause is None]
    if not todo:
        return {}
    mons = {m.id: m for m in ctx.db.execute(select(Monitor).where(Monitor.id.in_({i.monitor_id for i in todo}))).scalars()}
    out: dict = {}
    for i in todo:
        r = ctx.db.execute(
            select(MonitorResult)
            .where(MonitorResult.monitor_id == i.monitor_id, MonitorResult.checked_at >= i.started_at,
                   MonitorResult.outcome != "up")
            .order_by(MonitorResult.checked_at)
            .limit(1)
        ).scalar_one_or_none()
        if r is None:
            continue
        smp = None
        if r.diagnosis is None:
            smp = ctx.db.execute(select(MonitorResponseSample).where(MonitorResponseSample.result_id == r.id)).scalar_one_or_none()
        out[i.id] = result_diagnosis(r, mons.get(i.monitor_id), smp)
    return out


def incident_out(i: Incident, names: dict, fallback: dict | None = None) -> dict:
    now = datetime.now(timezone.utc)
    root, latest = _causes(i, (fallback or {}).get(i.id))
    return {
        "id": str(i.id),
        "title": i.title,
        "status": i.status,
        "severity": i.severity,
        "cause": i.cause,
        "client_id": str(i.client_id),
        "client_name": names.get(i.client_id),
        "project_id": str(i.project_id),
        "project_name": names.get(i.project_id),
        "monitor_id": str(i.monitor_id),
        "monitor_name": names.get(i.monitor_id),
        "started_at": iso(i.started_at),
        "acknowledged_at": iso(i.acknowledged_at),
        "acknowledged_by_name": names.get(i.acknowledged_by) if i.acknowledged_by else None,
        "resolved_at": iso(i.resolved_at),
        "duration_seconds": i.duration_seconds
        if i.duration_seconds is not None
        else int((now - i.started_at).total_seconds()),
        "failure_count": i.failure_count,
        "last_failure_reason": i.last_failure_reason,
        "failed_rules": i.failed_rules,
        "resolution_note": i.resolution_note,
        "root_cause": root,
        "latest_cause": latest,
    }


def _names(ctx: WorkspaceContext, rows: list[Incident]) -> dict:
    names: dict = {}
    if not rows:
        return names
    names.update(dict(ctx.db.execute(select(Client.id, Client.name).where(Client.id.in_({r.client_id for r in rows}))).all()))
    names.update(dict(ctx.db.execute(select(Project.id, Project.name).where(Project.id.in_({r.project_id for r in rows}))).all()))
    names.update(dict(ctx.db.execute(select(Monitor.id, Monitor.name).where(Monitor.id.in_({r.monitor_id for r in rows}))).all()))
    ackers = {r.acknowledged_by for r in rows if r.acknowledged_by}
    if ackers:
        names.update(dict(ctx.db.execute(select(User.id, User.full_name).where(User.id.in_(ackers))).all()))
    return names


@router.get("/incidents")
def list_incidents(
    status: str | None = Query(None, pattern="^(active|open|acknowledged|investigating|resolved|closed)$"),
    client_id: uuid.UUID | None = None,
    project_id: uuid.UUID | None = None,
    monitor_id: uuid.UUID | None = None,
    range: str | None = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    ctx: WorkspaceContext = Depends(get_workspace_context),
):
    stmt = ctx.scope(select(Incident), Incident)
    if status == "active":
        stmt = stmt.where(Incident.status.in_(ACTIVE))
    elif status:
        stmt = stmt.where(Incident.status == status)
    if client_id:
        stmt = stmt.where(Incident.client_id == client_id)
    if project_id:
        stmt = stmt.where(Incident.project_id == project_id)
    if monitor_id:
        stmt = stmt.where(Incident.monitor_id == monitor_id)
    if range:
        s, _ = resolve_range(range, None, None)
        stmt = stmt.where(Incident.started_at >= s)
    stmt = stmt.order_by(Incident.started_at.desc())
    rows, meta = paginate(ctx.db, stmt, page, page_size)
    names = _names(ctx, rows)
    fb = _fallback_causes(ctx, rows)
    return ok([incident_out(i, names, fb) for i in rows], meta=meta)


@router.get("/incidents/{incident_id}")
def get_incident(incident_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    i = ctx.get_or_404(Incident, incident_id, "Incident")
    out = incident_out(i, _names(ctx, [i]), _fallback_causes(ctx, [i]))
    events = list(
        ctx.db.execute(select(IncidentEvent).where(IncidentEvent.incident_id == i.id).order_by(IncidentEvent.created_at)).scalars()
    )
    comments = list(
        ctx.db.execute(
            select(IncidentComment).where(IncidentComment.incident_id == i.id).order_by(IncidentComment.created_at)
        ).scalars()
    )
    uids = {e.actor_user_id for e in events if e.actor_user_id} | {c.user_id for c in comments if c.user_id}
    users = {u.id: u.full_name for u in ctx.db.execute(select(User).where(User.id.in_(uids))).scalars()} if uids else {}
    deliveries = list(
        ctx.db.execute(
            select(NotificationDelivery).where(NotificationDelivery.incident_id == i.id).order_by(NotificationDelivery.created_at)
        ).scalars()
    )
    timeline = [
        {"type": "event", "kind": e.kind, "message": e.message, "actor": users.get(e.actor_user_id), "at": iso(e.created_at),
         **({"cause": e.data.get("cause")} if e.data and e.data.get("cause") else {})}
        for e in events
    ] + [
        {"type": "comment", "kind": "comment", "message": c.body, "actor": users.get(c.user_id), "at": iso(c.created_at)}
        for c in comments
    ] + [
        {
            "type": "notification",
            "kind": d.event,
            "message": f"{d.event} notification {d.status}" + (f" ({d.last_error})" if d.last_error and d.status != "sent" else ""),
            "actor": None,
            "at": iso(d.sent_at or d.created_at),
        }
        for d in deliveries
    ]
    timeline.sort(key=lambda x: x["at"] or "")
    out["timeline"] = timeline
    return ok(out)


def _transition(ctx: WorkspaceContext, incident_id: str, to: str, note: str | None) -> Incident:
    ctx.require("incident.update")
    i = ctx.get_or_404(Incident, incident_id, "Incident")
    now = datetime.now(timezone.utc)
    if to in ("acknowledged", "investigating"):
        if i.status not in ACTIVE:
            raise conflict("INCIDENT_NOT_ACTIVE", "This incident is no longer active.")
        if to == "acknowledged" and i.acknowledged_at is None:
            i.acknowledged_at, i.acknowledged_by = now, ctx.user.id
        i.status = to
    elif to == "resolved":
        if i.status not in ACTIVE:
            raise conflict("INCIDENT_NOT_ACTIVE", "This incident is already resolved.")
        i.status, i.resolved_at = "resolved", now
        i.duration_seconds = int((now - i.started_at).total_seconds())
        i.resolution_note = note
        # Reset the failure streak so a still-failing API re-opens a fresh incident after the threshold.
        m = ctx.db.get(Monitor, i.monitor_id)
        if m:
            m.consecutive_failures = 0
    elif to == "closed":
        if i.status in ACTIVE:
            raise conflict("INCIDENT_ACTIVE", "Resolve the incident before closing it.")
        i.status = "closed"
    label = {"acknowledged": "acknowledged", "investigating": "marked as investigating", "resolved": "resolved manually", "closed": "closed"}[to]
    manual_event(ctx.db, i, to, f"{ctx.user.full_name} {label}" + (f": {note}" if note else ""), ctx.user.id)
    if to in ("acknowledged", "investigating"):
        # team status change on a live incident: channels subscribed to incident.updated hear about it
        from app.services.notifications import enqueue_incident_event

        m = ctx.db.get(Monitor, i.monitor_id)
        if m is not None:
            enqueue_incident_event(ctx.db, i, m, "incident.updated")
    audit(ctx.db, ctx.ws_id, ctx.user.id, f"incident.{to}", "incident", i.id, f"Incident {label}")
    ctx.db.commit()
    return i


@router.post("/incidents/{incident_id}/acknowledge")
def acknowledge(incident_id: str, body: NoteIn | None = None, ctx: WorkspaceContext = Depends(get_workspace_context)):
    _transition(ctx, incident_id, "acknowledged", body.note if body else None)
    return get_incident(incident_id, ctx)


@router.post("/incidents/{incident_id}/investigating")
def investigating(incident_id: str, body: NoteIn | None = None, ctx: WorkspaceContext = Depends(get_workspace_context)):
    _transition(ctx, incident_id, "investigating", body.note if body else None)
    return get_incident(incident_id, ctx)


@router.post("/incidents/{incident_id}/resolve")
def resolve(incident_id: str, body: NoteIn | None = None, ctx: WorkspaceContext = Depends(get_workspace_context)):
    _transition(ctx, incident_id, "resolved", body.note if body else None)
    return get_incident(incident_id, ctx)


@router.post("/incidents/{incident_id}/close")
def close(incident_id: str, body: NoteIn | None = None, ctx: WorkspaceContext = Depends(get_workspace_context)):
    _transition(ctx, incident_id, "closed", body.note if body else None)
    return get_incident(incident_id, ctx)


@router.post("/incidents/{incident_id}/comments", status_code=201)
def comment(incident_id: str, body: CommentIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("incident.update")
    i = ctx.get_or_404(Incident, incident_id, "Incident")
    ctx.db.add(IncidentComment(workspace_id=ctx.ws_id, incident_id=i.id, user_id=ctx.user.id, body=body.body))
    ctx.db.commit()
    return get_incident(incident_id, ctx)
