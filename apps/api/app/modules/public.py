"""Public, unauthenticated endpoints: secure probe for free tools, contact form, service status."""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, Request
from pydantic import EmailStr, Field
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.database import get_db
from app.core.exceptions import AppError, ok
from app.core.ratelimit import limit
from app.models import EmailOutbox, WorkerHeartbeat
from app.modules.common import Schema
from app.modules.monitors import KV, _v_headers
from app.services.http_probe import ProbeRequest, probe
from app.services.mailer import send_email
from app.services.ssrf import BlockedDestination, parse_target

router = APIRouter(prefix="/public", tags=["public"])


class ProbeIn(Schema):
    url: str = Field(min_length=8, max_length=2000)
    method: Literal["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"] = "GET"
    headers: list[KV] = Field(default_factory=list, max_length=30)
    body: str | None = Field(default=None, max_length=50_000)
    timeout_ms: int = Field(default=8000, ge=500, le=10000)


@router.post("/probe")
async def public_probe(body: ProbeIn, request: Request):
    """Restricted, SSRF-protected request runner for the API Status / Response Time tools.

    Not a general proxy: rate-limited per IP, bounded size/time, private networks blocked,
    nothing is stored. Authorization-style headers are allowed (the visitor's own call) but never logged.
    """
    s = get_settings()
    limit(request, "public-probe", s.public_probe_rate_per_minute, 60)
    limit(request, "public-probe-hour", s.public_probe_rate_per_minute * 15, 3600)
    for h in body.headers:
        if h.name.lower() in ("host", "content-length", "transfer-encoding", "connection"):
            raise AppError(422, "VALIDATION_ERROR", f"Header {h.name} cannot be set.")
        if "\n" in h.value or "\r" in h.value:
            raise AppError(422, "VALIDATION_ERROR", f"Header {h.name} contains a line break.")
    try:
        parse_target(body.url)
    except BlockedDestination as e:
        raise AppError(400, "BLOCKED_DESTINATION", str(e))
    res = await probe(
        ProbeRequest(
            url=body.url,
            method=body.method,
            headers={h.name: h.value for h in body.headers if h.name},
            body=body.body.encode() if body.body and body.method not in ("GET", "HEAD") else None,
            timeout_ms=min(body.timeout_ms, s.public_probe_max_timeout_ms),
            max_bytes=s.public_probe_max_response_bytes,
        )
    )
    if res.error_type == "blocked_destination":
        raise AppError(400, "BLOCKED_DESTINATION", res.error_message or "This destination is not allowed.")
    return ok(res.public_dict(s.public_probe_max_response_bytes))


class ContactIn(Schema):
    name: str = Field(min_length=1, max_length=120)
    email: EmailStr
    company: str | None = Field(default=None, max_length=160)
    message: str = Field(min_length=10, max_length=5000)


@router.post("/contact")
def contact(body: ContactIn, request: Request, db: Session = Depends(get_db)):
    limit(request, "contact", 5, 3600)
    s = get_settings()
    sender = s.email_from.split("<")[-1].rstrip(">") if "<" in s.email_from else s.email_from
    to = s.support_email.strip() or sender  # SUPPORT_EMAIL: the inbox that receives contact-form messages
    send_email(
        db,
        to,
        f"Contact form: {body.name}" + (f" ({body.company})" if body.company else ""),
        f"From: {body.name} <{body.email}>\nCompany: {body.company or '-'}\n\n{body.message}",
        category="contact",
    )
    db.commit()
    return ok(None, "Thanks — we'll get back to you within two business days.")


@router.get("/status")
def status(db: Session = Depends(get_db)):
    now = datetime.now(timezone.utc)
    try:
        db.execute(text("SELECT 1"))
        database = "operational"
    except Exception:  # noqa: BLE001
        database = "down"
        return ok({"api": "operational", "database": database, "workers": None, "region": get_settings().monitoring_region, "checked_at": now.isoformat()})
    fresh = now - timedelta(minutes=2)

    def role_state(role: str) -> str:
        last = db.execute(select(func.max(WorkerHeartbeat.last_seen)).where(WorkerHeartbeat.role == role)).scalar_one()
        return "operational" if last and last >= fresh else "down"

    last_any = db.execute(select(func.max(WorkerHeartbeat.last_seen))).scalar_one()
    return ok(
        {
            "api": "operational",
            "database": database,
            "workers": {
                "scheduler": role_state("scheduler"),
                "monitor_worker": role_state("checks"),
                "notifications": role_state("notifications"),
                "last_heartbeat_at": last_any.isoformat() if last_any else None,
            },
            "region": get_settings().monitoring_region,
            "checked_at": now.isoformat(),
        }
    )


# ---------------------------------------------------------------- development mailbox
dev_router = APIRouter(prefix="/dev", tags=["dev"])


@dev_router.get("/mailbox")
def mailbox(to: str | None = None, db: Session = Depends(get_db)):
    """Local development only: read emails that were 'sent' without SMTP."""
    if get_settings().app_env != "development":
        raise AppError(404, "NOT_FOUND", "Not found.")
    stmt = select(EmailOutbox).order_by(EmailOutbox.created_at.desc()).limit(50)
    if to:
        stmt = stmt.where(EmailOutbox.to_address == to.lower())
    return ok(
        [
            {
                "id": str(m.id),
                "to": m.to_address,
                "subject": m.subject,
                "body_text": m.body_text,
                "category": m.category,
                "status": m.status,
                "created_at": m.created_at.isoformat(),
            }
            for m in db.execute(stmt).scalars()
        ]
    )


_ = _v_headers
