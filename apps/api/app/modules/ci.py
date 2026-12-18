"""POST /api/v1/ci/run: run a project's checks (or an import) once from CI and get pass/fail per check.

Authenticated with a workspace API key that has the `checks:run` scope. Nothing is recorded and no
alerts are sent. Write methods (POST/PUT/PATCH/DELETE) never run unless the monitor itself is
configured with them AND the caller passes allow_writes=true. Rate limited per key.
"""
from __future__ import annotations

import time
import uuid
from typing import Literal

from fastapi import APIRouter, Depends
from pydantic import Field, model_validator
from sqlalchemy import select

from app.core.config import get_settings
from app.core.exceptions import AppError, bad_request, not_found, ok
from app.core.ratelimit import hit
from app.models import Monitor, Project
from app.modules.api_keys import KeyContext, api_key_auth
from app.modules.common import Schema, audit
from app.services.ci_runner import run_monitors, run_spec
from app.services.importers import ImportFailed
from app.services.importers.base import MAX_BYTES
from app.services.ssrf import BlockedDestination, DnsFailure, parse_target, resolve_safe

router = APIRouter(tags=["ci"])
MAX_CHECKS = 100


class CiRunIn(Schema):
    project_id: uuid.UUID | None = None
    monitor_ids: list[uuid.UUID] | None = Field(default=None, max_length=MAX_CHECKS)
    spec: str | None = Field(default=None, max_length=MAX_BYTES)  # OpenAPI / Postman / Insomnia / HAR / cURL text
    base_url: str | None = Field(default=None, max_length=500)
    allow_writes: bool = False
    fail_on: Literal["down", "degraded"] = "down"

    @model_validator(mode="after")
    def _check(self):
        if self.base_url and not self.base_url.lower().startswith(("http://", "https://")):
            raise ValueError("base_url must start with http:// or https://")
        return self


async def _check_base(url: str) -> None:
    try:
        await resolve_safe(parse_target(url))
    except BlockedDestination as e:
        raise AppError(400, "BLOCKED_DESTINATION", f"base_url: {e}")
    except DnsFailure as e:
        raise AppError(400, "DNS_ERROR", f"base_url: {e} Check the hostname.")
    except ValueError as e:
        raise bad_request("INVALID_URL", f"base_url: {e}")


@router.post("/ci/run")
async def ci_run(body: CiRunIn, kc: KeyContext = Depends(api_key_auth("checks:run"))):
    s = get_settings()
    hit(f"ci-run:{kc.key.id}", s.ci_runs_per_minute, 60)
    hit(f"ci-run-ws:{kc.ws_id}", s.ci_runs_per_minute * 3, 60)
    if body.base_url:
        await _check_base(body.base_url)
    started = time.monotonic()
    db = kc.db
    project = None
    pid = body.project_id or kc.key.project_id
    if kc.key.project_id and body.project_id and body.project_id != kc.key.project_id:
        raise AppError(403, "PROJECT_NOT_ALLOWED", "This API key is limited to another project.")

    if body.spec:
        try:
            title, checks = await run_spec(body.spec, base_url=body.base_url, fail_on=body.fail_on, limit=MAX_CHECKS)
        except ImportFailed as e:
            raise bad_request(e.code, e.message)
        source = {"type": "import", "title": title}
    else:
        if not pid:
            raise bad_request("PROJECT_REQUIRED", "Pass project_id (or use an API key limited to one project), or a spec.")
        project = db.get(Project, pid)
        if project is None or project.workspace_id != kc.ws_id or project.deleted_at is not None:
            raise not_found("Project")
        stmt = select(Monitor).where(Monitor.workspace_id == kc.ws_id, Monitor.project_id == project.id,
                                     Monitor.archived_at.is_(None), Monitor.setup_state == "ready")
        if body.monitor_ids:
            stmt = stmt.where(Monitor.id.in_(body.monitor_ids))
        monitors = list(db.execute(stmt.order_by(Monitor.name).limit(MAX_CHECKS)).scalars())
        if not monitors:
            raise bad_request("NO_CHECKS", "This project has no ready checks to run.")
        checks = await run_monitors(db, monitors, project, base_url=body.base_url, allow_writes=body.allow_writes,
                                    fail_on=body.fail_on)
        source = {"type": "project", "project_id": str(project.id), "project_name": project.name}

    passed = sum(1 for c in checks if c["status"] == "passed")
    failed = sum(1 for c in checks if c["status"] == "failed")
    skipped = sum(1 for c in checks if c["status"] == "skipped")
    audit(db, kc.ws_id, None, "ci.run", "project" if project else "import", project.id if project else None,
          f"CI run via key {kc.key.prefix}…: {passed} passed, {failed} failed, {skipped} skipped",
          {"base_url": body.base_url, "key_id": str(kc.key.id)})
    db.commit()
    summary = {"ok": failed == 0 and passed > 0, "total": len(checks), "passed": passed, "failed": failed,
               "skipped": skipped, "duration_ms": int((time.monotonic() - started) * 1000), "base_url": body.base_url}
    msg = ("All checks passed." if summary["ok"] else
           f"{failed} check(s) failed." if failed else "Nothing ran: every check was skipped.")
    return ok({"summary": summary, "source": source, "checks": checks}, msg)
