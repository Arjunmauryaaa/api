"""Client-facing reliability reports: create, generate, PDF export, share links."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, Query, Request
from fastapi.responses import Response
from pydantic import Field, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.deps import WorkspaceContext, get_workspace_context
from app.core.exceptions import AppError, bad_request, not_found, ok
from app.core.ratelimit import limit
from app.core.security import hash_token, new_token
from app.models import Client, Project, Report, ReportShare
from app.modules.common import Schema, audit, iso, paginate
from app.services.entitlements import entitlements, require_feature
from app.services.report_generator import build_snapshot, render_pdf

router = APIRouter(tags=["reports"])
public_router = APIRouter(tags=["public"])

KIND_TITLES = {
    "monthly": "Monthly reliability report",
    "weekly": "Weekly reliability report",
    "client": "Client reliability report",
    "project": "Project reliability report",
    "incident": "Incident report",
    "response_time": "Response-time report",
}


def default_title(kind: str, start: datetime, end: datetime) -> str:
    """A-13: the default title follows the real period length (a 7-day "monthly" report is a weekly one)."""
    if kind in ("monthly", "weekly"):
        days = (end - start).total_seconds() / 86400
        if days <= 8:
            return KIND_TITLES["weekly"]
        if 27 <= days <= 32:
            return KIND_TITLES["monthly"]
        return f"{round(days)}-day reliability report"
    return KIND_TITLES[kind]


class ReportIn(Schema):
    kind: Literal["monthly", "weekly", "client", "project", "incident", "response_time"]
    title: str | None = Field(default=None, max_length=200)
    client_id: uuid.UUID | None = None
    project_id: uuid.UUID | None = None
    period_start: datetime | None = None
    period_end: datetime | None = None
    generate: bool = True

    @model_validator(mode="after")
    def _period(self):
        now = datetime.now(timezone.utc)
        if self.period_start is None or self.period_end is None:
            days = 7 if self.kind == "weekly" else 30
            self.period_end = self.period_end or now
            self.period_start = self.period_start or self.period_end - timedelta(days=days)
        if self.period_start.tzinfo is None:
            self.period_start = self.period_start.replace(tzinfo=timezone.utc)
        if self.period_end.tzinfo is None:
            self.period_end = self.period_end.replace(tzinfo=timezone.utc)
        if self.period_end <= self.period_start:
            raise ValueError("Period end must be after the start.")
        if self.period_end - self.period_start > timedelta(days=366):
            raise ValueError("A report can cover at most one year.")
        return self


class ShareIn(Schema):
    expires_in_days: int | None = Field(default=30, ge=1, le=365)


def report_out(r: Report, names: dict, include_data: bool = False) -> dict:
    out = {
        "id": str(r.id),
        "kind": r.kind,
        "title": r.title,
        "client_id": str(r.client_id) if r.client_id else None,
        "client_name": names.get(r.client_id),
        "project_id": str(r.project_id) if r.project_id else None,
        "project_name": names.get(r.project_id),
        "period_start": iso(r.period_start),
        "period_end": iso(r.period_end),
        "status": r.status,
        "generated_at": iso(r.generated_at),
        "created_at": iso(r.created_at),
        "summary": (r.data or {}).get("summary"),
    }
    if include_data:
        out["data"] = r.data
    return out


def _names(ctx: WorkspaceContext) -> dict:
    n = dict(ctx.db.execute(select(Client.id, Client.name).where(Client.workspace_id == ctx.ws_id)).all())
    n.update(dict(ctx.db.execute(select(Project.id, Project.name).where(Project.workspace_id == ctx.ws_id)).all()))
    return n


def _generate(db: Session, r: Report) -> None:
    try:
        r.data = build_snapshot(db, r)
        r.status = "ready"
        r.generated_at = datetime.now(timezone.utc)
    except Exception as exc:  # noqa: BLE001
        r.status = "failed"
        r.data = {"error": "Report generation failed."}
        raise AppError(500, "REPORT_FAILED", "The report could not be generated.") from exc


@router.get("/reports")
def list_reports(
    client_id: uuid.UUID | None = None,
    kind: str | None = Query(None, pattern="^(monthly|weekly|client|project|incident|response_time)$"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    ctx: WorkspaceContext = Depends(get_workspace_context),
):
    stmt = select(Report).where(Report.workspace_id == ctx.ws_id)
    visible = ctx.visible_client_ids()
    if visible is not None:
        stmt = stmt.where(Report.client_id.in_(visible or [uuid.UUID(int=0)]))
    if client_id:
        stmt = stmt.where(Report.client_id == client_id)
    if kind:
        stmt = stmt.where(Report.kind == kind)
    rows, meta = paginate(ctx.db, stmt.order_by(Report.created_at.desc()), page, page_size)
    names = _names(ctx)
    return ok([report_out(r, names) for r in rows], meta=meta)


@router.post("/reports", status_code=201)
def create_report(body: ReportIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    require_feature(ctx.db, ctx.ws_id, "client_reports", "Client reports")
    client_id = body.client_id
    if body.project_id:
        p = ctx.get_or_404(Project, body.project_id, "Project")
        client_id = p.client_id
    if client_id:
        ctx.get_or_404(Client, client_id, "Client")
    elif ctx.restricted:
        raise bad_request("CLIENT_REQUIRED", "Choose one of your assigned clients.")
    if body.kind == "project" and not body.project_id:
        raise bad_request("PROJECT_REQUIRED", "Choose a project for a project report.")
    if body.kind == "client" and not client_id:
        raise bad_request("CLIENT_REQUIRED", "Choose a client for a client report.")
    history = entitlements(ctx.db, ctx.ws_id)["limits"]["history_days"]
    earliest = datetime.now(timezone.utc) - timedelta(days=history)
    r = Report(
        workspace_id=ctx.ws_id,
        client_id=client_id,
        project_id=body.project_id,
        kind=body.kind,
        title=body.title or default_title(body.kind, body.period_start, body.period_end),
        period_start=max(body.period_start, earliest),
        period_end=body.period_end,
        created_by=ctx.user.id,
    )
    ctx.db.add(r)
    ctx.db.flush()
    if body.generate:
        _generate(ctx.db, r)
    audit(ctx.db, ctx.ws_id, ctx.user.id, "report.created", "report", r.id, f"Created report {r.title}")
    ctx.db.commit()
    return ok(report_out(r, _names(ctx), include_data=True), "Report generated.")


@router.get("/reports/{report_id}")
def get_report(report_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    r = ctx.get_or_404(Report, report_id, "Report")
    out = report_out(r, _names(ctx), include_data=True)
    out["shares"] = [
        {
            "id": str(s.id),
            "token_prefix": s.token_prefix,
            "expires_at": iso(s.expires_at),
            "revoked_at": iso(s.revoked_at),
            "view_count": s.view_count,
            "created_at": iso(s.created_at),
            "active": s.revoked_at is None and (s.expires_at is None or s.expires_at > datetime.now(timezone.utc)),
        }
        for s in ctx.db.execute(select(ReportShare).where(ReportShare.report_id == r.id).order_by(ReportShare.created_at.desc())).scalars()
    ]
    return ok(out)


@router.post("/reports/{report_id}/generate")
def regenerate(report_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    r = ctx.get_or_404(Report, report_id, "Report")
    _generate(ctx.db, r)
    ctx.db.commit()
    return get_report(report_id, ctx)


@router.delete("/reports/{report_id}")
def delete_report(report_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    r = ctx.get_or_404(Report, report_id, "Report")
    ctx.db.delete(r)
    audit(ctx.db, ctx.ws_id, ctx.user.id, "report.deleted", "report", report_id, f"Deleted report {r.title}")
    ctx.db.commit()
    return ok(None, "Report deleted.")


def _pdf_response(r: Report) -> Response:
    if r.status != "ready" or not r.data:
        raise bad_request("REPORT_NOT_READY", "Generate the report first.")
    pdf = render_pdf(r.data)
    safe = "".join(c if c.isalnum() or c in "-_" else "-" for c in r.title.lower())[:60]
    return Response(
        pdf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{safe}-{r.period_end:%Y-%m-%d}.pdf"', "Cache-Control": "no-store"},
    )


@router.get("/reports/{report_id}/pdf")
def report_pdf(report_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    return _pdf_response(ctx.get_or_404(Report, report_id, "Report"))


@router.post("/reports/{report_id}/share", status_code=201)
def share(report_id: str, body: ShareIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    require_feature(ctx.db, ctx.ws_id, "report_sharing", "Shareable report links")
    r = ctx.get_or_404(Report, report_id, "Report")
    if r.status != "ready":
        raise bad_request("REPORT_NOT_READY", "Generate the report before sharing it.")
    token = new_token(24)
    s = ReportShare(
        workspace_id=ctx.ws_id,
        report_id=r.id,
        token_hash=hash_token(token),
        token_prefix=token[:8],
        expires_at=datetime.now(timezone.utc) + timedelta(days=body.expires_in_days) if body.expires_in_days else None,
        created_by=ctx.user.id,
    )
    ctx.db.add(s)
    audit(ctx.db, ctx.ws_id, ctx.user.id, "report.shared", "report", r.id, f"Created share link for {r.title}")
    ctx.db.commit()
    return ok(
        {"id": str(s.id), "url": f"{get_settings().public_web_url}/r/{token}", "expires_at": iso(s.expires_at)},
        "Share link created. Copy it now: it is shown only once.",
    )


@router.delete("/report-shares/{share_id}")
def revoke_share(share_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    s = ctx.get_or_404(ReportShare, share_id, "Share link")
    s.revoked_at = datetime.now(timezone.utc)
    audit(ctx.db, ctx.ws_id, ctx.user.id, "report.share_revoked", "report_share", s.id, "Revoked share link")
    ctx.db.commit()
    return ok(None, "Share link revoked.")


# ---------------------------------------------------------------- public (token) access
def _shared_report(db: Session, token: str) -> Report:
    if len(token) < 20 or len(token) > 100:
        raise not_found("Report")
    s = db.execute(select(ReportShare).where(ReportShare.token_hash == hash_token(token))).scalar_one_or_none()
    if not s or s.revoked_at or (s.expires_at and s.expires_at < datetime.now(timezone.utc)):
        raise not_found("Report")
    r = db.get(Report, s.report_id)
    if not r or r.status != "ready":
        raise not_found("Report")
    s.view_count += 1
    db.commit()
    return r


@public_router.get("/public/reports/{token}")
def public_report(token: str, request: Request, db: Session = Depends(get_db)):
    limit(request, "public-report", 60, 60)
    r = _shared_report(db, token)
    # The snapshot contains only aggregate, client-safe data: no URLs, credentials or response bodies.
    return ok({"title": r.title, "kind": r.kind, "data": r.data})


@public_router.get("/public/reports/{token}/pdf")
def public_report_pdf(token: str, request: Request, db: Session = Depends(get_db)):
    limit(request, "public-report-pdf", 10, 60)
    return _pdf_response(_shared_report(db, token))
