"""Run checks once for CI (GitHub Action / CLI). Nothing is recorded: no results, incidents or alerts.

Every request goes through the same SSRF-safe probe as scheduled checks, including requests sent to
a `base_url` override (e.g. a staging deployment).
"""
from __future__ import annotations

import asyncio
from typing import Any
from urllib.parse import urlsplit, urlunsplit

import httpx
from sqlalchemy.orm import Session

from app.models import Monitor, Project
from app.services.check_runner import build_probe_request, expectations_for, load_secret
from app.services.dependencies import CATALOG as DEPENDENCY_CATALOG
from app.services.dependencies import read_status, third_party_diagnosis
from app.services.diagnosis import from_probe as diagnose_probe
from app.services.http_probe import ProbeRequest, probe
from app.services.importers.base import find_vars, substitute
from app.services.response_validator import Expectations, evaluate

SAFE = ("GET", "HEAD")
CONCURRENCY = 5


def rebase(url: str, base_url: str | None, project_base: str | None = None) -> str:
    """Point `url` at `base_url`: replace the project's base URL prefix if it matches, else the origin."""
    if not base_url:
        return url
    base = base_url.rstrip("/")
    if project_base and url.startswith(project_base.rstrip("/")):
        return base + url[len(project_base.rstrip("/")):]
    p, b = urlsplit(url), urlsplit(base)
    path = (b.path.rstrip("/") + p.path) if b.path not in ("", "/") else p.path
    return urlunsplit((b.scheme, b.netloc, path, p.query, ""))


def _skip(name: str, method: str, url: str, reason: str, **extra: Any) -> dict[str, Any]:
    return {"name": name, "method": method, "url": url, "status": "skipped", "passed": None, "reason": reason, **extra}


def _result(name: str, method: str, url: str, res: Any, outcome: str, diag: dict | None, fail_on: str,
            **extra: Any) -> dict[str, Any]:
    failed = outcome == "down" or (fail_on == "degraded" and outcome == "degraded")
    return {
        "name": name,
        "method": method,
        "url": url,
        "status": "failed" if failed else "passed",
        "passed": not failed,
        "outcome": outcome,
        "status_code": res.status_code,
        "latency_ms": res.latency_ms,
        "headline": diag.get("headline") if diag else None,
        "explanation": diag.get("explanation") if diag else None,
        "who": diag.get("who") if diag else None,
        "code": diag.get("code") if diag else None,
        "suggestions": (diag.get("suggestions") or [])[:3] if diag else [],
        **extra,
    }


async def run_monitors(db: Session, monitors: list[Monitor], project: Project, *, base_url: str | None,
                       allow_writes: bool, fail_on: str, transport: httpx.AsyncBaseTransport | None = None
                       ) -> list[dict[str, Any]]:
    jobs: list[tuple[Monitor, dict[str, Any], dict[str, Any] | None, Expectations]] = []
    out: list[dict[str, Any] | None] = []
    for m in monitors:
        url = rebase(m.url, base_url, project.base_url)
        if m.is_paused:
            out.append(_skip(m.name, m.method, url, "Paused in Pulseboard.", monitor_id=str(m.id)))
            continue
        if m.method not in SAFE and not getattr(m, "allow_writes", False):
            out.append(_skip(m.name, m.method, url, f"{m.method} changes data and this monitor isn't allowed to "
                             "send it. Turn on \"allow writes\" for the monitor first.", monitor_id=str(m.id)))
            continue
        if m.method not in SAFE and not allow_writes:
            out.append(_skip(m.name, m.method, url, f"{m.method} changes data; pass allow_writes=true to run it.",
                             monitor_id=str(m.id)))
            continue
        if m.setup_step_encrypted and base_url:
            out.append(_skip(m.name, m.method, url, "Uses a sign-in step, which isn't re-pointed by base_url yet.",
                             monitor_id=str(m.id)))
            continue
        if m.dependency_key and base_url:
            url = m.url  # third-party status pages are never re-pointed
        fields = {"url": url, "method": m.method, "headers": m.headers, "query_params": m.query_params,
                  "body": m.body, "body_content_type": m.body_content_type, "timeout_ms": m.timeout_ms,
                  "auth_type": m.auth_type}
        jobs.append((m, fields, load_secret(db, m), expectations_for(db, m)))
        out.append(None)
    db.commit()  # no locks or snapshots held during network calls

    sem = asyncio.Semaphore(CONCURRENCY)

    async def one(m: Monitor, fields: dict[str, Any], secret: dict[str, Any] | None, exp: Expectations) -> dict[str, Any]:
        url = fields["url"]
        async with sem:
            step_info: dict[str, Any] = {}
            step_error = None
            if m.setup_step_encrypted:
                from app.services.setup_step import inject, run_setup_step

                values, step_error = await run_setup_step(m.setup_step_encrypted, transport, step_info)
                if values:
                    fields, secret = inject(fields, secret, values)
            req = build_probe_request(**fields, secret=secret)
            if step_error:
                from app.services.http_probe import ProbeResult

                res = ProbeResult(ok=False, error_type="setup_failed", error_message=step_error)
            else:
                res = await probe(req, transport=transport)
        ev = evaluate(transport_ok=res.ok, error_type=res.error_type, error_message=res.error_message,
                      status_code=res.status_code, latency_ms=res.latency_ms, headers=res.headers, body=res.body,
                      truncated=res.truncated, exp=exp)
        diag = None
        dep = DEPENDENCY_CATALOG.get(m.dependency_key or "")
        if dep and res.ok and res.status_code and 200 <= res.status_code < 300:
            st = read_status(dep["format"], res.body)
            if st is not None:
                ev.outcome = st.outcome
                diag = None if st.outcome == "up" else third_party_diagnosis(dep, st)
        if diag is None and ev.outcome != "up":
            diag = diagnose_probe(res, ev, monitor=m, setup_step=step_info if step_error else None, include_body=False,
                                  timeout_ms=m.timeout_ms, url=url)
        return _result(m.name, m.method, url, res, ev.outcome, diag, fail_on, monitor_id=str(m.id),
                       third_party=bool(dep))

    done = await asyncio.gather(*(one(*j) for j in jobs))
    it = iter(done)
    return [x if x is not None else next(it) for x in out]


async def run_spec(spec: str, *, base_url: str | None, fail_on: str, limit: int,
                   transport: httpx.AsyncBaseTransport | None = None) -> tuple[str, list[dict[str, Any]]]:
    """Smoke-test the read-only endpoints of an OpenAPI / Postman / Insomnia / HAR / cURL import."""
    from app.services.importers import parse_any

    parsed = parse_any(spec)
    values = {k: v.get("value") for k, v in parsed.variables.items() if v.get("value")}
    if base_url:
        values["baseUrl"] = base_url.rstrip("/")
    out: list[dict[str, Any] | None] = []
    jobs: list[tuple[str, str, str, int]] = []
    for c in parsed.candidates[:limit]:
        name, method = c.name, c.method.upper()
        url = substitute(c.url_template, values) or c.resolved_url or ""
        if base_url and c.base_url and "{{baseUrl}}" not in c.url_template:
            old = substitute(c.base_url, values) or ""
            if old and url.startswith(old):
                url = base_url.rstrip("/") + url[len(old):]
        url = url.strip()
        if method not in SAFE:
            out.append(_skip(name, method, url, f"{method} changes data; imports only run read-only requests."))
            continue
        missing = find_vars(url, *(q["value"] for q in c.query))
        if missing or "{" in url:
            need = ", ".join(missing[:3]) or "a path value"
            out.append(_skip(name, method, url, f"Needs a value for {need}."))
            continue
        if not url.startswith(("http://", "https://")):
            out.append(_skip(name, method, url, "No full URL; pass base_url."))
            continue
        q = [{"name": x["name"], "value": substitute(x["value"], values) or ""} for x in c.query]
        jobs.append((name, method, url if not q else build_probe_request(
            url=url, method=method, headers=[], query_params=q, body=None, body_content_type=None,
            timeout_ms=10000, auth_type="none", secret=None).url, c.expected_status or 200))
        out.append(None)

    sem = asyncio.Semaphore(CONCURRENCY)

    async def one(name: str, method: str, url: str, expected: int) -> dict[str, Any]:
        async with sem:
            res = await probe(ProbeRequest(url=url, method=method, timeout_ms=10000), transport=transport)
        # Without credentials a protected endpoint answers 401/403: it is deployed and responding.
        ok_codes = [expected, *range(200, 400), 401, 403]
        ev = evaluate(transport_ok=res.ok, error_type=res.error_type, error_message=res.error_message,
                      status_code=res.status_code, latency_ms=res.latency_ms, headers=res.headers, body=res.body,
                      truncated=res.truncated, exp=Expectations(expected_statuses=sorted(set(ok_codes))))
        diag = diagnose_probe(res, ev, include_body=False, timeout_ms=10000, url=url, method=method) \
            if ev.outcome != "up" else None
        note = "Responds, but needs sign-in (not checked further)." if res.status_code in (401, 403) else None
        return _result(name, method, url, res, ev.outcome, diag, fail_on, note=note)

    done = await asyncio.gather(*(one(*j) for j in jobs))
    it = iter(done)
    return parsed.title or "Imported APIs", [x if x is not None else next(it) for x in out]
