"""Universal API import: parse → (sample) → commit, plus the developer credential hand-off.

Non-developers bring whatever the team already has (Postman, OpenAPI, Insomnia, HAR, cURL, CSV,
a list of links). Credentials are either entered (stored encrypted) or requested from a
developer: those monitors are created paused with setup_state="needs_credentials" and are never
scheduled until the credentials arrive.
"""
from __future__ import annotations

import asyncio
import uuid
from datetime import datetime, timedelta, timezone
from typing import Any, Literal

from fastapi import APIRouter, Depends, Request
from pydantic import Field, ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm.attributes import flag_modified

from app.core.config import get_settings
from app.core.deps import WorkspaceContext, get_workspace_context
from app.core.exceptions import AppError, bad_request, ok
from app.core.permissions import role_allows
from app.core.ratelimit import hit
from app.core.security import decrypt_json, encrypt_json
from app.models import Client, ImportSession, Monitor, Project, User, WorkspaceMember
from app.modules.common import Schema, audit, iso
from app.modules.monitors import (
    INTERVALS,
    AssertionIn,
    AuthIn,
    MonitorIn,
    _channels_ok,
    _get_monitor,
    _names,
    _set_credentials,
    create_monitor_record,
    monitor_out,
)
from app.services.check_runner import build_probe_request
from app.services.entitlements import entitlements, require_capacity, usage
from app.services.http_probe import ProbeRequest, probe
from app.services.import_checks import checks_for, suggest, summarize_sample
from app.services.importers import FORMAT_LABELS, ImportFailed, parse_any
from app.services.importers.base import MAX_BYTES, find_vars, is_secret_name, looks_secret_value, mask, mask_json_text, substitute
from app.services.importers.chaining import (
    SAFE_METHODS,
    cand_vars,
    extract_value,
    is_login_like,
    is_token_var,
    producer_for,
    producers_index,
    run_order,
)
from app.services.response_validator import Expectations, evaluate
from app.services.setup_step import seal
from app.services.write_safety import WRITE_NOTE, is_write, writes_allowed
from app.services.mailer import send_email, simple_html
from app.services.ssrf import BlockedDestination, DnsFailure, parse_target, resolve_safe

router = APIRouter(tags=["imports"])
SESSION_TTL = timedelta(hours=2)
SAMPLE_BATCH = 10


# ---------------------------------------------------------------- helpers
def _fail(e: ImportFailed) -> AppError:
    status = 413 if e.code == "FILE_TOO_LARGE" else 400
    return AppError(status, e.code, e.message)


def _plan(ctx: WorkspaceContext) -> dict[str, Any]:
    ent = entitlements(ctx.db, ctx.ws_id)
    used = usage(ctx.db, ctx.ws_id)["monitors"]
    limit = ent["limits"]["monitors"]
    return {
        "plan": ent["plan"],
        "plan_name": ent["name"],
        "monitor_limit": limit,
        "monitors_used": used,
        "remaining": max(0, limit - used),
        "min_interval_seconds": ent["limits"]["min_interval_seconds"],
        "schema_validation": bool(ent["features"].get("schema_validation")),
    }


def _session(ctx: WorkspaceContext, import_id: str) -> ImportSession:
    s = ctx.get_or_404(ImportSession, import_id, "Import")
    if s.expires_at < datetime.now(timezone.utc):
        ctx.db.delete(s)
        ctx.db.commit()
        raise AppError(410, "IMPORT_EXPIRED", "This import expired (imports are kept for 2 hours). Please start again.")
    return s


def _secrets(s: ImportSession) -> dict[str, Any]:
    if not s.secrets_encrypted:
        return {"auth": {}, "vars": {}}
    try:
        return decrypt_json(s.secrets_encrypted)
    except ValueError:
        return {"auth": {}, "vars": {}}


def _public_candidate(c: dict[str, Any], variables: dict[str, dict[str, Any]], captured: set[str] | None = None) -> dict[str, Any]:
    needs = [v for v in find_vars(c["url_template"], *(q["value"] for q in c["query"]), *(h["value"] for h in c["headers"]), c.get("body"))
             if (variables.get(v) or {}).get("resolution", "unknown") == "unknown" and not (variables.get(v) or {}).get("has_value")
             and v not in (captured or set())]
    return {
        "key": c["key"],
        "name": c["name"],
        "folder": c["folder"],
        "method": c["method"],
        "url": c["resolved_url"],
        "url_template": c["url_template"],
        "base_url": c.get("base_url"),
        "headers": c["headers"],
        "query": c["query"],
        "has_body": bool(c.get("body")),
        "content_type": c.get("content_type"),
        "auth_scheme_id": c.get("auth_scheme_id"),
        "auth_type": c.get("auth_type") or "none",
        "expected_status": c.get("expected_status") or 200,
        "max_latency_ms": c.get("max_latency_ms"),
        "has_schema": bool(c.get("response_schema")),
        "example_response": c.get("example_response"),
        "description": c.get("description"),
        "warnings": c.get("warnings") or [],
        "needs_values": needs,
        "produces": [{"var": r["var"], "source": r.get("source"), "path": r.get("path"), "header": r.get("header")} for r in c.get("produces") or []],
        "uses": cand_vars(c),
        "safe": c["method"] in SAFE_METHODS,
    }


def _session_out(ctx: WorkspaceContext, s: ImportSession) -> dict[str, Any]:
    meta = s.meta or {}
    variables = {v["name"]: v for v in meta.get("variables", [])}
    run = meta.get("run") or {}
    captured = set(run.get("captured_names") or [])
    cands = [_public_candidate(c, variables, captured) for c in s.candidates]
    folders = {"/".join(c["folder"]) for c in cands if c["folder"]}
    methods: dict[str, int] = {}
    for c in cands:
        methods[c["method"]] = methods.get(c["method"], 0) + 1
    return {
        "import_id": str(s.id),
        "format": s.source_format,
        "format_label": FORMAT_LABELS.get(s.source_format, s.source_format),
        "title": s.title,
        "source_name": s.source_name,
        "variables": meta.get("variables", []),
        "auth_schemes": meta.get("auth_schemes", []),
        "base_urls": meta.get("base_urls", []),
        "candidates": cands,
        "warnings": meta.get("warnings", []),
        "stats": {
            "endpoints": len(cands),
            "folders": len(folders),
            "with_sign_in": sum(1 for c in cands if c["auth_scheme_id"]),
            "need_values": sum(1 for c in cands if c["needs_values"]),
            "with_warnings": sum(1 for c in cands if c["warnings"]),
            "skipped": meta.get("skipped", 0),
            "methods": methods,
        },
        "created_keys": meta.get("created_keys", []),
        "run": _run_public(run) if run else None,
        "expires_at": iso(s.expires_at),
        "plan": _plan(ctx),
    }


async def _fetch_url(url: str) -> tuple[bytes, str]:
    try:
        target = parse_target(url)
        await resolve_safe(target)
    except BlockedDestination as e:
        raise AppError(400, "BLOCKED_DESTINATION", f"We can't open that link: {e}")
    except DnsFailure:
        raise AppError(400, "DNS_ERROR", "We couldn't find that website. Check the link for typos.")
    res = await probe(ProbeRequest(url=url, method="GET", timeout_ms=15000, max_bytes=MAX_BYTES + 1,
                                   headers={"Accept": "application/json, application/yaml, text/yaml, text/plain;q=0.9, */*;q=0.5"}))
    if not res.ok:
        raise AppError(400, "FETCH_FAILED", f"We couldn't download that link: {res.error_message or 'the server did not answer'}")
    if res.truncated or len(res.body) > MAX_BYTES:
        raise AppError(413, "FILE_TOO_LARGE", f"That link returns more than {MAX_BYTES // (1024 * 1024)} MB.")
    if res.status_code != 200:
        raise AppError(400, "FETCH_FAILED", f"The link answered with HTTP {res.status_code}. Check that it's public and correct.")
    ctype = (res.content_type or "").lower()
    if "html" in ctype:
        raise AppError(
            400,
            "NOT_A_SPEC",
            "That link opens a web page, not an API description. Ask your developer for the link to the "
            "openapi.json, swagger.json or .yaml file (it usually ends in .json or .yaml).",
        )
    if ctype and not any(t in ctype for t in ("json", "yaml", "yml", "text/plain", "octet-stream", "text/x-")):
        raise AppError(400, "NOT_A_SPEC", f"That link returns {ctype.split(';')[0]}, which isn't an API description.")
    return res.body, res.final_url or url


# ---------------------------------------------------------------- parse
@router.post("/imports/parse", status_code=201)
async def parse_import(request: Request, ctx: WorkspaceContext = Depends(get_workspace_context)):
    """Accepts multipart `file` (+ optional `environment`), or JSON {"text"} / {"url"}."""
    ctx.require("manage")
    hit(f"import-parse:{ctx.user.id}", 30, 60)
    ctype = request.headers.get("content-type", "")
    raw: bytes | str | None = None
    env: bytes | None = None
    name: str | None = None
    source_url: str | None = None
    if ctype.startswith("multipart/form-data"):
        form = await request.form()
        f = form.get("file")
        if f is not None and hasattr(f, "read"):
            raw = await f.read(MAX_BYTES + 1)
            name = (getattr(f, "filename", None) or "upload")[:300]
        elif isinstance(form.get("text"), str):
            raw = form.get("text")
        e = form.get("environment")
        if e is not None and hasattr(e, "read"):
            env = await e.read(MAX_BYTES + 1)
            if len(env) > MAX_BYTES:
                raise _fail(ImportFailed("FILE_TOO_LARGE", "The environment file is larger than 5 MB."))
        if isinstance(form.get("url"), str) and form.get("url"):
            source_url = str(form.get("url")).strip()
    else:
        try:
            body = await request.json()
        except (ValueError, UnicodeDecodeError):
            raise bad_request("INVALID_BODY", "Send a file, some pasted text or a link.")
        if not isinstance(body, dict):
            raise bad_request("INVALID_BODY", "Send a file, some pasted text or a link.")
        if isinstance(body.get("text"), str) and body["text"].strip():
            raw = body["text"]
            name = "pasted text"
        elif isinstance(body.get("url"), str) and body["url"].strip():
            source_url = body["url"].strip()
        if isinstance(body.get("environment"), str) and body["environment"].strip():
            env = body["environment"].encode()
    if raw is None and source_url:
        if len(source_url) > 2000:
            raise bad_request("INVALID_URL", "That link is too long.")
        raw, source_url = await _fetch_url(source_url)
        name = source_url
    if raw is None:
        raise bad_request("NOTHING_TO_IMPORT", "Choose a file, paste something, or enter a link.")
    if isinstance(raw, (bytes, bytearray)) and len(raw) > MAX_BYTES:
        raise _fail(ImportFailed("FILE_TOO_LARGE", f"That file is larger than {MAX_BYTES // (1024 * 1024)} MB. Export a smaller part, such as one folder or tag."))
    try:
        result = parse_any(raw, filename=name, environment=env, source_url=source_url)
    except ImportFailed as e:
        raise _fail(e)

    # Variables: values of secret ones stay encrypted; the browser only sees a masked preview.
    used_outside_auth: set[str] = set()
    for c in result.candidates:
        used_outside_auth.update(find_vars(c.url_template, *(q["value"] for q in c.query), *(h["value"] for h in c.headers), c.body))
    variables, secret_vars = [], {}
    cand_dicts = [c.to_dict() for c in result.candidates]
    pidx = producers_index(cand_dicts)
    inferred: dict[str, tuple[str, str]] = {}
    for c in result.candidates:
        for k, val in (c.inferred or {}).items():
            inferred.setdefault(k, (val, c.name))
    for vname, v in result.variables.items():
        value = v.get("value")
        secret = bool(v.get("secret"))
        if secret and value:
            secret_vars[vname] = value
        used_by = sum(1 for c in cand_dicts if vname in cand_vars(c))
        prod = producer_for(vname, None, cand_dicts, pidx) if not value else None
        inf = inferred.get(vname) if not value and not prod else None
        if value:
            resolution = "filled"
        elif prod:
            resolution = "chained"
        elif inf:
            resolution = "inferred"
        else:
            resolution = "unknown"
        variables.append({
            "name": vname,
            "value": None if secret else value,
            "value_preview": (mask(value) if secret else value) if value else None,
            "secret": secret,
            "has_value": bool(value),
            # never blocks the import: unknown values put those endpoints in "Needs details"
            "required": False,
            "missing": resolution == "unknown" and used_by > 0,
            "resolution": resolution,
            "produced_by": {"key": prod["key"], "name": prod["name"], "method": prod["method"], "source": prod["source"],
                            "path": prod.get("path"), "header": prod.get("header"),
                            "runtime": is_token_var(vname) or is_login_like(next(c for c in cand_dicts if c["key"] == prod["key"]))}
            if prod else None,
            "inferred_value": inf[0] if inf and not secret else None,
            "inferred_from": f"saved example of “{inf[1]}”" if inf else None,
            "auth_only": bool(v.get("auth_only")) and vname not in used_outside_auth,
            "source": v.get("source") or "",
            "used_by": used_by,
        })
    applies: dict[str, list[str]] = {}
    for c in result.candidates:
        if c.auth_scheme_id:
            applies.setdefault(c.auth_scheme_id, []).append(c.key)
    schemes = [sch.public(applies.get(sid, [])) for sid, sch in result.auth_schemes.items() if applies.get(sid)]
    templates = result.secrets.get("auth_templates") or {}
    var_by_name = {v["name"]: v for v in variables}
    for sch in schemes:
        # A sign-in whose token is set by another request (e.g. Login) needs nothing from the user.
        tvars = [m for t in (templates.get(sch["id"]) or {}).values() for m in find_vars(t)]
        chained = [var_by_name[t] for t in tvars if (var_by_name.get(t) or {}).get("resolution") == "chained"]
        if tvars and len(chained) == len(tvars):
            pb = chained[0]["produced_by"]
            sch["auto"] = {"var": chained[0]["name"], "from_key": pb["key"], "from_name": pb["name"],
                           "path": pb.get("path") or pb.get("header")}
    s = ImportSession(
        workspace_id=ctx.ws_id,
        created_by=ctx.user.id,
        source_format=result.format,
        source_name=name,
        title=result.title or "Imported APIs",
        endpoint_count=len(result.candidates),
        candidates=cand_dicts,
        meta={
            "variables": variables,
            "auth_schemes": schemes,
            "base_urls": [b for b in result.base_urls if b],
            "warnings": result.warnings[:50],
            "skipped": result.skipped,
            "created_keys": [],
        },
        samples={},
        secrets_encrypted=encrypt_json({"auth": result.secrets.get("auth", {}), "vars": secret_vars,
                                        "auth_templates": result.secrets.get("auth_templates", {})}),
        expires_at=datetime.now(timezone.utc) + SESSION_TTL,
    )
    ctx.db.add(s)
    ctx.db.flush()
    out = _session_out(ctx, s)
    ctx.db.commit()
    return ok(out, f"Found {len(result.candidates)} endpoint(s).")


@router.get("/imports/{import_id}")
def get_import(import_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    return ok(_session_out(ctx, _session(ctx, import_id)))


# ---------------------------------------------------------------- shared request building
class CredentialValue(Schema):
    token: str | None = Field(default=None, max_length=4000)
    username: str | None = Field(default=None, max_length=300)
    password: str | None = Field(default=None, max_length=1000)
    api_key: str | None = Field(default=None, max_length=4000)


Credential = Literal["ask_developer"] | CredentialValue


def _variables(s: ImportSession, secrets: dict[str, Any], overrides: dict[str, str], *, captured: bool = True) -> dict[str, str]:
    """Value precedence: inferred from examples < file values < captured by a test run < typed by the user."""
    values: dict[str, str] = {}
    for v in (s.meta or {}).get("variables", []):
        if v.get("inferred_value"):
            values[v["name"]] = v["inferred_value"]
    for v in (s.meta or {}).get("variables", []):
        if v.get("value"):
            values[v["name"]] = v["value"]
    values.update({k: v for k, v in (secrets.get("vars") or {}).items() if v})
    if captured:
        values.update({k: v for k, v in (secrets.get("run_vars") or {}).items() if v not in (None, "")})
    values.update({k: v for k, v in (overrides or {}).items() if isinstance(v, str) and v.strip() != ""})
    return values


def _scheme_of(s: ImportSession, scheme_id: str | None) -> dict[str, Any] | None:
    if not scheme_id:
        return None
    return next((x for x in (s.meta or {}).get("auth_schemes", []) if x["id"] == scheme_id), None)


def _auth_for(
    s: ImportSession, cand: dict[str, Any], secrets: dict[str, Any], values: dict[str, str], creds: dict[str, Any],
    runtime: set[str] | None = None,
) -> tuple[AuthIn | None, dict[str, Any] | None]:
    """-> (AuthIn ready to store, None) | (None, missing scheme) | (AuthIn(type=none), None).

    `runtime` names variables that a monitor setup step fills at check time; they may stay as {{var}}.
    """
    sid = cand.get("auth_scheme_id")
    scheme = _scheme_of(s, sid)
    if not sid or not scheme:
        return AuthIn(type="none"), None
    given = creds.get(sid)
    if given == "ask_developer":
        return None, scheme
    t = scheme["type"]
    if isinstance(given, CredentialValue):
        given = given.model_dump()
    if isinstance(given, dict) and any(given.get(k) for k in ("token", "api_key", "password", "username")):
        data = given
    else:
        stored = (secrets.get("auth") or {}).get(sid) or (secrets.get("auth_templates") or {}).get(sid)
        if not stored:
            return None, scheme
        data = {k: substitute(v, values) if isinstance(v, str) else v for k, v in stored.items()}
        if any(isinstance(v, str) and set(find_vars(v)) - (runtime or set()) for v in data.values()):
            return None, scheme
    if t == "bearer" and data.get("token"):
        return AuthIn(type="bearer", token=data["token"]), None
    if t == "basic" and data.get("password") is not None and (data.get("username") or data.get("password")):
        return AuthIn(type="basic", username=data.get("username") or "", password=data.get("password") or ""), None
    if t == "api_key" and data.get("api_key"):
        return AuthIn(type="api_key", api_key=data["api_key"], header_name=scheme.get("header_name") or data.get("header_name") or "X-API-Key"), None
    return None, scheme


def _apply_base(url: str, cand: dict[str, Any], values: dict[str, str], base_override: str | None) -> str:
    if not base_override:
        return url
    old = substitute(cand.get("base_url"), values) if cand.get("base_url") else None
    if old and url.startswith(old):
        return base_override.rstrip("/") + url[len(old):]
    return url


def _request_for(cand: dict[str, Any], values: dict[str, str], base_override: str | None, url_override: str | None = None) -> tuple[dict[str, Any], list[str]]:
    if base_override and "{{baseUrl}}" in cand["url_template"]:
        values = {**values, "baseUrl": base_override.rstrip("/")}
        base_override = None
    url = url_override or substitute(cand["url_template"], values) or ""
    if not url_override:
        url = _apply_base(url, cand, values, base_override)
    query = [{"name": q["name"], "value": substitute(q["value"], values) or ""} for q in cand["query"]]
    headers = [{"name": h["name"], "value": substitute(h["value"], values) or ""} for h in cand["headers"]]
    body = substitute(cand.get("body"), values)
    missing = find_vars(url, *(q["value"] for q in query), *(h["value"] for h in headers), body)
    return {"url": url.strip(), "query_params": query, "headers": headers, "body": body,
            "body_content_type": cand.get("content_type")}, missing


def _missing_msg(names: list[str]) -> str:
    shown = ", ".join(f"“{n}”" for n in names[:3])
    return f"Fill in {shown} in the Connect step first."


# ---------------------------------------------------------------- sample
class SampleIn(Schema):
    keys: list[str] = Field(min_length=1, max_length=SAMPLE_BATCH)
    variables: dict[str, str] = Field(default_factory=dict)
    base_url: str | None = Field(default=None, max_length=500)
    credentials: dict[str, Credential] = Field(default_factory=dict)


@router.post("/imports/{import_id}/sample")
async def sample_import(import_id: str, body: SampleIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    """Send one real (SSRF-safe) request per selected endpoint and suggest plain-English checks."""
    ctx.require("manage")
    hit(f"import-sample:{ctx.user.id}", 20, 60)
    s = _session(ctx, import_id)
    secrets = _secrets(s)
    values = _variables(s, secrets, body.variables)
    by_key = {c["key"]: c for c in s.candidates}
    schema_allowed = _plan(ctx)["schema_validation"]

    async def one(key: str) -> dict[str, Any]:
        cand = by_key.get(key)
        if cand is None:
            return {"key": key, "state": "error", "message": "This endpoint isn't part of the import."}
        req, missing = _request_for(cand, values, body.base_url)
        base = {"key": key, "method": cand["method"], "url": req["url"]}
        if missing:
            return {**base, "state": "needs_values", "message": _missing_msg(missing), "suggestions": suggest(cand, None, schema_allowed)}
        auth, need = _auth_for(s, cand, secrets, values, body.credentials)
        if need is not None:
            return {**base, "state": "needs_credentials", "message": "Skipped: this one needs the sign-in details first.",
                    "suggestions": suggest(cand, None, schema_allowed)}
        try:
            target = parse_target(req["url"])
            await resolve_safe(target)
        except BlockedDestination as e:
            return {**base, "state": "blocked", "message": f"Blocked for safety: {e}", "suggestions": []}
        except DnsFailure:
            return {**base, "state": "error", "message": "We couldn't find that website. Check the base address.", "suggestions": []}
        secret = auth.secret() if auth else None
        preq = build_probe_request(url=req["url"], method=cand["method"], headers=req["headers"], query_params=req["query_params"],
                                   body=req["body"], body_content_type=req["body_content_type"], timeout_ms=10000,
                                   auth_type=auth.type if auth else "none", secret=secret)
        res = await probe(preq)
        if not res.ok:
            return {**base, "state": "error", "message": res.error_message or "The request failed.", "latency_ms": res.latency_ms,
                    "suggestions": suggest(cand, None, schema_allowed)}
        summary = summarize_sample(res.status_code, res.latency_ms, res.content_type, res.body)
        preview = res.body[:4000].decode("utf-8", errors="replace") if res.body else ""
        out = {
            **base,
            "state": "ok" if res.status_code and res.status_code < 400 else "http_error",
            "status_code": res.status_code,
            "latency_ms": res.latency_ms,
            "content_type": res.content_type,
            "body_preview": (mask_json_text(preview, 2000) if summary.get("json") else preview[:2000]),
            "truncated": len(res.body) > 2000,
            "message": None if (res.status_code or 0) < 400 else _http_hint(res.status_code),
            "suggestions": suggest(cand, summary if (res.status_code or 0) < 400 else None, schema_allowed),
        }
        out["_summary"] = summary
        return out

    results = await asyncio.gather(*(one(k) for k in body.keys))
    samples = dict(s.samples or {})
    for r in results:
        summ = r.pop("_summary", None)
        if summ is not None and r.get("state") == "ok":
            samples[r["key"]] = summ
    s.samples = samples
    flag_modified(s, "samples")
    ctx.db.commit()
    return ok({"results": results})


def _http_hint(code: int | None) -> str:
    if code in (401, 403):
        return f"Answered with HTTP {code}: the sign-in details are missing or wrong."
    if code == 404:
        return "Answered with HTTP 404: the address may need a real ID or a different base address."
    return f"Answered with HTTP {code}."


# ---------------------------------------------------------------- run collection
RUN_MAX = 200


class RunStartIn(Schema):
    keys: list[str] = Field(min_length=1, max_length=RUN_MAX)
    # write requests (POST/PUT/PATCH/DELETE) only run when explicitly listed here
    allow_writes: list[str] = Field(default_factory=list, max_length=RUN_MAX)
    variables: dict[str, str] = Field(default_factory=dict)
    base_url: str | None = Field(default=None, max_length=500)
    credentials: dict[str, Credential] = Field(default_factory=dict)


class RunNextIn(Schema):
    count: int = Field(default=1, ge=1, le=5)


def _run_public(run: dict[str, Any]) -> dict[str, Any]:
    results = run.get("results") or []
    counts = {"passed": 0, "failed": 0, "skipped": 0}
    for r in results:
        counts[r["outcome"]] = counts.get(r["outcome"], 0) + 1
    return {
        "id": run.get("id"),
        "plan": run.get("plan") or [],
        "results": results,
        "index": run.get("index", 0),
        "total": len(run.get("order") or []),
        "done": run.get("index", 0) >= len(run.get("order") or []),
        "summary": counts,
        "captured_names": run.get("captured_names") or [],
    }


def _display_value(name: str, value: str) -> str:
    return mask(value) if is_secret_name(name) or is_token_var(name) or looks_secret_value(value) else value[:120]


@router.post("/imports/{import_id}/run")
def start_run(import_id: str, body: RunStartIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    """Plan a collection run: selected requests (plus the requests that produce values they need) in dependency order.

    Nothing is sent here; call /run/next to execute one request at a time (results come back live).
    """
    ctx.require("manage")
    hit(f"import-run-start:{ctx.user.id}", 30, 60)
    s = _session(ctx, import_id)
    secrets = _secrets(s)
    by_key = {c["key"]: c for c in s.candidates}
    variables = {v["name"]: v for v in (s.meta or {}).get("variables", [])}
    # values that are fixed (file / typed); values a request in the run produces are chained instead
    fixed = {k for k, v in _variables(s, secrets, body.variables, captured=False).items() if v}
    pidx = producers_index(s.candidates)
    known = {k for k in fixed if k not in pidx or k in {n for n, v in (body.variables or {}).items() if v}}
    order, deps = run_order([k for k in body.keys if k in by_key], s.candidates, known)
    allow = set(body.allow_writes)
    selected = set(body.keys)
    plan = []
    for k in order:
        c = by_key[k]
        plan.append({
            "key": k, "name": c["name"], "method": c["method"], "url": c["resolved_url"],
            "selected": k in selected, "helper": k not in selected,
            "safe": c["method"] in SAFE_METHODS, "will_run": c["method"] in SAFE_METHODS or k in allow,
            "needs": [{"var": v, "from_key": pk, "from_name": by_key[pk]["name"]} for v, pk in deps.get(k, [])],
            "produces": [r["var"] for r in c.get("produces") or []],
        })
    run = {"id": uuid.uuid4().hex[:12], "order": order, "deps": {k: [list(x) for x in v] for k, v in deps.items()},
           "allow_writes": sorted(allow), "index": 0, "results": [], "plan": plan, "captured_names": [],
           "base_url": body.base_url, "started_at": datetime.now(timezone.utc).isoformat()}
    sec = dict(secrets)
    sec["run_input"] = {"variables": body.variables, "credentials": {k: (v if v == "ask_developer" else v.model_dump()) for k, v in body.credentials.items()}}
    sec["run_vars"] = {}
    s.secrets_encrypted = encrypt_json(sec)
    meta = dict(s.meta or {})
    meta["run"] = run
    s.meta = meta
    flag_modified(s, "meta")
    ctx.db.commit()
    _ = variables
    return ok(_run_public(run))


@router.get("/imports/{import_id}/run")
def get_run(import_id: str, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    s = _session(ctx, import_id)
    run = (s.meta or {}).get("run")
    if not run:
        raise AppError(404, "NO_RUN", "This import hasn't been run yet.")
    return ok(_run_public(run))


@router.post("/imports/{import_id}/run/next")
async def run_next(import_id: str, body: RunNextIn | None = None, ctx: WorkspaceContext = Depends(get_workspace_context)):
    """Execute the next request(s) of the run, with values captured from earlier responses."""
    ctx.require("manage")
    hit(f"import-run:{ctx.user.id}", 240, 60)
    s = _session(ctx, import_id)
    meta = dict(s.meta or {})
    run = dict(meta.get("run") or {})
    if not run:
        raise AppError(404, "NO_RUN", "Start a run first.")
    secrets = _secrets(s)
    run_input = secrets.get("run_input") or {}
    creds = {k: (v if v == "ask_developer" else CredentialValue.model_validate(v)) for k, v in (run_input.get("credentials") or {}).items()}
    by_key = {c["key"]: c for c in s.candidates}
    schema_allowed = _plan(ctx)["schema_validation"]
    allow = set(run.get("allow_writes") or [])
    results = list(run.get("results") or [])
    outcome_by_key = {r["key"]: r for r in results}
    run_vars = dict(secrets.get("run_vars") or {})
    new: list[dict[str, Any]] = []
    order = run.get("order") or []
    n = (body.count if body else 1)
    while run.get("index", 0) < len(order) and len(new) < n:
        key = order[run["index"]]
        run["index"] = run.get("index", 0) + 1
        cand = by_key.get(key)
        if cand is None:
            continue
        r = await _run_one(s, cand, secrets, run_input, run_vars, creds, allow, run, outcome_by_key, by_key, schema_allowed)
        outcome_by_key[key] = r
        results.append(r)
        new.append(r)
    run["results"] = results
    run["captured_names"] = sorted(run_vars.keys())
    meta["run"] = run
    s.meta = meta
    flag_modified(s, "meta")
    sec = dict(secrets)
    sec["run_vars"] = run_vars
    s.secrets_encrypted = encrypt_json(sec)
    flag_modified(s, "samples")
    ctx.db.commit()
    return ok({**_run_public(run), "new": new})


async def _run_one(s: ImportSession, cand: dict[str, Any], secrets: dict[str, Any], run_input: dict[str, Any], run_vars: dict[str, str],
                   creds: dict[str, Any], allow: set[str], run: dict[str, Any], outcome_by_key: dict[str, dict[str, Any]],
                   by_key: dict[str, dict[str, Any]], schema_allowed: bool) -> dict[str, Any]:
    key = cand["key"]
    base = {"key": key, "name": cand["name"], "method": cand["method"], "url": cand["resolved_url"], "captured": [],
            "status_code": None, "latency_ms": None, "checks": []}

    def skip(reason: str) -> dict[str, Any]:
        return {**base, "outcome": "skipped", "message": reason}

    if cand["method"] not in SAFE_METHODS and key not in allow:
        return skip("Not run: it would create or change data in your API, and you chose not to run it.")
    values = _variables(s, secrets, run_input.get("variables") or {}, captured=False)
    values.update(run_vars)
    for var, pk in (run.get("deps") or {}).get(key, []):
        if var in run_vars:
            continue
        prod = outcome_by_key.get(pk)
        if values.get(var):
            continue  # fall back to a value from the file / an example
        pname = by_key.get(pk, {}).get("name", "another request")
        if prod is None:
            return skip(f"Skipped: needs {var} from “{pname}”, which hasn't run.")
        if prod["outcome"] == "skipped":
            return skip(f"Skipped: needs {var} from “{pname}”, which was skipped.")
        return skip(f"Skipped: needs {var} from “{pname}”, which failed.")
    req, missing = _request_for(cand, values, run.get("base_url"))
    base["url"] = req["url"]
    if missing:
        return skip(f"Skipped: needs a value for {', '.join(missing[:3])}. Add it under “Needs details”.")
    auth, need = _auth_for(s, cand, secrets, values, creds)
    if need is not None:
        return skip("Skipped: needs the sign-in details (" + (need.get("label") or "credentials") + ").")
    try:
        target = parse_target(req["url"])
        await resolve_safe(target)
    except BlockedDestination as e:
        return {**base, "outcome": "failed", "message": f"Blocked for safety: {e}"}
    except DnsFailure:
        return {**base, "outcome": "failed", "message": "We couldn't find that website. Check the address."}
    secret = auth.secret() if auth else None
    preq = build_probe_request(url=req["url"], method=cand["method"], headers=req["headers"], query_params=req["query_params"],
                               body=req["body"], body_content_type=req["body_content_type"], timeout_ms=10000,
                               auth_type=auth.type if auth else "none", secret=secret)
    res = await probe(preq)
    if not res.ok:
        return {**base, "outcome": "failed", "latency_ms": res.latency_ms, "message": res.error_message or "The request failed."}
    base["status_code"], base["latency_ms"] = res.status_code, res.latency_ms
    summary = summarize_sample(res.status_code, res.latency_ms, res.content_type, res.body)
    doc = None
    if summary.get("json"):
        import json as _json

        try:
            doc = _json.loads(res.body.decode("utf-8", errors="replace"))
        except ValueError:
            doc = None
    # capture values for later requests
    missing_caps = []
    for rule in cand.get("produces") or []:
        v = extract_value(rule, doc, res.headers)
        if v in (None, ""):
            if rule.get("scope", "request") == "request":
                missing_caps.append(rule["var"])
            continue
        run_vars[rule["var"]] = v
        base["captured"].append({"var": rule["var"], "value": _display_value(rule["var"], v),
                                 "from": rule.get("path") or rule.get("header")})
    # checks: the recommended preset against this response
    items = suggest(cand, None, schema_allowed)
    chk = checks_for(items, "recommended")
    statuses = chk.get("expected_statuses") or []
    if (cand.get("expected_status") or 200) == 200:
        statuses = list(range(200, 300))  # no documented status: any success counts (e.g. 201 Created)
        for i in items:
            if i["kind"] == "status":
                i["label"] = f"Responds with a success status ({res.status_code})" if (res.status_code or 0) < 300 else "Responds with a success status"
    ev = evaluate(transport_ok=True, error_type=None, error_message=None, status_code=res.status_code, latency_ms=res.latency_ms,
                  headers=res.headers, body=res.body, truncated=res.truncated,
                  exp=Expectations(expected_statuses=statuses, expected_content_type=None,
                                   max_response_ms=None, json_schema=chk.get("json_schema"), assertions=[], baseline_shape=None,
                                   change_policy="ignore"))
    status_ok = (res.status_code or 0) < 400 and ev.outcome == "up"
    base["checks"] = [{"label": i["label"], "passed": status_ok if i["kind"] in ("up", "status", "schema") else True}
                      for i in items if i["kind"] in ("up", "status", "schema")]
    if (res.status_code or 0) < 400:
        samples = dict(s.samples or {})
        samples[key] = summary
        s.samples = samples
        base["suggestions"] = suggest(cand, summary, schema_allowed)
    else:
        base["suggestions"] = suggest(cand, None, schema_allowed)
    preview = res.body[:2000].decode("utf-8", errors="replace") if res.body else ""
    base["body_preview"] = mask_json_text(preview, 1500) if summary.get("json") else preview[:1500]
    if not status_ok:
        msg = _http_hint(res.status_code) if (res.status_code or 0) >= 400 else (ev.reason or "A check failed.")
        return {**base, "outcome": "failed", "message": msg}
    if missing_caps:
        return {**base, "outcome": "passed",
                "message": f"Worked, but the response didn't include {', '.join(missing_caps)} where the script expected it."}
    return {**base, "outcome": "passed", "message": None}


# ---------------------------------------------------------------- commit
class NewProjectIn(Schema):
    name: str = Field(min_length=1, max_length=160)
    environment: str = Field(default="production", max_length=32)


class EndpointIn(Schema):
    key: str = Field(max_length=200)
    name: str | None = Field(default=None, max_length=160)
    method: str | None = None
    url: str | None = Field(default=None, max_length=2000)
    enabled: bool = True
    assertions: list[AssertionIn] | None = Field(default=None, max_length=50)
    expected_statuses: list[int] | None = Field(default=None, max_length=20)
    max_response_ms: int | None = Field(default=None, ge=50, le=60000)
    expected_content_type: str | None = Field(default=None, max_length=100)
    json_schema: dict[str, Any] | None = None
    # write requests (POST/PUT/PATCH/DELETE) are created paused unless the user turned scheduling on for
    # this endpoint; a DELETE also needs confirm_delete. Running it once in "Run collection" is not consent.
    allow_writes: bool = False
    confirm_delete: bool = False


class CommitIn(Schema):
    client_id: uuid.UUID
    project_id: uuid.UUID | None = None
    new_project: NewProjectIn | None = None
    base_url: str | None = Field(default=None, max_length=500)
    variables: dict[str, str] = Field(default_factory=dict)
    credentials: dict[str, Credential] = Field(default_factory=dict)
    interval_seconds: int = 300
    preset: Literal["basic", "recommended", "strict"] = "recommended"
    notification_channel_ids: list[uuid.UUID] = Field(default_factory=list, max_length=20)
    endpoints: list[EndpointIn] = Field(min_length=1, max_length=500)
    partial: bool = False


def _friendly_validation(e: ValidationError) -> str:
    err = e.errors()[0]
    field = ".".join(str(p) for p in err.get("loc", ()))
    msg = str(err.get("msg", "is invalid")).replace("Value error, ", "")
    return f"{field}: {msg}" if field else msg


def _humanize(name: str) -> str:
    import re as _re

    t = _re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", name)
    t = _re.sub(r"[_\-.]+", " ", t).strip()
    t = _re.sub(r"\bid\b", "ID", t, flags=_re.I)
    t = _re.sub(r"\burl\b", "URL", t, flags=_re.I)
    return (t[:1].upper() + t[1:]) if t else name


def _setup_step_for(s: ImportSession, cand: dict[str, Any], by_key: dict[str, dict[str, Any]], pidx: dict[str, list[dict[str, Any]]],
                    secrets: dict[str, Any], values: dict[str, str], typed: set[str], base_url: str | None,
                    creds: dict[str, Any]) -> tuple[dict[str, Any] | None, set[str]]:
    """Token-like values (or anything from a sign-in request) are fetched fresh before every check.

    -> (step to store encrypted, names of the variables it fills). At most one step per monitor.
    """
    wanted: dict[str, list[dict[str, Any]]] = {}
    for v in cand_vars(cand):
        if v in typed:
            continue
        p = producer_for(v, cand["key"], s.candidates, pidx)
        if not p or p["key"] == cand["key"]:
            continue
        pc = by_key.get(p["key"])
        if pc is None or not (is_token_var(v) or is_login_like(pc)):
            continue
        wanted.setdefault(p["key"], []).append({"var": v, "source": p.get("source", "body"), "path": p.get("path"), "header": p.get("header")})
    if not wanted:
        return None, set()
    pkey, rules = next(iter(wanted.items()))
    pc = by_key[pkey]
    pvals = {k: v for k, v in values.items() if k not in {r["var"] for r in rules}}
    req, missing = _request_for(pc, pvals, base_url)
    if missing:
        return None, set()
    pauth, pneed = _auth_for(s, pc, secrets, pvals, creds)
    if pneed is not None:
        return None, set()
    step = {
        "name": pc["name"], "method": pc["method"], "url": req["url"], "headers": req["headers"], "query_params": req["query_params"],
        "body": req["body"] if pc["method"] not in ("GET", "HEAD") else None, "body_content_type": req["body_content_type"],
        "auth_type": pauth.type if pauth else "none", "secret": pauth.secret() if pauth else None, "timeout_ms": 10000,
        "extract": rules, "display_url": pc.get("resolved_url"),
    }
    return step, {r["var"] for r in rules}


@router.post("/imports/{import_id}/commit", status_code=201)
async def commit_import(import_id: str, body: CommitIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    hit(f"import-commit:{ctx.ws_id}", 30, 3600)
    s = _session(ctx, import_id)
    client = ctx.get_or_404(Client, body.client_id, "Client")
    if body.project_id:
        project = ctx.get_or_404(Project, body.project_id, "Project")
        if project.client_id != client.id:
            raise bad_request("PROJECT_CLIENT_MISMATCH", "That project belongs to a different client.")
    elif body.new_project:
        project = None
    else:
        raise bad_request("PROJECT_REQUIRED", "Choose a project, or create a new one.")
    channels = _channels_ok(ctx, body.notification_channel_ids)
    plan = _plan(ctx)
    interval = next((i for i in INTERVALS if i >= max(body.interval_seconds, plan["min_interval_seconds"])), INTERVALS[-1])

    by_key = {c["key"]: c for c in s.candidates}
    created_keys = set((s.meta or {}).get("created_keys", []))
    skipped: list[dict[str, str]] = []
    todo: list[EndpointIn] = []
    for e in body.endpoints:
        if not e.enabled:
            continue
        if e.key not in by_key:
            skipped.append({"key": e.key, "name": e.name or e.key, "reason": "This endpoint isn't part of the import."})
        elif e.key in created_keys:
            skipped.append({"key": e.key, "name": by_key[e.key]["name"], "reason": "Already created from this import."})
        else:
            todo.append(e)
    if not todo and not skipped:
        raise bad_request("NOTHING_SELECTED", "Select at least one endpoint to monitor.")
    remaining = plan["remaining"]
    if len(todo) > remaining:
        if not body.partial:
            raise AppError(
                402,
                "MONITORS_LIMIT_REACHED",
                f"Your {plan['plan_name']} plan has room for {remaining} more monitor{'s' if remaining != 1 else ''}, "
                f"but {len(todo)} are selected. Create the first {remaining}, or upgrade to add them all.",
                {"remaining": remaining, "requested": len(todo), "limit": plan["monitor_limit"], "plan": plan["plan"]},
            )
        for e in todo[remaining:]:
            skipped.append({"key": e.key, "name": e.name or by_key[e.key]["name"], "reason": f"Over your {plan['plan_name']} plan's monitor limit."})
        todo = todo[:remaining]

    if project is None:
        require_capacity(ctx.db, ctx.ws_id, "projects")
        project = Project(workspace_id=ctx.ws_id, client_id=client.id, name=body.new_project.name,
                          environment=(body.new_project.environment or "production").lower(),
                          base_url=body.base_url or None,
                          description=f"Imported from {FORMAT_LABELS.get(s.source_format, s.source_format)}: {s.title}"[:5000])
        ctx.db.add(project)
        ctx.db.flush()
        audit(ctx.db, ctx.ws_id, ctx.user.id, "project.created", "project", project.id, f"Created project {project.name} for {client.name}")

    secrets = _secrets(s)
    values = _variables(s, secrets, body.variables)
    uncaptured = _variables(s, secrets, body.variables, captured=False)
    captured_vals = secrets.get("run_vars") or {}
    typed = {k for k, v in (body.variables or {}).items() if isinstance(v, str) and v.strip()}
    pidx = producers_index(s.candidates)
    dest_cache: dict[str, str | None] = {}
    created: list[dict[str, str]] = []
    needs: list[dict[str, Any]] = []
    notes: list[str] = []
    static_captured: dict[str, str] = {}
    from_writes: dict[str, str] = {}  # var -> name of the write request that produced it in the run
    held_writes: list[str] = []

    for e in todo:
        cand = by_key[e.key]
        name = (e.name or cand["name"])[:160]
        step, runtime = _setup_step_for(s, cand, by_key, pidx, secrets, values, typed, body.base_url, body.credentials)
        vals = {k: v for k, v in values.items() if k not in runtime}
        for v in cand_vars(cand):
            # An ID created by a write step in the test run (e.g. roles/6 from "Create Role") is test data:
            # freezing it into a scheduled monitor's address breaks as soon as that record is gone. Leave the
            # value to be entered ("Needs details") unless the file or the user gave one.
            if v in runtime or v in typed or is_token_var(v) or v not in captured_vals:
                continue
            p = producer_for(v, cand["key"], s.candidates, pidx)
            pc = by_key.get(p["key"]) if p else None
            if pc is not None and is_write(pc["method"]) and not is_login_like(pc):
                from_writes[v] = pc["name"]
                if uncaptured.get(v):
                    vals[v] = uncaptured[v]
                else:
                    vals.pop(v, None)
        req, missing = _request_for(cand, vals, body.base_url, e.url)
        missing = [m for m in missing if m not in runtime]
        for v in cand_vars(cand):
            if v not in runtime and v in captured_vals and v not in typed and not is_token_var(v) and v not in from_writes:
                static_captured[v] = captured_vals[v]
        try:
            target = parse_target(req["url"])
            hostkey = f"{target.host}:{target.port}"
            if hostkey not in dest_cache:
                try:
                    await resolve_safe(target)
                    dest_cache[hostkey] = None
                except BlockedDestination as be:
                    dest_cache[hostkey] = f"Blocked for safety: {be}"
                except DnsFailure:
                    dest_cache[hostkey] = f"We couldn't find the website {target.host}."
            if dest_cache[hostkey]:
                skipped.append({"key": e.key, "name": name, "reason": dest_cache[hostkey]})
                continue
        except BlockedDestination as be:
            skipped.append({"key": e.key, "name": name, "reason": f"Blocked for safety: {be}"})
            continue
        auth, need = _auth_for(s, cand, secrets, vals, body.credentials, runtime)
        # checks: explicit (edited in the UI) or from the preset
        explicit = any(x is not None for x in (e.assertions, e.expected_statuses, e.max_response_ms, e.expected_content_type, e.json_schema))
        if explicit:
            checks = {
                "expected_statuses": e.expected_statuses or [],
                "max_response_ms": e.max_response_ms,
                "expected_content_type": e.expected_content_type,
                "json_schema": e.json_schema,
                "assertions": [a.model_dump() for a in (e.assertions or [])],
            }
        else:
            checks = checks_for(suggest(cand, (s.samples or {}).get(e.key), plan["schema_validation"]), body.preset)
        if checks.get("json_schema") and not plan["schema_validation"]:
            checks["json_schema"] = None
            if "Response format checks were skipped: they're included from the Developer plan." not in notes:
                notes.append("Response format checks were skipped: they're included from the Developer plan.")
        payload = {
            "name": name,
            "project_id": str(project.id),
            "url": req["url"],
            "method": (e.method or cand["method"]).upper(),
            "headers": req["headers"],
            "query_params": req["query_params"],
            "body": req["body"] if (e.method or cand["method"]).upper() not in ("GET", "HEAD") else None,
            "body_content_type": req["body_content_type"],
            "interval_seconds": interval,
            "notification_channel_ids": [str(c) for c in channels],
            "allow_writes": e.allow_writes,
            "confirm_delete": e.confirm_delete,
            **checks,
        }
        if auth is not None:
            payload["auth"] = auth.model_dump(exclude_none=True)
        else:
            payload["auth"] = {"type": need["type"], **({"header_name": need.get("header_name")} if need.get("header_name") else {})}
        try:
            mi = MonitorIn.model_validate(payload)
        except ValidationError as ve:
            skipped.append({"key": e.key, "name": name, "reason": _friendly_validation(ve)})
            continue
        try:
            with ctx.db.begin_nested():
                if missing or need is not None:
                    sa: dict[str, Any] = {"import_id": str(s.id)}
                    if need is not None:
                        sa.update({"type": need["type"], "header_name": need.get("header_name"), "label": need.get("label"), "scheme_key": need["id"]})
                    if missing:
                        sa["needs_values"] = missing[:20]
                    waiting_for = ([f"values for {', '.join(_humanize(x) for x in missing[:3])}"] if missing else []) + (
                        [need.get("label") or "sign-in details"] if need is not None else [])
                    m = await create_monitor_record(
                        ctx, mi, setup_state="needs_input" if missing else "needs_credentials", check_capacity=False, project=project,
                        channels=channels, destination_checked=True, setup_auth=sa,
                        setup_note=f"Waiting for {' and '.join(waiting_for)}.",
                    )
                    if need is None and auth is not None and auth.type != "none":
                        _set_credentials(ctx.db, m, auth)
                else:
                    m = await create_monitor_record(ctx, mi, check_capacity=False, project=project, channels=channels, destination_checked=True)
                if step is not None:
                    m.setup_step, m.setup_step_encrypted = seal(step)
        except AppError as ae:
            skipped.append({"key": e.key, "name": name, "reason": ae.message})
            continue
        created_keys.add(e.key)
        item = {"key": e.key, "monitor_id": str(m.id), "name": m.name}
        if is_write(m.method):
            item["changes_data"] = True
            item["allow_writes"] = bool(m.allow_writes)
            if not m.allow_writes:
                held_writes.append(m.name)
        if step is not None:
            item["signs_in_with"] = step["name"]
        created.append(item)
        if need is not None or missing:
            needs.append({**item, "scheme_id": need["id"] if need else None, "label": need.get("label") if need else None,
                          "type": need["type"] if need else None, "header_name": need.get("header_name") if need else None,
                          "missing_values": missing[:20], "setup_state": m.setup_state})
    if static_captured:
        shown = ", ".join(f"{_humanize(k)} = {_display_value(k, v)}" for k, v in list(static_captured.items())[:4])
        notes.append(f"Values captured when you ran the collection are used as fixed values ({shown}). "
                     "If those records are deleted, edit the monitor's address.")
    if held_writes:
        shown = ", ".join(f"“{n}”" for n in held_writes[:4]) + (f" and {len(held_writes) - 4} more" if len(held_writes) > 4 else "")
        one = len(held_writes) == 1
        notes.append(f"{shown} {'changes' if one else 'change'} data (creates/updates/deletes), so {'it is' if one else 'they are'} paused. "
                     f"We won't run {'it' if one else 'them'} automatically unless you turn {'it' if one else 'them'} on.")
    if from_writes:
        shown = ", ".join(f"{_humanize(k)} (from “{n}”)" for k, n in list(from_writes.items())[:3])
        notes.append(f"{shown}: these IDs were created by the test run, so they aren't fixed into monitor addresses. "
                     "Enter the ID of a record that will stay under “Needs details”.")
    signed = sorted({c["signs_in_with"] for c in created if c.get("signs_in_with")})
    if signed:
        notes.append(f"Monitors that need a fresh sign-in run “{signed[0]}” before every check, so tokens never expire.")

    meta = dict(s.meta or {})
    meta["created_keys"] = sorted(created_keys)
    s.meta = meta
    flag_modified(s, "meta")
    s.committed_at = datetime.now(timezone.utc)
    audit(ctx.db, ctx.ws_id, ctx.user.id, "monitors.imported", "import", s.id,
          f"Imported {len(created)} monitor(s) from {FORMAT_LABELS.get(s.source_format, s.source_format)}",
          {"created": len(created), "skipped": len(skipped), "needs_credentials": len(needs), "format": s.source_format,
           "project_id": str(project.id)})
    ctx.db.commit()
    msg = f"Created {len(created)} monitor{'s' if len(created) != 1 else ''}."
    return ok({"created": created, "skipped": skipped, "needs_credentials": needs, "notes": notes,
               "project": {"id": str(project.id), "name": project.name, "client_id": str(client.id), "client_name": client.name},
               "interval_seconds": interval}, msg)


# ---------------------------------------------------------------- credential hand-off
class CredentialRequestIn(Schema):
    monitor_ids: list[uuid.UUID] = Field(min_length=1, max_length=200)
    member_user_ids: list[uuid.UUID] = Field(default_factory=list, max_length=20)
    emails: list[str] = Field(default_factory=list, max_length=20)
    message: str | None = Field(default=None, max_length=1000)


@router.post("/monitors/credential-requests")
def request_credentials(body: CredentialRequestIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    hit(f"credential-request:{ctx.user.id}", 20, 3600)
    if not body.member_user_ids and not body.emails:
        raise bad_request("RECIPIENTS_REQUIRED", "Choose at least one teammate to ask.")
    rows = ctx.db.execute(
        select(WorkspaceMember, User).join(User, User.id == WorkspaceMember.user_id).where(WorkspaceMember.workspace_id == ctx.ws_id)
    ).all()
    by_uid = {u.id: (m, u) for m, u in rows}
    by_email = {u.email.lower(): (m, u) for m, u in rows}
    recipients: dict[uuid.UUID, tuple[WorkspaceMember, User]] = {}
    for uid in body.member_user_ids:
        if uid not in by_uid:
            raise bad_request("NOT_A_MEMBER", "One of the selected people isn't in this workspace.")
        recipients[uid] = by_uid[uid]
    for em in body.emails:
        hitm = by_email.get(em.strip().lower())
        if not hitm:
            raise bad_request("NOT_A_MEMBER", f"{em} isn't in this workspace yet. Invite them from Team first.")
        recipients[hitm[1].id] = hitm
    for m, u in recipients.values():
        if not role_allows(m.role, "manage"):
            raise bad_request(
                "ROLE_CANT_ADD_CREDENTIALS",
                f"{u.full_name or u.email} can't add credentials with the {m.role} role. Ask an owner to make them an admin first.",
            )
    monitors = [_get_monitor(ctx, str(i)) for i in body.monitor_ids]
    waiting = [m for m in monitors if m.setup_state in ("needs_credentials", "needs_input")]
    if not waiting:
        raise bad_request("NOTHING_WAITING", "None of these monitors are waiting for details.")
    s = get_settings()
    ids = ",".join(str(m.id) for m in waiting)
    link = f"{s.public_web_url.rstrip('/')}/app/monitors/credentials?ids={ids}&ws={ctx.ws_id}"
    groups: dict[str, list[str]] = {}
    for m in waiting:
        a = m.setup_auth or {}
        label = a.get("label") or ("Values: " + ", ".join(_humanize(x) for x in (a.get("needs_values") or [])[:3]) if a.get("needs_values") else "Sign-in details")
        groups.setdefault(label, []).append(m.name)
    lines = [f"{ctx.user.full_name or ctx.user.email} set up monitoring for {len(waiting)} API endpoint(s) in "
             f"{ctx.workspace.name} and needs a developer to add a few details (sign-in details or IDs):"]
    for label, names in groups.items():
        shown = ", ".join(names[:8]) + (f" and {len(names) - 8} more" if len(names) > 8 else "")
        lines.append(f"• {label}: {shown}")
    if body.message:
        lines.append(f"Note from {ctx.user.full_name or 'your teammate'}: “{body.message}”")
    lines.append("The monitors start automatically once the details are saved. Values are encrypted and never shown again.")
    text = "\n\n".join(lines) + f"\n\nAdd the credentials: {link}\n"
    sent = []
    now = datetime.now(timezone.utc)
    for _, u in recipients.values():
        send_email(ctx.db, u.email, f"Sign-in details needed for {len(waiting)} API monitor(s)", text,
                   simple_html("Sign-in details needed", lines, ("Add credentials", link)), category="credentials")
        sent.append(u.email)
    for m in waiting:
        a = dict(m.setup_auth or {})
        a["requested_to"] = sorted(set((a.get("requested_to") or []) + sent))
        a["requested_at"] = now.isoformat()
        m.setup_auth = a
        base_note = (m.setup_note or "Waiting for details.").split(" from ")[0].rstrip(".")
        m.setup_note = f"{base_note} from {', '.join(a['requested_to'])}."
    audit(ctx.db, ctx.ws_id, ctx.user.id, "monitors.credentials_requested", "monitor", None,
          f"Asked {', '.join(sent)} for credentials on {len(waiting)} monitor(s)", {"ids": [str(m.id) for m in waiting]})
    ctx.db.commit()
    return ok({"sent_to": sent, "monitors": len(waiting)}, f"Request sent to {', '.join(sent)}.")


class CredentialsIn(Schema):
    auth: AuthIn


class BulkCredentialsIn(Schema):
    monitor_ids: list[uuid.UUID] = Field(min_length=1, max_length=200)
    auth: AuthIn


def _fill(ctx: WorkspaceContext, m: Monitor, auth: AuthIn) -> bool:
    if auth.type == "none":
        raise bad_request("AUTH_INCOMPLETE", "Choose how this API signs in.")
    if auth.type == "api_key" and not auth.header_name:
        auth = auth.model_copy(update={"header_name": (m.setup_auth or {}).get("header_name") or "X-API-Key"})
    if auth.secret() is None:
        raise bad_request("AUTH_INCOMPLETE", "Enter the credential value.")
    _set_credentials(ctx.db, m, auth)
    started = False
    if m.setup_state == "needs_input":
        # still waiting for values (IDs etc.): the sign-in part is done
        m.setup_auth = {k: v for k, v in (m.setup_auth or {}).items() if k not in ("type", "header_name", "label", "scheme_key")}
        m.setup_note = "Waiting for values: " + ", ".join(_humanize(x) for x in (m.setup_auth or {}).get("needs_values", [])[:3]) + "."
        return False
    if m.setup_state != "ready":
        m.setup_state = "ready"
        m.setup_note = None
        m.setup_auth = None
        if not writes_allowed(m):
            m.setup_note = WRITE_NOTE  # set up, but a write request still waits for its own confirmation
            return False
        m.is_paused = False
        m.status = "pending"
        m.consecutive_failures = 0
        m.next_check_at = datetime.now(timezone.utc)  # the scheduler picks it up on its next tick
        started = True
    return started


@router.patch("/monitors/{monitor_id}/credentials")
def set_monitor_credentials(monitor_id: str, body: CredentialsIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    m = _get_monitor(ctx, monitor_id)
    started = _fill(ctx, m, body.auth)
    audit(ctx.db, ctx.ws_id, ctx.user.id, "monitor.credentials_set", "monitor", m.id, f"Added credentials for {m.name}")
    ctx.db.commit()
    return ok(monitor_out(ctx.db, m, _names(ctx.db, [m]), full=True),
              "Credentials saved. Monitoring has started." if started else "Credentials saved.")


@router.post("/monitors/credentials/bulk")
def set_bulk_credentials(body: BulkCredentialsIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    ctx.require("manage")
    monitors = [_get_monitor(ctx, str(i)) for i in body.monitor_ids]
    started = sum(1 for m in monitors if _fill(ctx, m, body.auth))
    audit(ctx.db, ctx.ws_id, ctx.user.id, "monitor.credentials_set", "monitor", None,
          f"Added credentials for {len(monitors)} monitor(s)", {"ids": [str(m.id) for m in monitors]})
    ctx.db.commit()
    return ok({"updated": len(monitors), "started": started},
              f"Saved for {len(monitors)} monitor(s). {started} started." if started else f"Saved for {len(monitors)} monitor(s).")


@router.get("/monitors-setup/summary")
def setup_summary(ctx: WorkspaceContext = Depends(get_workspace_context)):
    """Small counter for the overview notice."""
    rows = ctx.db.execute(
        ctx.scope(select(Monitor.setup_state, func.count()).where(Monitor.archived_at.is_(None), Monitor.setup_state != "ready")
                  .group_by(Monitor.setup_state), Monitor)
    ).all()
    by = {k: int(n) for k, n in rows}
    return ok({"needs_credentials": by.get("needs_credentials", 0), "needs_input": by.get("needs_input", 0), "total": sum(by.values())})


class CompleteSetupIn(Schema):
    monitor_ids: list[uuid.UUID] = Field(min_length=1, max_length=200)
    values: dict[str, str] = Field(default_factory=dict)
    auth: AuthIn | None = None


def _fill_values(m: Monitor, values: dict[str, str]) -> list[str]:
    """Substitute {{var}} placeholders in a waiting monitor; -> names still missing."""
    vals = {k: v.strip() for k, v in values.items() if isinstance(v, str) and v.strip()}
    runtime = {r["var"] for r in ((m.setup_step or {}).get("extract") or [])}
    if vals:
        m.url = substitute(m.url, vals) or m.url
        m.headers = [{**h, "value": substitute(h.get("value"), vals) or ""} for h in m.headers or []]
        m.query_params = [{**q, "value": substitute(q.get("value"), vals) or ""} for q in m.query_params or []]
        m.body = substitute(m.body, vals)
    left = find_vars(m.url, *(h.get("value") for h in m.headers or []), *(q.get("value") for q in m.query_params or []), m.body)
    return [x for x in left if x not in runtime]


@router.post("/monitors/setup/complete")
async def complete_setup(body: CompleteSetupIn, ctx: WorkspaceContext = Depends(get_workspace_context)):
    """Fill in missing values (IDs etc.) and/or sign-in details for waiting monitors; ready ones start right away."""
    ctx.require("manage")
    monitors = [_get_monitor(ctx, str(i)) for i in body.monitor_ids]
    started, still = 0, []
    for m in monitors:
        if m.setup_state == "ready":
            continue
        left = _fill_values(m, body.values)
        if left:
            a = dict(m.setup_auth or {})
            a["needs_values"] = left
            m.setup_auth = a
            m.setup_state = "needs_input"
            still.append({"id": str(m.id), "name": m.name, "missing_values": left})
            flag_modified(m, "setup_auth")
            continue
        # destination may only be known now (e.g. an ID in the address)
        try:
            await resolve_safe(parse_target(m.url))
        except BlockedDestination as e:
            raise bad_request("BLOCKED_DESTINATION", f"{m.name}: blocked for safety: {e}")
        except DnsFailure:
            raise bad_request("DNS_ERROR", f"{m.name}: we couldn't find that website.")
        if m.setup_state == "needs_input":
            m.setup_state = "needs_credentials"  # values are complete; only sign-in may be left
        needs_creds = bool((m.setup_auth or {}).get("type")) and (m.setup_auth or {}).get("scheme_key") is not None
        if needs_creds and body.auth is None:
            a = {k: v for k, v in (m.setup_auth or {}).items() if k != "needs_values"}
            m.setup_auth = a
            m.setup_state = "needs_credentials"
            m.setup_note = f"Waiting for {a.get('label') or 'sign-in details'}."
            still.append({"id": str(m.id), "name": m.name, "missing_values": []})
            continue
        if body.auth is not None:
            started += 1 if _fill(ctx, m, body.auth) else 0
        else:
            m.setup_state, m.setup_note, m.setup_auth = "ready", None, None
            if not writes_allowed(m):
                m.setup_note = WRITE_NOTE  # a write request still waits for its own confirmation
                continue
            m.is_paused, m.status, m.consecutive_failures = False, "pending", 0
            m.next_check_at = datetime.now(timezone.utc)
            started += 1
    audit(ctx.db, ctx.ws_id, ctx.user.id, "monitor.setup_completed", "monitor", None,
          f"Completed setup for {len(monitors)} monitor(s)", {"ids": [str(m.id) for m in monitors], "started": started})
    ctx.db.commit()
    msg = f"{started} monitor{'s' if started != 1 else ''} started." if started else "Saved."
    return ok({"updated": len(monitors), "started": started, "still_waiting": still}, msg)

