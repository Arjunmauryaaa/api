"""FastAPI application entry point."""
from __future__ import annotations

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import text

from app.core.config import get_settings
from app.core.database import get_engine
from app.core.exceptions import install_handlers, ok
from app.core.logging import setup_logging
from app.modules import analytics, auth, billing, clients, incidents, monitors, notifications, overview, public, reports, workspaces
from app.modules import imports as imports_module

API = "/api/v1"


def create_app() -> FastAPI:
    setup_logging()
    s = get_settings()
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
        allow_headers=["Content-Type", "X-Workspace-Id", "Authorization"],
    )
    install_handlers(app)

    @app.middleware("http")
    async def security_headers(request, call_next):
        resp = await call_next(request)
        resp.headers.setdefault("X-Content-Type-Options", "nosniff")
        resp.headers.setdefault("Cache-Control", "no-store")
        resp.headers.setdefault("X-Frame-Options", "DENY")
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
        public.dev_router,
        imports_module.router,
    ):
        app.include_router(r, prefix=API)

    @app.get(f"{API}/health")
    def health():
        with get_engine().connect() as c:
            c.execute(text("SELECT 1"))
        return ok({"status": "ok", "env": s.app_env})

    return app


app = create_app()
