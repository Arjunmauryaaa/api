"""Monitor setup step: one request run before every check (typically "sign in"), whose response
values are injected into that check only.

The full step (URL, headers, body, credentials) is stored encrypted on the monitor
(`setup_step_encrypted`); the public part (`setup_step`) only has the name, method, display URL and
the variable names it extracts. Extracted values live in memory for one check and are never
persisted or logged.
"""
from __future__ import annotations

import json
from typing import Any

import httpx

from app.core.security import decrypt_json, encrypt_json
from app.services.importers.base import substitute
from app.services.importers.chaining import extract_value


def seal(step: dict[str, Any]) -> tuple[dict[str, Any], str]:
    """-> (public view, encrypted blob)."""
    public = {
        "name": step.get("name") or "Sign in",
        "method": step.get("method") or "POST",
        "url": step.get("display_url") or step.get("url"),
        "extract": [{"var": r["var"], "source": r.get("source", "body"), "path": r.get("path"), "header": r.get("header")} for r in step.get("extract") or []],
    }
    return public, encrypt_json(step)


async def run_setup_step(
    encrypted: str, transport: httpx.AsyncBaseTransport | None = None, info: dict[str, Any] | None = None
) -> tuple[dict[str, str] | None, str | None]:
    """-> (values, None) on success, (None, plain-English reason) on failure.

    `info` (optional) is filled with safe facts for the failure diagnosis: name, status_code, reason,
    error_code. Never the step's request, credentials or response body.
    """
    if info is None:
        info = {}
    from app.services.check_runner import build_probe_request
    from app.services.http_probe import probe

    try:
        step = decrypt_json(encrypted)
    except ValueError:
        info.update({"name": "Sign in", "reason": "unreadable"})
        return None, "The sign-in step can't be read any more. Re-import or edit this monitor."
    name = step.get("name") or "Sign in"
    info["name"] = name
    req = build_probe_request(
        url=step["url"],
        method=step.get("method") or "POST",
        headers=step.get("headers") or [],
        query_params=step.get("query_params") or [],
        body=step.get("body"),
        body_content_type=step.get("body_content_type"),
        timeout_ms=int(step.get("timeout_ms") or 10000),
        auth_type=step.get("auth_type") or "none",
        secret=step.get("secret"),
    )
    res = await probe(req, transport=transport)
    if not res.ok:
        info.update({"error_code": res.error_code or "unknown", "reason": res.error_message or "no answer"})
        return None, f"Sign-in step “{name}” failed: {res.error_message or 'no answer'}"
    if (res.status_code or 0) >= 400:
        from app.services.diagnosis import extract_api_message

        info["status_code"] = res.status_code
        msg = extract_api_message(res.body, res.content_type)
        if msg:
            info["reason"] = msg
        return None, f"Sign-in step “{name}” answered HTTP {res.status_code}. Check the sign-in details."
    try:
        doc = json.loads(res.body.decode("utf-8", errors="replace")) if res.body else None
    except ValueError:
        doc = None
    values: dict[str, str] = {}
    for rule in step.get("extract") or []:
        v = extract_value(rule, doc, res.headers)
        if v in (None, ""):
            where = rule.get("path") or rule.get("header") or "the response"
            info.update({"status_code": res.status_code, "reason": f"didn't return {rule['var']} (looked in {where})"})
            return None, f"Sign-in step “{name}” didn't return {rule['var']} (looked in {where})."
        values[rule["var"]] = v
    return values, None


def inject(fields: dict[str, Any], secret: dict[str, Any] | None, values: dict[str, str]) -> tuple[dict[str, Any], dict[str, Any] | None]:
    """Fill {{var}} placeholders in the request fields and credential for this check only."""
    out = dict(fields)
    out["url"] = substitute(fields.get("url"), values) or fields.get("url")
    out["headers"] = [{**h, "value": substitute(h.get("value"), values) or ""} for h in fields.get("headers") or []]
    out["query_params"] = [{**q, "value": substitute(q.get("value"), values) or ""} for q in fields.get("query_params") or []]
    out["body"] = substitute(fields.get("body"), values)
    sec = None
    if secret is not None:
        sec = {k: (substitute(v, values) if isinstance(v, str) else v) for k, v in secret.items()}
    return out, sec
