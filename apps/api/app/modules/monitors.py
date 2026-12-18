"""Monitors: CRUD, test requests, run-now, statistics, assertions, baselines, bulk actions."""
from __future__ import annotations

import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from fastapi import APIRouter, Depends, Query, Request
from pydantic import Field, field_validator, model_validator
from sqlalchemy import case, delete, func, or_, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.deps import WorkspaceContext, get_workspace_context
from app.core.exceptions import AppError, bad_request, conflict, not_found, ok
from app.core.ratelimit import hit
from app.core.security import encrypt_json, mask_secret
from app.models import (
    Client,
    Incident,
    Monitor,
    MonitorAssertion,
    MonitorBaseline,
    MonitorCredential,
    MonitorResponseSample,
    MonitorResult,
    NotificationChannel,
    Project,
)
from app.modules.common import Schema, audit, bucket_for, iso, paginate, resolve_range
from app.services import confirmation
from app.services.check_runner import build_probe_request, load_secret, run_check
from app.services.dependencies import CATALOG as DEPENDENCY_CATALOG
from app.services.diagnosis import from_probe as diagnose_probe
from app.services.diagnosis import from_stored as diagnose_stored
from app.services.entitlements import entitlements, require_capacity, require_feature, require_interval
from app.services.http_probe import probe
from app.services.response_validator import (
    OPERATORS,
    TYPES,
    Expectations,
    check_schema_valid,
    compare_shapes,
    evaluate,
    max_severity,
)
from app.services.ssrf import BlockedDestination, DnsFailure, parse_target, resolve_safe
from app.services.write_safety import DELETE_CONFIRM_MSG, WRITE_NOTE, confirmed, is_write, writes_allowed

router = APIRouter(tags=["monitors"])

INTERVALS = (60, 300, 600, 900, 1800, 3600)
METHODS = ("GET", "POST", "PUT", "PATCH", "DELETE", "HEAD")
_HEADER_NAME = re.compile(r"^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,100}$")
_SECRET_HEADER = re.compile(r"(?i)^(authorization|proxy-authorization|cookie)$")
_FORBIDDEN_HEADER = re.compile(r"(?i)^(host|content-length|transfer-encoding|connection|upgrade|te|trailer)$")


def _v_method(v: str) -> str:
    v = v.upper()
    if v not in METHODS:
        raise ValueError(f"Method must be one of {', '.join(METHODS)}")
    return v


def _v_headers(v):
    for h in v:
        if not _HEADER_NAME.match(h.name):
            raise ValueError(f"Invalid header name: {h.name!r}")
        if "\n" in h.value or "\r" in h.value:
            raise ValueError(f"Header {h.name} contains a line break")
        if _FORBIDDEN_HEADER.match(h.name):
            raise ValueError(f"Header {h.name} is managed automatically")
        if _SECRET_HEADER.match(h.name):
            raise ValueError(f"Put {h.name} credentials in the Authentication step so they are encrypted")
    return v


def _v_codes(v: list[int]) -> list[int]:
    for c in v:
        if not 100 <= c <= 599:
            raise ValueError("Status codes must be between 100 and 599")
    return sorted(set(v))


def _v_interval(v: int) -> int:
    if v not in INTERVALS:
        raise ValueError(f"Interval must be one of {INTERVALS} seconds")
    return v



# ---------------------------------------------------------------- schemas
class KV(Schema):
    name: str = Field(max_length=100)
    value: str = Field(default="", max_length=4000)


class AuthIn(Schema):
    type: Literal["none", "bearer", "basic", "api_key"] = "none"
    token: str | None = Field(default=None, max_length=4000)
    username: str | None = Field(default=None, max_length=300)
    password: str | None = Field(default=None, max_length=1000)
    header_name: str | None = Field(default=None, max_length=100)
    api_key: str | None = Field(default=None, max_length=4000)

    def secret(self) -> dict[str, str] | None:
        if self.type == "bearer" and self.token:
            return {"token": self.token}
        if self.type == "basic" and self.username is not None and self.password:
            return {"username": self.username, "password": self.password}
        if self.type == "api_key" and self.api_key:
            name = self.header_name or "X-API-Key"
            if not _HEADER_NAME.match(name):
                raise bad_request("INVALID_HEADER", "API key header name is invalid.")
            return {"header_name": name, "api_key": self.api_key}
        return None

    def hint(self) -> str:
        s = self.secret() or {}
        if self.type == "bearer":
            return f"Bearer {mask_secret(s.get('token', ''))}"
        if self.type == "basic":
            return f"{s.get('username', '')} / ••••••"
        if self.type == "api_key":
            return f"{s.get('header_name')}: {mask_secret(s.get('api_key', ''))}"
        return ""


class AssertionIn(Schema):
    source: Literal["body", "header"] = "body"
    path: str = Field(default="", max_length=300)
    operator: str
    expected: Any = None
    enabled: bool = True

    @field_validator("operator")
    @classmethod
    def _op(cls, v: str) -> str:
        if v not in OPERATORS:
            raise ValueError(f"Unknown operator. Use one of: {', '.join(sorted(OPERATORS))}")
        return v

    @model_validator(mode="after")
    def _check(self):
        if self.operator == "type" and self.expected not in TYPES:
            raise ValueError(f"Type must be one of {', '.join(sorted(TYPES))}")
        if self.operator == "matches":
            try:
                re.compile(str(self.expected or ""))
            except re.error as e:
                raise ValueError(f"Invalid regular expression: {e}")
        if self.operator == "between" and not (isinstance(self.expected, list) and len(self.expected) == 2):
            raise ValueError("Between needs [min, max]")
        if self.source == "body" and self.operator not in ("exists", "not_exists") and not self.path and self.operator != "type":
            pass  # root-level checks are allowed
        return self


class RequestConfig(Schema):
    url: str = Field(min_length=8, max_length=2000)
    method: str = Field(default="GET")
    headers: list[KV] = Field(default_factory=list, max_length=50)
    query_params: list[KV] = Field(default_factory=list, max_length=50)
    body: str | None = Field(default=None, max_length=100_000)
    body_content_type: str | None = Field(default=None, max_length=100)
    auth: AuthIn = Field(default_factory=AuthIn)
    timeout_ms: int = Field(default=10000, ge=1000, le=30000)

    @field_validator("method")
    @classmethod
    def _method(cls, v: str) -> str:
        return _v_method(v)

    @field_validator("headers")
    @classmethod
    def _headers(cls, v: list[KV]) -> list[KV]:
        return _v_headers(v)


class Expect(Schema):
    expected_statuses: list[int] = Field(default_factory=list, max_length=20)
    expected_content_type: str | None = Field(default=None, max_length=100)
    max_response_ms: int | None = Field(default=None, ge=50, le=60000)
    json_schema: dict[str, Any] | None = None
    assertions: list[AssertionIn] = Field(default_factory=list, max_length=50)

    @field_validator("expected_statuses")
    @classmethod
    def _codes(cls, v: list[int]) -> list[int]:
        return _v_codes(v)


class MonitorIn(RequestConfig, Expect):
    name: str = Field(min_length=1, max_length=160)
    project_id: uuid.UUID
    kind: Literal["api", "dependency"] = "api"
    interval_seconds: int = 300
    baseline_enabled: bool = False
    change_policy: Literal["ignore", "warn", "fail"] = "warn"
    failure_threshold: int = Field(default=1, ge=1, le=10)
    confirm_failures: bool = True  # re-check a failure (another location when available) before alerting
    degraded_creates_incident: bool = False
    notification_channel_ids: list[uuid.UUID] = Field(default_factory=list, max_length=20)
    # write methods (POST/PUT/PATCH/DELETE) only run on a schedule when explicitly confirmed;
    # DELETE needs confirm_delete as well. Unconfirmed write monitors are created paused.
    allow_writes: bool = False
    confirm_delete: bool = False

    @field_validator("interval_seconds")
    @classmethod
    def _interval(cls, v: int) -> int:
        return _v_interval(v)


class MonitorPatch(Schema):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    project_id: uuid.UUID | None = None
    kind: Literal["api", "dependency"] | None = None
    url: str | None = Field(default=None, min_length=8, max_length=2000)
    method: str | None = None
    headers: list[KV] | None = None
    query_params: list[KV] | None = None
    body: str | None = Field(default=None, max_length=100_000)
    body_content_type: str | None = None
    auth: AuthIn | None = None
    timeout_ms: int | None = Field(default=None, ge=1000, le=30000)
    interval_seconds: int | None = None
    expected_statuses: list[int] | None = None
    expected_content_type: str | None = None
    max_response_ms: int | None = Field(default=None, ge=50, le=60000)
    json_schema: dict[str, Any] | None = None
    assertions: list[AssertionIn] | None = None
    baseline_enabled: bool | None = None
    change_policy: Literal["ignore", "warn", "fail"] | None = None
    failure_threshold: int | None = Field(default=None, ge=1, le=10)
    confirm_failures: bool | None = None
    degraded_creates_incident: bool | None = None
    notification_channel_ids: list[uuid.UUID] | None = None
    allow_writes: bool | None = None
    confirm_delete: bool | None = None

    @field_validator("method")
    @classmethod
    def _method(cls, v):
        return _v_method(v) if v else v

    @field_validator("headers")
    @classmethod
    def _headers(cls, v):
        return _v_headers(v) if v else v

    @field_validator("expected_statuses")
    @classmethod
    def _codes(cls, v):
        return _v_codes(v) if v else v

    @field_validator("interval_seconds")
    @classmethod
    def _interval(cls, v):
        return _v_interval(v) if v else v


class TestIn(RequestConfig, Expect):
    monitor_id: uuid.UUID | None = None  # reuse stored credentials when auth secret is omitted


class BulkIn(Schema):
    ids: list[uuid.UUID] = Field(min_length=1, max_length=200)
    action: Literal["pause", "resume", "archive", "move"]
    project_id: uuid.UUID | None = None


class BaselineIn(Schema):
    result_id: uuid.UUID | None = None  # default: latest successful sample
    confirm: bool = False
    note: str | None = Field(default=None, max_length=300)


class DryRunIn(Schema):
    status_code: int = Field(default=200, ge=100, le=599)
    headers: dict[str, str] = Field(default_factory=dict)
    body: str = Field(max_length=500_000)
    latency_ms: int | None = None
    # Optional unsaved rules to test before saving; omitted = the monitor's saved expectations.
    assertions: list[AssertionIn] | None = Field(default=None, max_length=50)
    json_schema: dict[str, Any] | None = None


# ---------------------------------------------------------------- helpers
async def _check_destination(url: str) -> None:
    try:
        target = parse_target(url)
        await resolve_safe(target)
    except BlockedDestination as e:
        raise AppError(400, "BLOCKED_DESTINATION", str(e))
    except DnsFailure as e:
        raise AppError(400, "DNS_ERROR", f"{e} Check the hostname.")


def _validate_schema(schema: dict | None) -> None:
    if schema is not None:
        err = check_schema_valid(schema)
        if err:
            raise bad_request("INVALID_SCHEMA", err)


def _channels_ok(ctx: WorkspaceContext, ids: list[uuid.UUID]) -> list[str]:
    if not ids:
        return []
    found = set(
        ctx.db.execute(
            select(NotificationChannel.id).where(NotificationChannel.workspace_id == ctx.ws_id, NotificationChannel.id.in_(ids))
        ).scalars()
    )
    missing = [str(i) for i in ids if i not in found]
    if missing:
        raise bad_request("INVALID_CHANNEL", "One or more notification channels were not found.")
    return [str(i) for i in ids]


def _set_assertions(db: Session, m: Monitor, items: list[AssertionIn]) -> None:
    db.execute(delete(MonitorAssertion).where(MonitorAssertion.monitor_id == m.id))
    for i, a in enumerate(items):
        db.add(
            MonitorAssertion(
                workspace_id=m.workspace_id,
                monitor_id=m.id,
                source=a.source,
                path=a.path,
                operator=a.operator,
                expected=a.expected,
                enabled=a.enabled,
                position=i,
            )
        )


def _set_credentials(db: Session, m: Monitor, auth: AuthIn) -> None:
    existing = db.execute(select(MonitorCredential).where(MonitorCredential.monitor_id == m.id)).scalar_one_or_none()
    if auth.type == "none":
        if existing:
            db.delete(existing)
        m.auth_type = "none"
        return
    secret = auth.secret()
    if secret is None:
        if existing and existing.auth_type == auth.type:
            m.auth_type = auth.type
            return  # keep the stored secret (it is never sent back to the browser)
        raise bad_request("AUTH_INCOMPLETE", "Enter the credentials for the selected authentication type.")
    if existing:
        existing.auth_type = auth.type
        existing.encrypted_payload = encrypt_json(secret)
        existing.hint = auth.hint()
        existing.updated_at = datetime.now(timezone.utc)
    else:
        db.add(
            MonitorCredential(
                workspace_id=m.workspace_id,
                monitor_id=m.id,
                auth_type=auth.type,
                encrypted_payload=encrypt_json(secret),
                hint=auth.hint(),
            )
        )
    m.auth_type = auth.type


def _features_check(ctx: WorkspaceContext, json_schema: Any, baseline_enabled: bool | None) -> None:
    if json_schema:
        require_feature(ctx.db, ctx.ws_id, "schema_validation", "JSON Schema validation")
    if baseline_enabled:
        require_feature(ctx.db, ctx.ws_id, "response_comparison", "Response comparison")


def monitor_out(db: Session, m: Monitor, names: dict | None = None, full: bool = False) -> dict:
    names = names or {}
    out = {
        "id": str(m.id),
        "name": m.name,
        "kind": m.kind,
        "client_id": str(m.client_id),
        "client_name": names.get(m.client_id),
        "project_id": str(m.project_id),
        "project_name": names.get(m.project_id),
        "environment": names.get(("env", m.project_id)),
        "url": m.url,
        "method": m.method,
        "interval_seconds": m.interval_seconds,
        "status": "paused" if m.is_paused else m.status,
        "is_paused": m.is_paused,
        "last_checked_at": iso(m.last_checked_at),
        "next_check_at": iso(m.next_check_at) if not m.is_paused else None,
        "last_latency_ms": m.last_latency_ms,
        "last_status_code": m.last_status_code,
        "last_error": m.last_error,
        "consecutive_failures": m.consecutive_failures,
        "created_at": iso(m.created_at),
        "setup_state": m.setup_state,
        "setup_note": m.setup_note,
        "setup_auth": _setup_auth_public(m.setup_auth),
        "setup_step": m.setup_step,
        "confirm_failures": m.confirm_failures,
        "flaky_count": m.flaky_count,
        "dependency_key": m.dependency_key,
        "changes_data": is_write(m.method),
        "allow_writes": bool(m.allow_writes) if is_write(m.method) else False,
        "archived_at": iso(m.archived_at),
    }
    if full:
        cred = db.execute(select(MonitorCredential).where(MonitorCredential.monitor_id == m.id)).scalar_one_or_none()
        assertions = db.execute(
            select(MonitorAssertion).where(MonitorAssertion.monitor_id == m.id).order_by(MonitorAssertion.position)
        ).scalars()
        baseline = db.execute(
            select(MonitorBaseline).where(MonitorBaseline.monitor_id == m.id, MonitorBaseline.is_active.is_(True))
        ).scalar_one_or_none()
        out.update(
            {
                "headers": m.headers,
                "query_params": m.query_params,
                "body": m.body,
                "body_content_type": m.body_content_type,
                "auth": {
                    "type": m.auth_type,
                    "configured": cred is not None,
                    "hint": cred.hint if cred else "",
                    # header names are not secret; the key value never leaves the server
                    "header_name": _api_key_header(cred),
                },
                "timeout_ms": m.timeout_ms,
                "expected_statuses": m.expected_statuses,
                "expected_content_type": m.expected_content_type,
                "max_response_ms": m.max_response_ms,
                "json_schema": m.json_schema,
                "assertions": [
                    {
                        "id": str(a.id),
                        "source": a.source,
                        "path": a.path,
                        "operator": a.operator,
                        "expected": a.expected,
                        "enabled": a.enabled,
                    }
                    for a in assertions
                ],
                "baseline_enabled": m.baseline_enabled,
                "baseline": {
                    "id": str(baseline.id),
                    "approved_at": iso(baseline.created_at),
                    "fields": len(baseline.shape),
                    "note": baseline.note,
                }
                if baseline
                else None,
                "change_policy": m.change_policy,
                "failure_threshold": m.failure_threshold,
                "degraded_creates_incident": m.degraded_creates_incident,
                "notification_channel_ids": m.notification_channel_ids,
            }
        )
    return out


def _setup_auth_public(a: dict | None) -> dict | None:
    if not a:
        return None
    return {k: a.get(k) for k in ("type", "header_name", "label", "scheme_key", "requested_to", "requested_at", "needs_values") if k in a}


def _api_key_header(cred: MonitorCredential | None) -> str | None:
    if not cred or cred.auth_type != "api_key":
        return None
    try:
        from app.core.security import decrypt_json

        return decrypt_json(cred.encrypted_payload).get("header_name")
    except ValueError:
        return None


def _names(db: Session, monitors: list[Monitor]) -> dict:
    cids = {m.client_id for m in monitors}
    pids = {m.project_id for m in monitors}
    names: dict = {}
    if cids:
        names.update(dict(db.execute(select(Client.id, Client.name).where(Client.id.in_(cids))).all()))
    if pids:
        for pid, pname, env in db.execute(select(Project.id, Project.name, Project.environment).where(Project.id.in_(pids))):
            names[pid] = pname
            names[("env", pid)] = env
    return names


def _get_monitor(ctx: WorkspaceContext, monitor_id: str) -> Monitor:
    m = ctx.get_or_404(Monitor, monitor_id, "Monitor")
    if m.archived_at is not None:
        raise not_found("Monitor")
    return m


# ---------------------------------------------------------------- list / create
@router.get("/monitors")
def list_monitors(
    client_id: uuid.UUID | None = None,
    project_id: uuid.UUID | None = None,
    environment: str | None = Query(None, max_length=32),
    status: str | None = Query(None, pattern="^(operational|degraded|down|paused|pending|archived)$"),
    kind: str | None = Query(None, pattern="^(api|dependency)$"),
    setup_state: str | None = Query(None, pattern="^(ready|needs_credentials|needs_input|needs_setup)$"),
    q: str | None = Query(None, max_length=100),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    ctx: WorkspaceContext = Depends(get_workspace_context),
):
    archived = status == "archived"
    stmt = ctx.scope(select(Monitor).where(Monitor.archived_at.is_not(None) if archived else Monitor.archived_at.is_(None)), Monitor)
    if archived:
        status = None
    if client_id:
        stmt = stmt.where(Monitor.client_id == client_id)
    if project_id:
        stmt = stmt.where(Monitor.project_id == project_id)
    if environment:
        stmt = stmt.where(Monitor.project_id.in_(select(Project.id).where(Project.environment == environment.lower())))
    if kind:
        stmt = stmt.where(Monitor.kind == kind)
    if setup_state == "needs_setup":
        stmt = stmt.where(Monitor.setup_state != "ready")
    elif setup_state:
        stmt = stmt.where(Monitor.setup_state == setup_state)
    if status == "paused":
        stmt = stmt.where(Monitor.is_paused.is_(True))
    elif status:
        stmt = stmt.where(Monitor.is_paused.is_(False), Monitor.status == status)
    if q:
        like = f"%{q}%"
        stmt = stmt.where(or_(Monitor.name.ilike(like), Monitor.url.ilike(like)))
    order = case({"down": 0, "degraded": 1, "pending": 2, "operational": 3}, value=Monitor.status, else_=4)
    stmt = stmt.order_by(Monitor.is_paused, order, Monitor.name)
    rows, meta = paginate(ctx.db, stmt, page, page_size)
    names = _names(ctx.db, rows)
    return ok([monitor_out(ctx.db, m, names) for m in rows], meta=meta)


async def create_monitor_record(
    ctx: WorkspaceContext,
    body: MonitorIn,
    *,
    setup_state: str = "ready",
    setup_auth: dict | None = None,
    setup_note: str | None = None,
    check_capacity: bool = True,
    project: Project | None = None,
    channels: list[str] | None = None,
    destination_checked: bool = False,
) -> Monitor:
    """Validate + create one monitor (no commit). Shared by POST /monitors and API imports.

    A monitor created with setup_state="needs_credentials" is paused and never scheduled; its auth
    type is recorded but no secret is stored until a developer adds it.
    """
    project = project or ctx.get_or_404(Project, body.project_id, "Project")
    if check_capacity:
        require_capacity(ctx.db, ctx.ws_id, "monitors")
    require_interval(ctx.db, ctx.ws_id, body.interval_seconds)
    _features_check(ctx, body.json_schema, body.baseline_enabled)
    _validate_schema(body.json_schema)
    if channels is None:
        channels = _channels_ok(ctx, body.notification_channel_ids)
    if not destination_checked:
        await _check_destination(body.url)
    waiting = setup_state != "ready"
    writes_ok = confirmed(body.method, body.allow_writes, body.confirm_delete)
    hold_write = is_write(body.method) and not writes_ok
    m = Monitor(
        workspace_id=ctx.ws_id,
        client_id=project.client_id,
        project_id=project.id,
        name=body.name,
        kind=body.kind,
        url=body.url.strip(),
        method=body.method,
        headers=[h.model_dump() for h in body.headers],
        query_params=[h.model_dump() for h in body.query_params],
        body=body.body or None,
        body_content_type=body.body_content_type,
        timeout_ms=body.timeout_ms,
        interval_seconds=body.interval_seconds,
        expected_statuses=body.expected_statuses,
        expected_content_type=body.expected_content_type or None,
        max_response_ms=body.max_response_ms,
        json_schema=body.json_schema,
        baseline_enabled=body.baseline_enabled,
        change_policy=body.change_policy,
        failure_threshold=body.failure_threshold,
        confirm_failures=body.confirm_failures,
        degraded_creates_incident=body.degraded_creates_incident,
        notification_channel_ids=channels,
        status="paused" if waiting or hold_write else "pending",
        is_paused=waiting or hold_write,
        next_check_at=None if waiting or hold_write else datetime.now(timezone.utc),  # first check right away
        created_by=ctx.user.id,
        setup_state=setup_state,
        setup_note=setup_note if waiting or not hold_write else WRITE_NOTE,
        setup_auth=setup_auth,
        allow_writes=writes_ok,
    )
    ctx.db.add(m)
    ctx.db.flush()
    if waiting:
        m.auth_type = body.auth.type
    else:
        _set_credentials(ctx.db, m, body.auth)
    _set_assertions(ctx.db, m, body.assertions)
    return m


def require_ready(m: Monitor) -> None:
    if m.setup_state == "needs_input":
        raise conflict(
            "NEEDS_INPUT",
            "This monitor is waiting for a few details (like an ID). Complete its setup (or ask a developer) and it starts automatically.",
        )
    if m.setup_state != "ready":
        raise conflict(
            "NEEDS_CREDENTIALS",
            "This monitor is waiting for sign-in details. Add the credentials (or ask a developer) and it starts automatically.",
        )


def require_writes_confirmed(m: Monitor) -> None:
    if not writes_allowed(m):
        raise conflict(
            "WRITES_NOT_CONFIRMED",
            f"{m.name}: {WRITE_NOTE} Turn it on from the monitor page first.",
            {"monitor_id": str(m.id), "method": m.method},
        )


def _apply_write_confirmation(m: Monitor, data: dict, method_before: str) -> None:
    """PATCH: set/clear the write confirmation; a method change to a write method needs a new one."""
    if "allow_writes" in data and data["allow_writes"] is not None:
        if data["allow_writes"] and is_write(m.method):
            if not confirmed(m.method, True, data.get("confirm_delete")):
                raise bad_request("DELETE_CONFIRM_REQUIRED", DELETE_CONFIRM_MSG)
            m.allow_writes = True
        else:
            m.allow_writes = False
    elif m.method != method_before and is_write(m.method):
        m.allow_writes = False
    if not writes_allowed(m) and not m.is_paused:
        m.is_paused, m.status, m.next_check_at = True, "paused", None
        m.setup_note = WRITE_NOTE


@router.post("/monitors", status_code=201)
async def create_monitor(body: MonitorIn, request: Request, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    hit(f"monitor-create:{ctx.ws_id}", 60, 3600)  # abuse guard
    m = await create_monitor_record(ctx, body)
    audit(ctx.db, ctx.ws_id, ctx.user.id, "monitor.created", "monitor", m.id, f"Created monitor {m.name}")
    ctx.db.commit()
    msg = ("Monitor created and paused: " + WRITE_NOTE) if not writes_allowed(m) else "Monitor created. The first check runs within seconds."
    return ok(monitor_out(ctx.db, m, _names(ctx.db, [m]), full=True), msg)


@router.post("/monitors/test")
async def test_request(body: TestIn, request: Request, ctx: WorkspaceContext = Depends(get_workspace_context)):
    """Send a one-off request with the given configuration (wizard step 6). Nothing is saved."""
    ctx.require("monitor.run")
    hit(f"monitor-test:{ctx.user.id}", 20, 60)
    _validate_schema(body.json_schema)
    secret = body.auth.secret()
    if secret is None and body.auth.type != "none" and body.monitor_id:
        m = _get_monitor(ctx, str(body.monitor_id))
        secret = load_secret(ctx.db, m) if m.auth_type == body.auth.type else None
    req = build_probe_request(
        url=body.url,
        method=body.method,
        headers=[h.model_dump() for h in body.headers],
        query_params=[h.model_dump() for h in body.query_params],
        body=body.body,
        body_content_type=body.body_content_type,
        timeout_ms=body.timeout_ms,
        auth_type=body.auth.type,
        secret=secret,
    )
    res = await probe(req)
    exp = Expectations(
        expected_statuses=body.expected_statuses,
        expected_content_type=body.expected_content_type,
        max_response_ms=body.max_response_ms,
        json_schema=body.json_schema,
        assertions=[a.model_dump() for a in body.assertions],
    )
    ev = evaluate(
        transport_ok=res.ok,
        error_type=res.error_type,
        error_message=res.error_message,
        status_code=res.status_code,
        latency_ms=res.latency_ms,
        headers=res.headers,
        body=res.body,
        truncated=res.truncated,
        exp=exp,
    )
    return ok(
        {
            "response": res.public_dict(65536),
            "outcome": ev.outcome,
            "validation_passed": ev.validation_passed,
            "failures": ev.failures,
            "reason": ev.reason,
            "fields_detected": len(ev.shape or {}),
            "diagnosis": diagnose_probe(res, ev, timeout_ms=body.timeout_ms, max_response_ms=body.max_response_ms,
                                        auth_type=body.auth.type, url=body.url, method=body.method),
        }
    )


# ---------------------------------------------------------------- read / update / delete
@router.get("/monitors/{monitor_id}")
def get_monitor(monitor_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    m = _get_monitor(ctx, monitor_id)
    out = monitor_out(ctx.db, m, _names(ctx.db, [m]), full=True)
    inc = ctx.db.execute(
        select(Incident).where(Incident.monitor_id == m.id, Incident.status.in_(("open", "acknowledged", "investigating")))
    ).scalar_one_or_none()
    out["active_incident"] = {"id": str(inc.id), "title": inc.title, "status": inc.status, "started_at": iso(inc.started_at)} if inc else None
    out["history_days"] = entitlements(ctx.db, ctx.ws_id)["limits"]["history_days"]
    out["region"] = get_settings().monitoring_region
    out["last_failure"], out["current_streak"] = failure_context(ctx.db, m)
    out["check_locations"] = confirmation.locations_summary(ctx.db, m)
    out["flaky"] = confirmation.flaky_summary(ctx.db, m)
    out["awaiting_confirmation"] = m.confirm_pending_result_id is not None
    dep = DEPENDENCY_CATALOG.get(m.dependency_key or "")
    out["dependency"] = {k: dep[k] for k in ("key", "name", "category", "status_page", "note")} if dep else None
    return ok(out)


@router.patch("/monitors/{monitor_id}")
async def patch_monitor(monitor_id: str, body: MonitorPatch, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    m = _get_monitor(ctx, monitor_id)
    data = body.model_dump(exclude_unset=True)
    method_before = m.method
    if "interval_seconds" in data and data["interval_seconds"]:
        require_interval(ctx.db, ctx.ws_id, data["interval_seconds"])
    _features_check(
        ctx,
        data.get("json_schema") if data.get("json_schema") != m.json_schema else None,
        data.get("baseline_enabled") if data.get("baseline_enabled") and not m.baseline_enabled else None,
    )
    if "json_schema" in data:
        _validate_schema(data["json_schema"])
    if data.get("url") and data["url"] != m.url:
        await _check_destination(data["url"])
    if data.get("project_id") and data["project_id"] != m.project_id:
        p = ctx.get_or_404(Project, data["project_id"], "Project")
        m.project_id, m.client_id = p.id, p.client_id
    if "notification_channel_ids" in data and data["notification_channel_ids"] is not None:
        m.notification_channel_ids = _channels_ok(ctx, body.notification_channel_ids or [])
    simple = (
        "name", "kind", "url", "method", "body", "body_content_type", "timeout_ms", "interval_seconds",
        "expected_statuses", "expected_content_type", "max_response_ms", "json_schema", "baseline_enabled",
        "change_policy", "failure_threshold", "degraded_creates_incident", "confirm_failures",
    )
    for k in simple:
        if k in data:
            v = data[k]
            if v is None and k in ("name", "kind", "url", "method", "timeout_ms", "interval_seconds", "expected_statuses",
                                   "baseline_enabled", "change_policy", "failure_threshold", "degraded_creates_incident",
                                   "confirm_failures"):
                continue
            setattr(m, k, v)
    if body.headers is not None:
        m.headers = [h.model_dump() for h in body.headers]
    if body.query_params is not None:
        m.query_params = [h.model_dump() for h in body.query_params]
    if body.auth is not None:
        _set_credentials(ctx.db, m, body.auth)
    if body.assertions is not None:
        _set_assertions(ctx.db, m, body.assertions)
    _apply_write_confirmation(m, data, method_before)
    if "interval_seconds" in data and not m.is_paused:
        m.next_check_at = min(m.next_check_at or datetime.now(timezone.utc), datetime.now(timezone.utc) + timedelta(seconds=m.interval_seconds))
    audit(ctx.db, ctx.ws_id, ctx.user.id, "monitor.updated", "monitor", m.id, f"Updated monitor {m.name}",
          {"fields": sorted(k for k in data if k != "auth")})
    ctx.db.commit()
    return get_monitor(str(m.id), ctx)


@router.delete("/monitors/{monitor_id}")
def archive_monitor(monitor_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    m = _get_monitor(ctx, monitor_id)
    m.archived_at = datetime.now(timezone.utc)
    m.is_paused = True
    for inc in ctx.db.execute(
        select(Incident).where(Incident.monitor_id == m.id, Incident.status.in_(("open", "acknowledged", "investigating")))
    ).scalars():
        inc.status = "closed"
        inc.resolved_at = datetime.now(timezone.utc)
        inc.duration_seconds = int((inc.resolved_at - inc.started_at).total_seconds())
        inc.resolution_note = "Monitor archived"
    audit(ctx.db, ctx.ws_id, ctx.user.id, "monitor.archived", "monitor", m.id, f"Archived monitor {m.name}")
    ctx.db.commit()
    return ok(None, "Monitor archived. Its history is kept for reports.")


@router.post("/monitors/{monitor_id}/pause")
def pause(monitor_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    m = _get_monitor(ctx, monitor_id)
    m.is_paused = True
    m.status = "paused"
    audit(ctx.db, ctx.ws_id, ctx.user.id, "monitor.paused", "monitor", m.id, f"Paused {m.name}")
    ctx.db.commit()
    return ok(monitor_out(ctx.db, m, _names(ctx.db, [m])), "Monitor paused.")


@router.post("/monitors/{monitor_id}/resume")
def resume(monitor_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    m = _get_monitor(ctx, monitor_id)
    require_ready(m)
    require_writes_confirmed(m)
    require_interval(ctx.db, ctx.ws_id, m.interval_seconds)
    m.is_paused = False
    m.status = "pending"
    m.consecutive_failures = 0
    m.next_check_at = datetime.now(timezone.utc)
    audit(ctx.db, ctx.ws_id, ctx.user.id, "monitor.resumed", "monitor", m.id, f"Resumed {m.name}")
    ctx.db.commit()
    return ok(monitor_out(ctx.db, m, _names(ctx.db, [m])), "Monitor resumed.")


class AllowWritesIn(Schema):
    allow: bool = True
    confirm_delete: bool = False  # required (true) to schedule a DELETE
    resume: bool = True  # start checking right away


@router.post("/monitors/{monitor_id}/allow-writes")
def allow_writes(monitor_id: str, body: AllowWritesIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    """Explicitly allow (or stop) a POST/PUT/PATCH/DELETE monitor running on a schedule."""
    ctx.require("manage")
    m = _get_monitor(ctx, monitor_id)
    if not is_write(m.method):
        raise bad_request("NOT_A_WRITE", "This monitor only reads data; it doesn't need a confirmation.")
    if not body.allow:
        m.allow_writes = False
        m.is_paused, m.status, m.next_check_at = True, "paused", None
        audit(ctx.db, ctx.ws_id, ctx.user.id, "monitor.writes_disallowed", "monitor", m.id, f"Stopped scheduled {m.method} for {m.name}")
        ctx.db.commit()
        return ok(monitor_out(ctx.db, m, _names(ctx.db, [m])), "Paused. It won't change data on a schedule.")
    if not confirmed(m.method, True, body.confirm_delete):
        raise bad_request("DELETE_CONFIRM_REQUIRED", DELETE_CONFIRM_MSG)
    m.allow_writes = True
    if m.setup_note == WRITE_NOTE:
        m.setup_note = None
    started = False
    if body.resume and m.is_paused and m.setup_state == "ready":
        require_interval(ctx.db, ctx.ws_id, m.interval_seconds)
        m.is_paused, m.status, m.consecutive_failures = False, "pending", 0
        m.next_check_at = datetime.now(timezone.utc)
        started = True
    audit(ctx.db, ctx.ws_id, ctx.user.id, "monitor.writes_allowed", "monitor", m.id,
          f"Allowed scheduled {m.method} for {m.name}", {"method": m.method, "confirm_delete": bool(body.confirm_delete)})
    ctx.db.commit()
    return ok(monitor_out(ctx.db, m, _names(ctx.db, [m])),
              "Turned on. It runs on its schedule and changes data each time." if started else "Allowed to change data on a schedule.")


# ---------------------------------------------------------------- archived monitors
@router.get("/monitors-archived")
def list_archived(
    q: str | None = Query(None, max_length=100),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    ctx: WorkspaceContext = Depends(get_workspace_context),
):
    stmt = ctx.scope(select(Monitor).where(Monitor.archived_at.is_not(None)), Monitor)
    if q:
        like = f"%{q}%"
        stmt = stmt.where(or_(Monitor.name.ilike(like), Monitor.url.ilike(like)))
    rows, meta = paginate(ctx.db, stmt.order_by(Monitor.archived_at.desc()), page, page_size)
    names = _names(ctx.db, rows)
    return ok([monitor_out(ctx.db, m, names) for m in rows], meta=meta)


def _get_archived(ctx: WorkspaceContext, monitor_id: str) -> Monitor:
    m = ctx.get_or_404(Monitor, monitor_id, "Monitor")
    if m.archived_at is None:
        raise not_found("Archived monitor")
    return m


@router.post("/monitors/{monitor_id}/restore")
def restore_monitor(monitor_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    """Bring an archived monitor back. It comes back paused; resume it when ready."""
    ctx.require("manage")
    m = _get_archived(ctx, monitor_id)
    require_capacity(ctx.db, ctx.ws_id, "monitors")
    if ctx.db.get(Project, m.project_id) is None:
        raise conflict("PROJECT_GONE", "Its project no longer exists.")
    m.archived_at = None
    m.is_paused, m.status, m.next_check_at = True, "paused", None
    m.consecutive_failures = 0
    audit(ctx.db, ctx.ws_id, ctx.user.id, "monitor.restored", "monitor", m.id, f"Restored monitor {m.name}")
    ctx.db.commit()
    return ok(monitor_out(ctx.db, m, _names(ctx.db, [m])), "Monitor restored. It's paused: resume it to start checking.")


@router.delete("/monitors/{monitor_id}/permanent")
def purge_monitor(monitor_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    """Delete an archived monitor and all of its history for good."""
    ctx.require("manage")
    m = _get_archived(ctx, monitor_id)
    name = m.name
    ctx.db.delete(m)
    audit(ctx.db, ctx.ws_id, ctx.user.id, "monitor.deleted", "monitor", monitor_id, f"Permanently deleted monitor {name}")
    ctx.db.commit()
    return ok(None, "Monitor and its history deleted permanently.")


@router.post("/monitors/{monitor_id}/run-now")
async def run_now(monitor_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("monitor.run")
    m = _get_monitor(ctx, monitor_id)
    require_ready(m)
    require_writes_confirmed(m)
    hit(f"run-now:{m.id}", 6, 60)
    result = await run_check(ctx.db, m.id, trigger="manual")
    if result is None:
        raise conflict("CHECK_SKIPPED", "The check could not run.")
    return ok(result_out(result, m), "Check completed.")


# ---------------------------------------------------------------- results & statistics
def result_diagnosis(r: MonitorResult, monitor: Monitor | None = None, sample: MonitorResponseSample | None = None) -> dict | None:
    """Stored diagnosis, or one computed on the fly for older rows (best effort)."""
    if r.diagnosis is not None or r.outcome == "up":
        return r.diagnosis
    try:
        return diagnose_stored(r, monitor, sample)
    except Exception:  # noqa: BLE001 - never fail a listing because of an old row
        return None


def result_out(r: MonitorResult, monitor: Monitor | None = None, sample: MonitorResponseSample | None = None) -> dict:
    return {
        "id": str(r.id),
        "checked_at": iso(r.checked_at),
        "trigger": r.trigger,
        "outcome": r.outcome,
        "status_code": r.status_code,
        "latency_ms": r.latency_ms,
        "timings": {"dns_ms": r.dns_ms, "connect_ms": r.connect_ms, "tls_ms": r.tls_ms, "ttfb_ms": r.ttfb_ms},
        "response_bytes": r.response_bytes,
        "error_type": r.error_type,
        "error_message": r.error_message,
        "validation_passed": r.validation_passed,
        "failures": r.failures,
        "change_severity": r.change_severity,
        "changes": r.changes,
        "region": r.region,
        "confirmation": r.confirmation,
        "confirmation_region": r.confirmation_region,
        "diagnosis": result_diagnosis(r, monitor, sample),
    }


def _samples_for(db: Session, rows: list[MonitorResult]) -> dict:
    ids = [r.id for r in rows if r.diagnosis is None and r.outcome != "up"]
    if not ids:
        return {}
    return {
        smp.result_id: smp
        for smp in db.execute(select(MonitorResponseSample).where(MonitorResponseSample.result_id.in_(ids))).scalars()
    }


@router.get("/monitors/{monitor_id}/results")
def results(
    monitor_id: str,
    range: str | None = Query("24h"),
    start: str | None = None,
    end: str | None = None,
    outcome: str | None = Query(None, pattern="^(up|degraded|down)$"),
    page: int = Query(1, ge=1),
    page_size: int = Query(50, ge=1, le=200),
    ctx: WorkspaceContext = Depends(get_workspace_context),
):
    m = _get_monitor(ctx, monitor_id)
    s, e = resolve_range(range, start, end, entitlements(ctx.db, ctx.ws_id)["limits"]["history_days"])
    stmt = (
        select(MonitorResult)
        .where(MonitorResult.monitor_id == m.id, MonitorResult.checked_at >= s, MonitorResult.checked_at <= e)
        .order_by(MonitorResult.checked_at.desc())
    )
    if outcome:
        stmt = stmt.where(MonitorResult.outcome == outcome)
    rows, meta = paginate(ctx.db, stmt, page, page_size)
    samples = _samples_for(ctx.db, rows)
    return ok([result_out(r, m, samples.get(r.id)) for r in rows], meta=meta)


@router.get("/monitors/{monitor_id}/results/{result_id}")
def result_detail(monitor_id: str, result_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    m = _get_monitor(ctx, monitor_id)
    try:
        rid = uuid.UUID(result_id)
    except ValueError:
        raise not_found("Result")
    r = ctx.db.execute(
        select(MonitorResult).where(MonitorResult.id == rid, MonitorResult.monitor_id == m.id, MonitorResult.workspace_id == ctx.ws_id)
    ).scalar_one_or_none()
    if r is None:
        raise not_found("Result")
    smp = ctx.db.execute(select(MonitorResponseSample).where(MonitorResponseSample.result_id == r.id)).scalar_one_or_none()
    out = result_out(r, m, smp)
    out["monitor_id"] = str(m.id)
    return ok(out)


LAST_FAILURE_WINDOW = timedelta(days=7)


def failure_context(db: Session, m: Monitor) -> tuple[dict | None, dict]:
    """-> (last_failure, current_streak) for the monitor detail page."""
    latest = db.execute(
        select(MonitorResult).where(MonitorResult.monitor_id == m.id).order_by(MonitorResult.checked_at.desc()).limit(1)
    ).scalar_one_or_none()
    last_fail = db.execute(
        select(MonitorResult)
        .where(MonitorResult.monitor_id == m.id, MonitorResult.outcome != "up")
        .order_by(MonitorResult.checked_at.desc())
        .limit(1)
    ).scalar_one_or_none()
    last_ok_at = db.execute(
        select(func.max(MonitorResult.checked_at)).where(MonitorResult.monitor_id == m.id, MonitorResult.outcome == "up")
    ).scalar_one_or_none()
    streak: dict = {"state": "none", "count": 0, "since": None}
    if latest is not None:
        failing_now = latest.outcome != "up"
        if failing_now:
            # streak of non-up checks since the last up one
            q = select(func.count(), func.min(MonitorResult.checked_at)).where(
                MonitorResult.monitor_id == m.id, MonitorResult.outcome != "up"
            )
            if last_ok_at is not None:
                q = q.where(MonitorResult.checked_at > last_ok_at)
            n, since = db.execute(q).one()
            streak = {"state": "failing", "count": n, "since": iso(since)}
        else:
            q = select(func.count(), func.min(MonitorResult.checked_at)).where(
                MonitorResult.monitor_id == m.id, MonitorResult.outcome == "up"
            )
            if last_fail is not None:
                q = q.where(MonitorResult.checked_at > last_fail.checked_at)
            n, since = db.execute(q).one()
            streak = {"state": "passing", "count": n, "since": iso(since)}
    if last_fail is None:
        return None, streak
    failing_now = latest is not None and latest.outcome != "up"
    if not failing_now and last_fail.checked_at < datetime.now(timezone.utc) - LAST_FAILURE_WINDOW:
        return None, streak
    # first failure of the streak that contains last_fail
    prev_ok = db.execute(
        select(func.max(MonitorResult.checked_at)).where(
            MonitorResult.monitor_id == m.id, MonitorResult.outcome == "up", MonitorResult.checked_at < last_fail.checked_at
        )
    ).scalar_one_or_none()
    q = select(func.count(), func.min(MonitorResult.checked_at)).where(
        MonitorResult.monitor_id == m.id, MonitorResult.outcome != "up", MonitorResult.checked_at <= last_fail.checked_at
    )
    if prev_ok is not None:
        q = q.where(MonitorResult.checked_at > prev_ok)
    n, since = db.execute(q).one()
    smp = None
    if last_fail.diagnosis is None:
        smp = db.execute(select(MonitorResponseSample).where(MonitorResponseSample.result_id == last_fail.id)).scalar_one_or_none()
    return {
        "result_id": str(last_fail.id),
        "checked_at": iso(last_fail.checked_at),
        "outcome": last_fail.outcome,
        "diagnosis": result_diagnosis(last_fail, m, smp),
        "consecutive_failures": n,
        "failing_since": iso(since),
        "last_success_at": iso(last_ok_at),
        "ongoing": failing_now,
    }, streak


def stats_for(db: Session, where: list, start: datetime, end: datetime) -> dict:
    agg = db.execute(
        select(
            func.count(),
            func.count().filter(MonitorResult.outcome == "up"),
            func.count().filter(MonitorResult.outcome == "degraded"),
            func.count().filter(MonitorResult.outcome == "down"),
            func.avg(MonitorResult.latency_ms),
            func.percentile_cont(0.95).within_group(MonitorResult.latency_ms),
            func.max(MonitorResult.latency_ms),
        ).where(*where, MonitorResult.checked_at >= start, MonitorResult.checked_at <= end)
    ).one()
    total, up, deg, down, avg, p95, mx = agg
    unit = bucket_for(start, end)
    bucket = func.date_trunc(unit, MonitorResult.checked_at).label("bucket")
    series = [
        {
            "time": iso(b),
            "avg_latency_ms": round(a) if a is not None else None,
            "up": u,
            "degraded": d,
            "down": dn,
            "uptime_pct": round(100 * (u + d) / t, 3) if t else None,
        }
        for b, a, u, d, dn, t in db.execute(
            select(
                bucket,
                func.avg(MonitorResult.latency_ms),
                func.count().filter(MonitorResult.outcome == "up"),
                func.count().filter(MonitorResult.outcome == "degraded"),
                func.count().filter(MonitorResult.outcome == "down"),
                func.count(),
            )
            .where(*where, MonitorResult.checked_at >= start, MonitorResult.checked_at <= end)
            .group_by(bucket)
            .order_by(bucket)
        )
    ]
    return {
        "range_start": iso(start),
        "range_end": iso(end),
        "bucket": unit,
        "total_checks": total,
        "up": up,
        "degraded": deg,
        "down": down,
        "uptime_pct": round(100 * (up + deg) / total, 3) if total else None,
        "avg_latency_ms": round(avg) if avg is not None else None,
        "p95_latency_ms": round(p95) if p95 is not None else None,
        "max_latency_ms": mx,
        "series": series,
    }


@router.get("/monitors/{monitor_id}/statistics")
def statistics(
    monitor_id: str,
    range: str | None = Query("24h"),
    start: str | None = None,
    end: str | None = None,
    ctx: WorkspaceContext = Depends(get_workspace_context),
):
    m = _get_monitor(ctx, monitor_id)
    s, e = resolve_range(range, start, end, entitlements(ctx.db, ctx.ws_id)["limits"]["history_days"])
    data = stats_for(ctx.db, [MonitorResult.monitor_id == m.id], s, e)
    data["incidents"] = ctx.db.execute(
        select(func.count()).select_from(Incident).where(Incident.monitor_id == m.id, Incident.started_at >= s, Incident.started_at <= e)
    ).scalar_one()
    return ok(data)


@router.get("/monitors/{monitor_id}/response-history")
def response_history(
    monitor_id: str,
    page: int = Query(1, ge=1),
    page_size: int = Query(20, ge=1, le=100),
    ctx: WorkspaceContext = Depends(get_workspace_context),
):
    m = _get_monitor(ctx, monitor_id)
    stmt = (
        select(MonitorResponseSample)
        .where(MonitorResponseSample.monitor_id == m.id)
        .order_by(MonitorResponseSample.captured_at.desc())
    )
    rows, meta = paginate(ctx.db, stmt, page, page_size)
    results_by_id = {
        r.id: r
        for r in ctx.db.execute(select(MonitorResult).where(MonitorResult.id.in_([s.result_id for s in rows]))).scalars()
    } if rows else {}
    out = []
    for s in rows:
        r = results_by_id.get(s.result_id)
        out.append(
            {
                "id": str(s.id),
                "result_id": str(s.result_id),
                "captured_at": iso(s.captured_at),
                "status_code": r.status_code if r else None,
                "outcome": r.outcome if r else None,
                "content_type": s.content_type,
                "headers": s.headers,
                "body_excerpt": s.body_excerpt,
                "body_retained": s.body_excerpt is not None,
                "truncated": s.truncated,
                "shape": s.shape,
                "change_severity": r.change_severity if r else None,
                "changes": r.changes if r else [],
            }
        )
    return ok(out, meta=meta)


# ---------------------------------------------------------------- assertions
@router.get("/monitors/{monitor_id}/assertions")
def list_assertions(monitor_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    m = _get_monitor(ctx, monitor_id)
    return ok(monitor_out(ctx.db, m, full=True)["assertions"])


@router.post("/monitors/{monitor_id}/assertions", status_code=201)
def add_assertion(monitor_id: str, body: AssertionIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    m = _get_monitor(ctx, monitor_id)
    count = ctx.db.execute(select(func.count()).select_from(MonitorAssertion).where(MonitorAssertion.monitor_id == m.id)).scalar_one()
    if count >= 50:
        raise bad_request("TOO_MANY_ASSERTIONS", "A monitor can have at most 50 assertions.")
    a = MonitorAssertion(workspace_id=ctx.ws_id, monitor_id=m.id, position=count, **body.model_dump())
    ctx.db.add(a)
    ctx.db.commit()
    return ok({"id": str(a.id), **body.model_dump()}, "Assertion added.")


@router.patch("/assertions/{assertion_id}")
def patch_assertion(assertion_id: str, body: AssertionIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    a = ctx.get_or_404(MonitorAssertion, assertion_id, "Assertion")
    _get_monitor(ctx, str(a.monitor_id))
    for k, v in body.model_dump().items():
        setattr(a, k, v)
    ctx.db.commit()
    return ok({"id": str(a.id), **body.model_dump()}, "Assertion updated.")


@router.delete("/assertions/{assertion_id}")
def delete_assertion(assertion_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    a = ctx.get_or_404(MonitorAssertion, assertion_id, "Assertion")
    _get_monitor(ctx, str(a.monitor_id))
    ctx.db.delete(a)
    ctx.db.commit()
    return ok(None, "Assertion removed.")


@router.post("/monitors/{monitor_id}/validate")
def dry_run(monitor_id: str, body: DryRunIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    """Validate a pasted sample response against this monitor's saved expectations (no network)."""
    from app.services.check_runner import expectations_for

    m = _get_monitor(ctx, monitor_id)
    exp = expectations_for(ctx.db, m)
    if body.assertions is not None:
        exp.assertions = [a.model_dump() for a in body.assertions]
    if body.json_schema is not None:
        _validate_schema(body.json_schema)
        exp.json_schema = body.json_schema or None
    ev = evaluate(
        transport_ok=True,
        error_type=None,
        error_message=None,
        status_code=body.status_code,
        latency_ms=body.latency_ms,
        headers={k.lower(): v for k, v in body.headers.items()} or {"content-type": "application/json"},
        body=body.body.encode(),
        truncated=False,
        exp=exp,
    )
    return ok(
        {
            "outcome": ev.outcome,
            "validation_passed": ev.validation_passed,
            "failures": ev.failures,
            "changes": ev.changes,
            "change_severity": ev.change_severity,
            "reason": ev.reason,
        }
    )


# ---------------------------------------------------------------- baselines
def _latest_sample(db: Session, m: Monitor, result_id: uuid.UUID | None) -> MonitorResponseSample:
    stmt = select(MonitorResponseSample).where(MonitorResponseSample.monitor_id == m.id, MonitorResponseSample.shape.is_not(None))
    if result_id:
        stmt = stmt.where(MonitorResponseSample.result_id == result_id)
    s = db.execute(stmt.order_by(MonitorResponseSample.captured_at.desc()).limit(1)).scalar_one_or_none()
    if not s:
        raise bad_request("NO_JSON_RESPONSE", "No JSON response has been captured yet. Run a check first.")
    return s


@router.get("/monitors/{monitor_id}/baseline")
def get_baseline(monitor_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    m = _get_monitor(ctx, monitor_id)
    b = ctx.db.execute(
        select(MonitorBaseline).where(MonitorBaseline.monitor_id == m.id, MonitorBaseline.is_active.is_(True))
    ).scalar_one_or_none()
    if not b:
        return ok(None)
    return ok({"id": str(b.id), "shape": b.shape, "approved_at": iso(b.created_at), "note": b.note, "enabled": m.baseline_enabled})


@router.post("/monitors/{monitor_id}/compare-baseline")
def compare_baseline(monitor_id: str, body: BaselineIn | None = None, ctx: WorkspaceContext = Depends(get_workspace_context)):
    m = _get_monitor(ctx, monitor_id)
    require_feature(ctx.db, ctx.ws_id, "response_comparison", "Response comparison")
    b = ctx.db.execute(
        select(MonitorBaseline).where(MonitorBaseline.monitor_id == m.id, MonitorBaseline.is_active.is_(True))
    ).scalar_one_or_none()
    if not b:
        raise bad_request("NO_BASELINE", "Approve a baseline first.")
    s = _latest_sample(ctx.db, m, body.result_id if body else None)
    changes = compare_shapes(b.shape, s.shape or {})
    return ok({"changes": changes, "severity": max_severity(changes), "sample_captured_at": iso(s.captured_at)})


@router.post("/monitors/{monitor_id}/update-baseline")
def update_baseline(monitor_id: str, body: BaselineIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    """Approve a captured response structure as the new baseline. Always an explicit, confirmed action."""
    ctx.require("baseline.update")
    require_feature(ctx.db, ctx.ws_id, "response_comparison", "Response comparison")
    if not body.confirm:
        raise bad_request("CONFIRMATION_REQUIRED", "Confirm that you want to replace the approved baseline.")
    m = _get_monitor(ctx, monitor_id)
    s = _latest_sample(ctx.db, m, body.result_id)
    for old in ctx.db.execute(
        select(MonitorBaseline).where(MonitorBaseline.monitor_id == m.id, MonitorBaseline.is_active.is_(True))
    ).scalars():
        old.is_active = False
    ctx.db.flush()
    b = MonitorBaseline(
        workspace_id=ctx.ws_id,
        monitor_id=m.id,
        shape=s.shape,
        source_result_id=s.result_id,
        approved_by=ctx.user.id,
        note=body.note,
    )
    ctx.db.add(b)
    m.baseline_enabled = True
    audit(ctx.db, ctx.ws_id, ctx.user.id, "monitor.baseline_approved", "monitor", m.id, f"Approved baseline for {m.name}",
          {"fields": len(s.shape or {})})
    ctx.db.commit()
    return ok({"id": str(b.id), "fields": len(b.shape), "approved_at": iso(b.created_at)}, "Baseline approved.")


# ---------------------------------------------------------------- bulk
@router.post("/monitors/bulk")
def bulk(body: BulkIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    monitors = [_get_monitor(ctx, str(i)) for i in body.ids]  # each id is authorised individually
    target = None
    if body.action == "move":
        if not body.project_id:
            raise bad_request("PROJECT_REQUIRED", "Choose a project to move the monitors to.")
        target = ctx.get_or_404(Project, body.project_id, "Project")
    if body.action == "resume":
        for m in monitors:
            require_ready(m)
            require_writes_confirmed(m)
            require_interval(ctx.db, ctx.ws_id, m.interval_seconds)
    now = datetime.now(timezone.utc)
    for m in monitors:
        if body.action == "pause":
            m.is_paused, m.status = True, "paused"
        elif body.action == "resume":
            m.is_paused, m.status, m.next_check_at, m.consecutive_failures = False, "pending", now, 0
        elif body.action == "archive":
            m.archived_at, m.is_paused = now, True
        elif body.action == "move" and target:
            m.project_id, m.client_id = target.id, target.client_id
    audit(ctx.db, ctx.ws_id, ctx.user.id, f"monitor.bulk_{body.action}", "monitor", None,
          f"Bulk {body.action} on {len(monitors)} monitor(s)", {"ids": [str(m.id) for m in monitors]})
    ctx.db.commit()
    return ok({"updated": len(monitors)}, f"{len(monitors)} monitor(s) updated.")
