"""Liveness / readiness probes for load balancers, Docker healthchecks and uptime monitors.

    GET /api/v1/health/live   process is up (no dependencies) -> always 200
    GET /api/v1/health/ready  database reachable AND every worker role has a fresh heartbeat -> 200, else 503
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone

from fastapi import APIRouter
from fastapi.responses import JSONResponse
from sqlalchemy import func, select, text

from app.core.config import get_settings
from app.core.database import SessionLocal
from app.core.exceptions import ok
from app.models import WorkerHeartbeat

router = APIRouter(prefix="/health", tags=["health"])
WORKER_ROLES = ("scheduler", "checks", "notifications")


@router.get("/live")
def live():
    return ok({"status": "ok"})


@router.get("/ready")
def ready():
    s = get_settings()
    now = datetime.now(timezone.utc)
    checks: dict[str, dict] = {}
    db = SessionLocal()
    try:
        try:
            db.execute(text("SELECT 1"))
            checks["database"] = {"ok": True}
        except Exception:  # noqa: BLE001
            checks["database"] = {"ok": False, "error": "database unreachable"}
        if checks["database"]["ok"]:
            max_age = timedelta(seconds=s.worker_heartbeat_max_age_seconds)
            rows = dict(
                db.execute(
                    select(WorkerHeartbeat.role, func.max(WorkerHeartbeat.last_seen)).group_by(WorkerHeartbeat.role)
                ).all()
            )
            for role in WORKER_ROLES:
                last = rows.get(role)
                age = (now - last).total_seconds() if last else None
                checks[f"worker_{role}"] = {
                    "ok": last is not None and now - last <= max_age,
                    "last_seen": last.isoformat() if last else None,
                    "age_seconds": round(age, 1) if age is not None else None,
                }
    finally:
        db.close()
    healthy = all(c["ok"] for c in checks.values())
    body = {"success": healthy, "data": {"status": "ready" if healthy else "not_ready", "checks": checks, "checked_at": now.isoformat()}}
    return JSONResponse(status_code=200 if healthy else 503, content=body, headers={"Cache-Control": "no-store"})


# ---------------------------------------------------------------- Caddy on-demand TLS
edge_router = APIRouter(prefix="/edge", tags=["health"])


@edge_router.get("/tls-ask")
def tls_ask(domain: str = ""):
    """Caddy `on_demand_tls { ask ... }`: 200 only for hosts we serve (the app host or a VERIFIED client
    status-page domain), so nobody can make the server request certificates for arbitrary names."""
    from urllib.parse import urlparse

    from app.models import StatusPage

    d = domain.strip().lower().rstrip(".")
    if not d or len(d) > 253:
        return JSONResponse(status_code=404, content={"success": False})
    if d == (urlparse(get_settings().public_web_url).hostname or ""):
        return ok({"domain": d})
    db = SessionLocal()
    try:
        found = db.execute(
            select(StatusPage.id).where(func.lower(StatusPage.custom_domain) == d, StatusPage.domain_verified_at.is_not(None))
        ).first()
    finally:
        db.close()
    return ok({"domain": d}) if found else JSONResponse(status_code=404, content={"success": False})
