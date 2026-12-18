"""FastAPI application entry point."""
from __future__ import annotations

import logging
import time

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.core.config import get_settings
from app.core.database import get_engine
from app.core.exceptions import install_handlers, ok
from app.core.logging import setup_logging
from app.core.observability import REQUEST_ID_HEADER, init_sentry, new_request_id, request_id_var
from app.modules import health as health_module
from app.modules import analytics, auth, billing, clients, incidents, monitors, notifications, overview, public, reports, workspaces
from app.modules import imports as imports_module
from app.modules import agency as agency_module
from app.modules import account as account_module
from app.modules import api_keys as api_keys_module
from app.modules import ci as ci_module
from app.modules import dependencies as dependencies_module

API = "/api/v1"


def create_app() -> FastAPI:
    setup_logging()
    s = get_settings()
    init_sentry("api")
    app = FastAPI(
        title=f"{s.app_name} API",
        version="1.0.0",
        docs_url=f"{API}/docs" if s.app_env != "production" else None,
        openapi_url=f"{API}/openapi.json" if s.app_env != "production" else None,
        redoc_url=None,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=s.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PATCH", "PUT", "DELETE"],
        allow_headers=["Content-Type", "X-Workspace-Id", "Authorization", REQUEST_ID_HEADER],
        expose_headers=[REQUEST_ID_HEADER],
    )
    install_handlers(app)

    @app.middleware("http")
    async def security_headers(request, call_next):
        resp = await call_next(request)
        resp.headers.setdefault("X-Content-Type-Options", "nosniff")
        resp.headers.setdefault("Cache-Control", "no-store")
        resp.headers.setdefault("X-Frame-Options", "DENY")
        if s.app_env == "production":
            resp.headers.setdefault("Strict-Transport-Security", "max-age=63072000; includeSubDomains")
        return resp

    access_log = logging.getLogger("app.access")

    @app.middleware("http")
    async def request_id(request, call_next):
        rid = new_request_id(request.headers.get(REQUEST_ID_HEADER))
        token = request_id_var.set(rid)
        started = time.perf_counter()
        try:
            resp = await call_next(request)
        finally:
            request_id_var.reset(token)
        resp.headers[REQUEST_ID_HEADER] = rid
        if s.json_logs and not request.url.path.startswith(f"{API}/health"):
            access_log.info(
                "%s %s %s", request.method, request.url.path, resp.status_code,
                extra={"request_id": rid, "method": request.method, "path": request.url.path, "status": resp.status_code,
                       "duration_ms": round((time.perf_counter() - started) * 1000, 1)},
            )
        return resp

    for r in (
        auth.router,
        workspaces.router,
        clients.router,
        monitors.router,
        incidents.router,
        notifications.router,
        reports.router,
        reports.public_router,
        billing.router,
        overview.router,
        analytics.router,
        public.router,
        health_module.router,
        health_module.edge_router,
        imports_module.router,
        agency_module.router,
        agency_module.public_router,
        agency_module.dev_router,
        account_module.router,
        dependencies_module.router,
        api_keys_module.router,
        ci_module.router,
    ):
        app.include_router(r, prefix=API)
    if s.app_env != "production":  # dev mailbox does not exist at all in production
        app.include_router(public.dev_router, prefix=API)

    @app.get(f"{API}/health")
    def health():
        with get_engine().connect() as c:
            c.execute(text("SELECT 1"))
        return ok({"status": "ok", "env": s.app_env})

    return app


app = create_app()
