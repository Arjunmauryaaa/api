"""Failure diagnosis: turn the raw facts of a failed check into an exact, plain-English explanation.

`build()` is a pure function over facts (no database, no network) and returns the `diagnosis`
contract stored on `MonitorResult.diagnosis`:

    {code, headline, explanation, phase, who, suggestions, details, evidence}

Primary cause is chosen by phase order (setup → dns → connect → tls → request → response status →
JSON → assertions/schema → changes → slow); every other problem found is kept in `details`.

Evidence is safe by construction: an allowlist of response headers, a <= 2 KB body excerpt with
secret-looking JSON keys masked and token-like text redacted, and never any request headers or
setup-step secrets.
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from html import unescape
from http import HTTPStatus
from typing import Any
from urllib.parse import urlsplit

from app.core.security import mask_secret

CODES = (
    "dns_not_found", "dns_failure", "connect_refused", "connect_timeout", "tls_expired", "tls_hostname_mismatch",
    "tls_untrusted", "tls_handshake", "read_timeout", "write_timeout", "redirect_loop", "too_many_redirects",
    "blocked_destination", "response_too_large", "http_auth", "http_forbidden", "http_not_found", "http_rate_limited",
    "http_client_error", "http_server_error", "http_bad_gateway", "http_unavailable", "http_gateway_timeout",
    "unexpected_status", "invalid_json", "assertion_failed", "schema_failed", "breaking_change", "slow_response",
    "setup_step_failed", "third_party_incident", "unknown",
)
EDIT = "Edit checks"  # the UI action name; suggestions point at it for causes on the user's side

EVIDENCE_HEADERS = (
    "content-type", "retry-after", "www-authenticate", "server", "x-request-id", "request-id", "x-amzn-requestid",
    "cf-ray", "location", "cache-control", "content-length",
)
REQUEST_ID_HEADERS = ("x-request-id", "request-id", "x-amzn-requestid", "cf-ray")
BODY_LIMIT = 2048
MSG_LIMIT = 300

_SECRET_KEY = re.compile(
    r"(?i)(token|passw|pwd|secret|api[-_]?key|apikey|^key$|_key$|authorization|^auth$|cookie|session|credential|"
    r"signature|private|otp)"
)
_JWT = re.compile(r"eyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*")
_HEADER_SECRET = re.compile(r"(?i)((?:access_?token|api_?key|password|secret|session(?:id)?|sig(?:nature)?)=)([^\s&;,\"]+)")
_TAGS = re.compile(r"<[^>]+>")
_TITLE = re.compile(r"(?is)<title[^>]*>(.*?)</title>")
_HEADING = re.compile(r"(?is)<h[1-3][^>]*>(.*?)</h[1-3]>")


# ================================================================== masking / evidence
_TEXT_SECRET = re.compile(
    r"(?i)\b(authorization|bearer|basic|api[-_]?key|apikey|password|passwd|pwd|token|access_token|refresh_token|"
    r"id_token|secret|client_secret|session(?:id)?|cookie)(\s*[=:]\s*[\"']?|\s+)((?:bearer|basic|token)\s+)?"
    r"([A-Za-z0-9._~+/=-]{6,})"
)


def _looks_secret(v: str) -> bool:
    return len(v) >= 16 or (any(c.isdigit() for c in v) and any(c.isalpha() for c in v)) or not v.isalpha()


def redact_text(text: str) -> str:
    """Token-like values in free text (`token=…`, `Bearer …`, `password: …`, JWTs); plain words such as
    'token expired' are left alone so the API's own message stays readable."""
    if not text:
        return text
    out = _TEXT_SECRET.sub(
        lambda m: f"{m.group(1)}{m.group(2)}{m.group(3) or ''}[REDACTED]"
        if _looks_secret(m.group(4)) or m.group(3) or "=" in m.group(2) or ":" in m.group(2) else m.group(0),
        text,
    )
    return _JWT.sub("[REDACTED]", out)


def mask_json(obj: Any, depth: int = 0) -> Any:
    if depth > 20:
        return obj
    if isinstance(obj, dict):
        out = {}
        for k, v in obj.items():
            if isinstance(k, str) and _SECRET_KEY.search(k) and v not in (None, "", [], {}):
                out[k] = mask_secret(v) if isinstance(v, str) else "••••••"
            else:
                out[k] = mask_json(v, depth + 1)
        return out
    if isinstance(obj, list):
        return [mask_json(v, depth + 1) for v in obj]
    if isinstance(obj, str):
        return _JWT.sub("[REDACTED]", obj)
    return obj


def safe_headers(headers: dict[str, str] | None) -> dict[str, str]:
    out: dict[str, str] = {}
    for k, v in (headers or {}).items():
        lk = k.lower()
        if lk not in EVIDENCE_HEADERS or v is None:
            continue
        val = str(v)[:300]
        if lk == "location":
            val = val.split("?", 1)[0]  # query strings may carry tokens
        val = _HEADER_SECRET.sub(lambda m: m.group(1) + "[REDACTED]", val)
        out[lk] = _JWT.sub("[REDACTED]", val)
    return out


def _decode(body: bytes | str | None) -> str:
    if body is None:
        return ""
    if isinstance(body, bytes):
        return body.decode("utf-8", errors="replace")
    return body


def _parse_json(text: str) -> tuple[bool, Any]:
    try:
        return True, json.loads(text)
    except (ValueError, TypeError):
        return False, None


def body_excerpt(body: bytes | str | None, content_type: str | None = None) -> tuple[str | None, bool]:
    """-> (masked excerpt <= 2 KB, truncated)."""
    text = _decode(body)
    if not text:
        return None, False
    ok, doc = _parse_json(text.strip())
    if ok and isinstance(doc, (dict, list)):
        text = json.dumps(mask_json(doc), ensure_ascii=False, indent=None)
    else:
        text = redact_text(text)
    truncated = len(text) > BODY_LIMIT
    return text[:BODY_LIMIT], truncated


def _clean(s: str) -> str:
    return re.sub(r"\s+", " ", unescape(_TAGS.sub(" ", s))).strip()


def extract_api_message(body: bytes | str | None, content_type: str | None = None) -> str | None:
    """The API's own error message from common shapes, masked, <= 300 chars."""
    text = _decode(body).strip()
    if not text:
        return None
    ok, doc = _parse_json(text)
    msg: str | None = None
    if ok:
        msg = _message_from_doc(doc)
    elif "<html" in text[:500].lower() or "<!doctype" in text[:200].lower() or "html" in (content_type or "").lower():
        m = _TITLE.search(text) or _HEADING.search(text)
        msg = _clean(m.group(1)) if m else None
    else:
        first = text.splitlines()[0] if text else ""
        msg = first.strip() or None
    if not msg:
        return None
    msg = redact_text(_JWT.sub("[REDACTED]", msg))
    return msg[:MSG_LIMIT]


def _as_text(v: Any) -> str | None:
    if isinstance(v, str) and v.strip():
        return v.strip()
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return str(v)
    return None


def _message_from_doc(doc: Any) -> str | None:
    if isinstance(doc, list) and doc:
        return _message_from_doc(doc[0]) if isinstance(doc[0], (dict, str)) else None
    if isinstance(doc, str):
        return doc.strip() or None
    if not isinstance(doc, dict):
        return None
    err = doc.get("error")
    # nested error object: {"error": {"message": "...", "code": ...}}
    if isinstance(err, dict):
        inner = _as_text(err.get("message")) or _as_text(err.get("description")) or _as_text(err.get("detail"))
        code = _as_text(err.get("code")) or _as_text(err.get("type"))
        if inner and code and code not in inner:
            return f"{code}: {inner}"
        if inner or code:
            return inner or code
    err_s = _as_text(err)
    desc = _as_text(doc.get("error_description"))
    message = _as_text(doc.get("message"))
    detail = doc.get("detail")
    title = _as_text(doc.get("title"))
    if isinstance(detail, list) and detail:  # FastAPI / pydantic validation errors
        d0 = detail[0]
        if isinstance(d0, dict):
            loc = ".".join(str(x) for x in d0.get("loc") or [] if x != "body")
            m = _as_text(d0.get("msg")) or _as_text(d0.get("message"))
            detail = f"{loc}: {m}" if loc and m else m
        else:
            detail = _as_text(d0)
    detail_s = _as_text(detail)
    if err_s:
        extra = desc or message or detail_s
        return f"{err_s}: {extra}" if extra and extra != err_s else err_s
    if title and detail_s:  # RFC 7807 problem details
        return f"{title}: {detail_s}" if detail_s != title else title
    for v in (message, detail_s, desc, title):
        if v:
            return v
    errors = doc.get("errors")
    if isinstance(errors, list) and errors:
        e0 = errors[0]
        if isinstance(e0, dict):
            return _as_text(e0.get("message")) or _as_text(e0.get("detail")) or _as_text(e0.get("title")) or _as_text(e0.get("msg"))
        return _as_text(e0)
    if isinstance(errors, dict) and errors:  # {"errors": {"field": ["msg"]}}
        k, v = next(iter(errors.items()))
        v0 = v[0] if isinstance(v, list) and v else v
        if _as_text(v0):
            return f"{k}: {_as_text(v0)}"
    return None


def _request_id(headers: dict[str, str], body: bytes | str | None) -> str | None:
    for h in REQUEST_ID_HEADERS:
        if headers.get(h):
            return str(headers[h])[:80]
    ok, doc = _parse_json(_decode(body).strip())
    if ok and isinstance(doc, dict):
        for k in ("request_id", "requestId", "trace_id", "traceId", "correlation_id"):
            if _as_text(doc.get(k)):
                return _as_text(doc.get(k))[:80]
    return None


# ================================================================== formatting
def fmt_duration(ms: int | float | None) -> str:
    if ms is None:
        return "?"
    if ms < 1000:
        return f"{int(round(ms))} ms"
    s = ms / 1000
    if s < 120:
        return f"{s:.0f} s" if abs(s - round(s)) < 0.05 else f"{s:.1f} s"
    m = s / 60
    return f"{m:.0f} min" if m < 120 else f"{m / 60:.1f} h"


def fmt_date(iso: str | None) -> str | None:
    if not iso:
        return None
    try:
        d = datetime.fromisoformat(iso.replace("Z", "+00:00"))
    except ValueError:
        return iso
    return f"{d.day} {d.strftime('%b %Y')}"


def fmt_time(d: datetime | None) -> str:
    if d is None:
        return "?"
    d = d.astimezone(timezone.utc)
    return f"{d.day} {d.strftime('%b %Y, %H:%M')} UTC"


def _quote(msg: str, limit: int = 70) -> str:
    m = msg if len(msg) <= limit else msg[: limit - 1].rstrip() + "…"
    return f"'{m}'"


def status_text(code: int | None) -> str | None:
    if code is None:
        return None
    try:
        return HTTPStatus(code).phrase
    except ValueError:
        return None


def _retry_after_text(v: str | None) -> str | None:
    if not v:
        return None
    v = v.strip()
    if v.isdigit():
        return fmt_duration(int(v) * 1000)
    try:
        from email.utils import parsedate_to_datetime

        return "until " + fmt_time(parsedate_to_datetime(v))
    except (TypeError, ValueError):
        return v[:40]


def _jpath(p: str | None) -> str:
    p = (p or "").strip()
    if not p or p == "$":
        return "$"
    if p.startswith("$"):
        return p
    return "$." + p if not p.startswith("[") else "$" + p


def _field(p: str | None) -> str:
    """Human field name: `$.items[0].price` -> `items[0].price`."""
    p = (p or "").strip()
    if p.startswith("$"):
        p = p[1:].lstrip(".")
    return p or "the response"


_OP_LABEL = {
    "exists": "should exist",
    "not_exists": "should not exist",
    "equals": "should equal {e}",
    "not_equals": "should not equal {e}",
    "contains": "should contain {e}",
    "not_contains": "should not contain {e}",
    "matches": "should match /{e}/",
    "is_email": "should be an email address",
    "is_uuid": "should be a UUID",
    "is_url": "should be a URL",
    "gt": "should be greater than {e}",
    "gte": "should be at least {e}",
    "lt": "should be less than {e}",
    "lte": "should be at most {e}",
    "between": "should be between {e}",
    "length_eq": "should have length {e}",
    "length_gte": "should have length of at least {e}",
    "length_lte": "should have length of at most {e}",
    "not_empty": "should not be empty",
}
_ARTICLE = {"string": "a string", "number": "a number", "integer": "a whole number", "boolean": "true/false",
            "object": "an object", "array": "a list", "null": "null"}


def _fmt_expected(e: Any) -> str:
    if isinstance(e, list) and len(e) == 2:
        return f"{e[0]} and {e[1]}"
    if isinstance(e, str):
        return json.dumps(e)
    return json.dumps(e, default=str)


def _assertion_item(f: dict[str, Any]) -> dict[str, Any]:
    op = f.get("operator")
    path = f.get("path") or ""
    exp = f.get("expected")
    source = f.get("source", "body")
    name = f"header {path}" if source == "header" else f"`{_field(path)}`"
    if op == "type":
        label = f"{name} should be {_ARTICLE.get(str(exp), str(exp))}"
    elif op in _OP_LABEL and "expected" in f:
        label = f"{name} " + _OP_LABEL[op].format(e=_fmt_expected(exp) if op != "matches" else exp)
    else:
        label = f.get("message") or "Check failed"
    item: dict[str, Any] = {"label": label[:200], "path": path if source == "header" else _jpath(path), "operator": op}
    if "expected" in f and exp is not None:
        item["expected"] = exp if isinstance(exp, (str, int, float, bool)) else json.dumps(exp, default=str)[:120]
    if f.get("actual") is not None:
        item["actual"] = str(f["actual"])[:160]
    elif f.get("message"):
        m = re.search(r", got (.+)$", f["message"])
        if m:
            item["actual"] = m.group(1)[:160]
    return item


def _content_type_item(f: dict[str, Any]) -> dict[str, Any]:
    exp = f.get("expected")
    act = f.get("actual")
    if exp is None:
        m = re.match(r"Expected content type (.+), got (.+)$", f.get("message") or "")
        if m:
            exp, act = m.group(1), m.group(2)
    return {"label": f"Content type should be {exp}", "path": "header content-type", "operator": "contains",
            "expected": exp, "actual": act}


def _change_item(c: dict[str, Any]) -> dict[str, Any]:
    frm, to = c.get("from"), c.get("to")
    if "from" not in c and c.get("kind") == "type_changed":
        m = re.search(r": (\S+) → (\S+)$", c.get("message") or "")
        if m:
            frm, to = m.group(1), m.group(2)
    return {"kind": c.get("kind"), "path": _jpath(c.get("path")), "from": frm, "to": to}


def _change_sentence(c: dict[str, Any]) -> str:
    f = f"`{_field(c['path'])}`"
    if c["kind"] == "removed":
        return f"{f} was removed"
    if c["kind"] == "type_changed":
        return f"{f} changed from {c.get('from') or '?'} to {c.get('to') or '?'}"
    return f"{f} was added"


# ================================================================== main builder
def build(
    *,
    outcome: str,
    error_code: str | None = None,
    error_type: str | None = None,
    error_message: str | None = None,
    error_detail: dict[str, Any] | None = None,
    status_code: int | None = None,
    reason_phrase: str | None = None,
    headers: dict[str, str] | None = None,
    body: bytes | str | None = None,
    content_type: str | None = None,
    truncated: bool = False,
    failures: list[dict[str, Any]] | None = None,
    changes: list[dict[str, Any]] | None = None,
    change_severity: str | None = None,
    latency_ms: int | None = None,
    latency_limit_ms: int | None = None,
    timeout_ms: int | None = None,
    elapsed_ms: int | None = None,
    timings: dict[str, int | None] | None = None,
    method: str | None = None,
    host: str | None = None,
    ip: str | None = None,
    port: int | None = None,
    url_path: str | None = None,
    scheme: str | None = None,
    redirects: list[dict[str, Any]] | None = None,
    cert: dict[str, Any] | None = None,
    setup_step: dict[str, Any] | None = None,
    auth_type: str | None = None,
    include_body: bool = True,
    max_bytes: int | None = None,
) -> dict[str, Any] | None:
    """Return the diagnosis for a non-`up` result, else None."""
    if outcome == "up":
        return None
    headers = {k.lower(): v for k, v in (headers or {}).items()}
    failures = failures or []
    changes = changes or []
    error_detail = error_detail or {}
    content_type = content_type or headers.get("content-type")
    hname = host or "the server"
    has_response = status_code is not None and not setup_step and not error_code and not error_type

    # ---------------------------------------------------------- details (facts)
    details: dict[str, Any] = {}
    for k, v in (("host", host), ("ip", ip), ("port", port), ("scheme", scheme), ("method", method), ("url_path", url_path)):
        if v not in (None, ""):
            details[k] = v
    if status_code is not None and not setup_step:
        details["status_code"] = status_code
        st = reason_phrase or status_text(status_code)
        if st:
            details["status_text"] = st
    api_msg = extract_api_message(body, content_type) if has_response and (status_code or 0) >= 300 else None
    if api_msg:
        details["api_error_message"] = api_msg
    if headers.get("retry-after"):
        details["retry_after"] = str(headers["retry-after"])[:60]
    if headers.get("www-authenticate") and status_code in (401, 403, 407):
        details["www_authenticate"] = safe_headers({"www-authenticate": headers["www-authenticate"]})["www-authenticate"]
    if redirects:
        details["redirects"] = [{"status": r.get("status"), "location": str(r.get("location") or "")[:300]} for r in redirects[:10]]
    if cert:
        details["cert"] = {k: cert[k] for k in ("subject", "issuer", "not_after", "days_left", "hostname_match") if k in cert}

    status_fail = next((f for f in failures if f.get("rule") == "status"), None)
    json_fail = next((f for f in failures if f.get("rule") == "json"), None)
    check_fails = [f for f in failures if f.get("rule") in ("assertion", "content_type")]
    schema_fails = [f for f in failures if f.get("rule") == "schema"]
    if check_fails:
        details["failed_checks"] = [
            _content_type_item(f) if f.get("rule") == "content_type" else _assertion_item(f) for f in check_fails[:20]
        ]
    if schema_fails:
        details["schema_errors"] = [
            {"path": _jpath(f.get("path")), "message": _schema_msg(f)} for f in schema_fails[:20]
        ]
    notable = [c for c in changes if c.get("severity") in ("breaking", "warning")]
    if notable and outcome != "up":
        details["changes"] = [_change_item(c) for c in notable[:20]]
    json_error = None
    if json_fail:
        json_error = _json_error(json_fail, body)
        details["json_error"] = json_error
    if setup_step:
        details["setup_step"] = {k: setup_step[k] for k in ("name", "status_code", "reason") if setup_step.get(k) is not None}
    slow = bool(latency_limit_ms and latency_ms is not None and latency_ms > latency_limit_ms)
    if slow:
        details["latency_ms"] = latency_ms
        details["latency_limit_ms"] = latency_limit_ms

    # ---------------------------------------------------------- primary cause (phase order)
    code = _transport_code(error_code, error_type, error_message, error_detail)
    if setup_step:
        d = _setup(setup_step)
    elif code:
        if code in ("read_timeout", "write_timeout", "connect_timeout"):
            if elapsed_ms is not None:
                details["elapsed_ms"] = elapsed_ms
            if timeout_ms:
                details["timeout_ms"] = timeout_ms
        d = _transport(code, hname, ip, port, method, url_path, timeout_ms, elapsed_ms, cert, redirects,
                       error_message, error_detail)
    elif status_fail is not None and status_code is not None:
        d = _status(status_code, status_fail, details, hname, method, url_path, auth_type, headers, body, outcome)
    elif json_fail is not None:
        d = _json(json_fail, json_error or {}, body, content_type, truncated, max_bytes, status_code)
    elif check_fails or schema_fails:
        first = next(f for f in failures if f.get("rule") in ("assertion", "content_type", "schema"))
        d = _schema(details["schema_errors"]) if first.get("rule") == "schema" else _checks(details["failed_checks"])
    elif notable:
        d = _changes(details["changes"], change_severity)
    elif slow:
        d = _slow(latency_ms, latency_limit_ms, timings)
    else:
        d = {
            "code": "unknown",
            "headline": (error_message or "The check failed for an unknown reason.")[:120],
            "explanation": "We couldn't pin down the exact reason from this check's data.",
            "phase": "response",
            "who": "unknown",
            "suggestions": ["Run the check again (Run now) to collect fresh details."],
        }
    d["details"] = details
    if has_response:
        ev: dict[str, Any] = {"status_code": status_code, "response_headers": safe_headers(headers)}
        if include_body:
            exc, cut = body_excerpt(body, content_type)
            if exc is not None:
                ev["body_excerpt"] = exc
                ev["body_truncated"] = bool(cut or truncated)
        d["evidence"] = ev
    return _finish(d)


def _finish(d: dict[str, Any]) -> dict[str, Any]:
    d["headline"] = d["headline"].strip()
    if len(d["headline"]) > 140:
        d["headline"] = d["headline"][:139].rstrip() + "…"
    d["suggestions"] = [s for s in d.get("suggestions", []) if s][:5]
    order = ("code", "headline", "explanation", "phase", "who", "suggestions", "details", "evidence")
    return {k: d[k] for k in order if k in d and d[k] not in (None, {})}


def _schema_msg(f: dict[str, Any]) -> str:
    msg = f.get("message") or ""
    if f.get("kind") == "missing":
        return "is a required property"
    p = f.get("path") or ""
    if msg.startswith(p + ": "):
        return msg[len(p) + 2:]
    return msg


def _json_error(f: dict[str, Any], body: bytes | str | None) -> dict[str, Any]:
    out: dict[str, Any] = {}
    line, col, msg = f.get("line"), f.get("column"), f.get("error")
    text = _decode(body)
    if line is None and text:
        try:
            json.loads(text)
        except json.JSONDecodeError as e:
            line, col, msg = e.lineno, e.colno, e.msg
        except ValueError:
            pass
    if msg is None:
        m = re.search(r"JSON[^:]*: (.+?)(?:: line (\d+) column (\d+))?(?: \(char \d+\))?$", f.get("message") or "")
        if m:
            msg = m.group(1)
            if m.group(2):
                line, col = int(m.group(2)), int(m.group(3))
    out["message"] = (msg or ("Empty response" if f.get("empty") else "Not valid JSON"))[:160]
    if line is not None:
        out["line"] = line
        out["column"] = col
        lines = text.splitlines()
        if text and 0 < line <= len(lines):
            src = lines[line - 1]
            c = (col or 1) - 1
            start = max(0, c - 40)
            out["snippet"] = redact_text(src[start: start + 80])
    return out


# ================================================================== transport
_OLD_TYPES = {
    "dns_error": "dns_failure",
    "connect_timeout": "connect_timeout",
    "timeout": "read_timeout",
    "blocked_destination": "blocked_destination",
    "setup_failed": "setup_step_failed",
}


def _transport_code(error_code: str | None, error_type: str | None, message: str | None, detail: dict) -> str | None:
    if error_code:
        return error_code if error_code in CODES else "unknown"
    if not error_type:
        return None
    low = (message or "").lower()
    if error_type == "tls_error":
        if "expired" in low or "not yet valid" in low:
            return "tls_expired"
        if "hostname mismatch" in low or "doesn't match" in low or "not valid for" in low:
            return "tls_hostname_mismatch"
        if "self signed" in low or "self-signed" in low or "unable to get local issuer" in low or "verify failed" in low:
            return "tls_untrusted"
        return "tls_handshake"
    if error_type == "connection_error":
        return "connect_refused"
    if error_type == "too_many_redirects":
        return "redirect_loop" if "loop" in low else "too_many_redirects"
    if error_type == "protocol_error":
        detail["closed"] = True
        return "unknown"
    return _OLD_TYPES.get(error_type, "unknown")


def _transport(code, host, ip, port, method, path, timeout_ms, elapsed_ms, cert, redirects, message, detail) -> dict:
    at = f" ({ip})" if ip and ip != host else ""
    req = f"{method or 'GET'} {path or '/'}"
    t = fmt_duration(timeout_ms) if timeout_ms else None
    edit_url = f"Check the address for typos in {EDIT} → Request."
    if code == "dns_not_found":
        return _d(code, f"Couldn't find the server {host}: the domain doesn't exist or its DNS is misconfigured.",
                  f"The DNS lookup for {host} answered 'no such domain', so there is no address to connect to.",
                  "dns", "your_settings",
                  [f"Check the URL for typos in “{host}” ({EDIT} → Request).",
                   "If the address is right, ask the API provider whether the domain expired or its DNS records were removed."])
    if code == "dns_failure":
        kind = (detail or {}).get("dns")
        if kind == "timeout":
            return _d(code, f"The DNS lookup for {host} timed out.",
                      f"We asked DNS for the address of {host} but got no answer within 5 s. This is usually a temporary "
                      "problem with the domain's DNS servers.", "dns", "network",
                      ["Usually temporary: we keep checking and will tell you when it recovers.",
                       f"If it continues, ask the API provider to check the DNS servers for {host}."])
        return _d(code, f"Couldn't look up the address of {host} (DNS lookup failed).",
                  f"DNS didn't return an address for {host}. Either the domain doesn't exist or its DNS servers had a problem.",
                  "dns", "network",
                  [f"Check the URL for typos in “{host}” ({EDIT} → Request).",
                   "If the address is right, it's usually temporary; ask the API provider if it continues."])
    if code == "connect_refused":
        reset = (detail or {}).get("reset")
        head = f"The server {host} {'reset' if reset else 'refused'} the connection on port {port}." if port else \
            f"The server {host} refused the connection."
        return _d(code, head,
                  f"We found the server{at}, but nothing accepted the connection on port {port}. The service is probably "
                  "stopped, restarting, or listening on a different port.", "connect", "api_provider",
                  ["Ask the API provider whether the service is down or being deployed.",
                   f"Check the port in the URL is right ({EDIT} → Request)."])
    if code == "connect_timeout":
        return _d(code, f"Couldn't connect to {host}: no answer within {fmt_duration(elapsed_ms) if elapsed_ms else t}.",
                  f"We found the server{at}, but it didn't accept the connection on port {port}. The server may be down or "
                  "overloaded, or a firewall is blocking outside traffic.", "connect", "api_provider",
                  ["Ask the API provider whether the server is up and whether a firewall blocks outside traffic.",
                   "If the API only accepts listed IP addresses, ask them to allow Pulseboard's monitoring IPs."])
    if code == "tls_expired":
        c = cert or {}
        when = fmt_date(c.get("not_after"))
        days = c.get("days_left")
        if when and days is not None and days < 0:
            n = abs(days)
            head = f"The security certificate expired on {when} ({n} day{'s' if n != 1 else ''} ago)."
        elif when and days is not None and days >= 0 and (detail or {}).get("verify_code") == 9:
            head = "The security certificate isn't valid yet."
        elif when:
            head = f"The security certificate expired on {when}."
        else:
            head = f"The security certificate for {host} has expired."
        return _d(code, head,
                  f"{host} presented a certificate{_cert_who(c)} that is no longer valid, so apps and browsers refuse to "
                  "connect securely.", "tls", "api_provider",
                  [f"Ask the API provider to renew the TLS/SSL certificate for {host}.",
                   "If they use Let's Encrypt, their automatic renewal probably failed: they should check the renewal job."])
    if code == "tls_hostname_mismatch":
        c = cert or {}
        names = ", ".join((c.get("names") or [])[:4]) or c.get("subject") or "another name"
        return _d(code, f"The security certificate isn't valid for {host}.",
                  f"The server presented a certificate for {names}, which doesn't cover {host}, so it can't prove it is {host}.",
                  "tls", "api_provider",
                  [f"Check you're using the API's official hostname ({EDIT} → Request).",
                   f"Otherwise ask the API provider to install a certificate that includes {host}."])
    if code == "tls_untrusted":
        c = cert or {}
        selfsigned = c.get("self_signed") or "self signed" in str((detail or {}).get("verify_message", "")).lower() \
            or "self-signed" in (message or "").lower() or "self signed" in (message or "").lower()
        head = "The security certificate isn't trusted: it's self-signed." if selfsigned else \
            "The security certificate isn't issued by a trusted authority."
        return _d(code, head,
                  f"{host} presented a certificate{_cert_who(c)} that isn't signed by a trusted certificate authority. "
                  "This happens with self-signed or internal certificates, or when the server leaves out an intermediate "
                  "certificate.", "tls", "api_provider",
                  ["Ask the API provider to use a certificate from a public authority (for example Let's Encrypt) and to "
                   "serve the full certificate chain."])
    if code == "tls_handshake":
        why = "it didn't finish in time" if (detail or {}).get("timed_out") else \
            ((detail or {}).get("ssl_error") or (message or "").replace("TLS handshake failed: ", "") or "the server ended it")
        return _d(code, f"The secure connection (TLS) to {host} failed.",
                  f"We connected to {host}{at} but the secure (HTTPS) handshake failed: {why[:160]}.", "tls", "api_provider",
                  ["Ask the API provider to check their HTTPS/TLS configuration (supported TLS versions and ciphers).",
                   "If the API is plain HTTP, change the URL to http:// in Edit checks → Request."])
    if code == "read_timeout":
        if (detail or {}).get("headers_received"):
            head = f"The API started answering but didn't finish within {t}."
        else:
            head = f"Connected, but the API didn't send a response within {t}."
        waited = f" We waited {fmt_duration(elapsed_ms)}." if elapsed_ms else ""
        return _d(code, head,
                  f"We connected to {host}{at} and sent {req}, but no complete response came back before the {t} timeout."
                  + waited, "response", "api_provider",
                  [f"The API may be overloaded or stuck on a slow operation; ask the provider to check {req}.",
                   f"If this endpoint is normally slow, raise the timeout ({EDIT} → Timeout, now {t})."])
    if code == "write_timeout":
        return _d(code, f"Couldn't finish sending the request to {host} within {t}.",
                  f"We connected to {host}{at}, but sending {req} stalled. The connection may be very slow or the server "
                  "stopped reading.", "request", "network",
                  ["Usually temporary; we keep checking.", f"If the request body is large, make it smaller ({EDIT} → Request)."])
    if code == "redirect_loop":
        loc = (redirects or [{}])[-1].get("location") if redirects else None
        return _d(code, "The API redirects in a loop, so the request never arrives.",
                  f"{req} redirected" + (f" to {loc}" if loc else "") + ", which leads back to an address already visited.",
                  "request", "api_provider",
                  ["Ask the API provider to fix their redirect rules.",
                   f"If you know the final address, use it directly ({EDIT} → Request)."])
    if code == "too_many_redirects":
        loc = (redirects or [{}])[-1].get("location") if redirects else None
        n = len(redirects or [])
        return _d(code, f"Stopped after {n or 'too many'} redirects.",
                  "The address keeps redirecting to new addresses" + (f"; the last one was {loc}." if loc else "."),
                  "request", "your_settings",
                  [f"Use the final address directly ({EDIT} → Request)" + (f": {loc}" if loc else "."),
                   ])
    if code == "blocked_destination":
        why = (message or "This destination is not allowed.").rstrip(".")
        return _d(code, f"This address can't be monitored: {why[0].lower() + why[1:]}.",
                  "For security, Pulseboard only checks public internet addresses; private, local and cloud-internal "
                  "addresses are blocked.", "request", "your_settings",
                  [f"Use the API's public address ({EDIT} → Request).",
                   "If the API is only reachable inside your network, it can't be monitored from outside."])
    if code == "response_too_large":
        return _d(code, "The response is too large to check.", "The response was cut off at the size limit, so it can't be checked.",
                  "response", "your_settings", [f"Monitor a smaller response, e.g. add a page-size or limit parameter ({EDIT} → Request)."])
    if (detail or {}).get("closed"):
        return _d("unknown", f"{host} closed the connection without sending a response.",
                  f"We connected to {host}{at} and sent {req}, but the server hung up before answering. The service may be "
                  "crashing or restarting.", "response", "api_provider",
                  ["Ask the API provider whether the service is crashing or restarting.",
                   "Usually temporary; we keep checking and will tell you when it recovers."])
    return _d("unknown", (message or "The request failed for an unknown reason.")[:120],
              "We couldn't pin down the exact reason; the details below are everything we saw.", "request", "unknown",
              ["Run the check again (Run now) to collect fresh details.", edit_url])


def _cert_who(c: dict) -> str:
    bits = []
    if c.get("subject"):
        bits.append(f" for {c['subject']}")
    if c.get("issuer"):
        bits.append(f" issued by {c['issuer']}")
    return "".join(bits) if bits else ""


def _d(code: str, headline: str, explanation: str, phase: str, who: str, suggestions: list[str]) -> dict[str, Any]:
    return {"code": code, "headline": headline, "explanation": explanation, "phase": phase, "who": who,
            "suggestions": suggestions}


# ================================================================== HTTP status
def _status(code: int, fail: dict, details: dict, host: str, method, path, auth_type, headers, body, outcome) -> dict:
    msg = details.get("api_error_message")
    said = f" The API said: {_quote(msg)}." if msg else ""
    said_full = f" The API said: “{msg}”." if msg else ""
    req = f"{method or 'GET'} {path or '/'}"
    st = details.get("status_text") or ""
    rid = _request_id(headers, body)
    rid_s = f" and the request ID {rid}" if rid else ""
    no_auth = (auth_type or "none") == "none"
    if code == 401:
        wa = details.get("www_authenticate")
        expl = ("This check doesn't send any credentials, but the endpoint requires them." if no_auth
                else "The API didn't accept the credentials this check sends (they may be wrong, expired or revoked).")
        if wa:
            expl += f" It expects: {wa}."
        return _d("http_auth", f"401: access refused.{said or ' The API did not accept the credentials.'}",
                  expl + said_full, "response", "your_settings",
                  [f"{'Add' if no_auth else 'Update'} the credentials in {EDIT} → Authentication.",
                   "If the key or token was rotated, copy the new one from the API provider's dashboard."])
    if code == 403:
        expl = ("The API refused this request. It may need credentials, or it blocks our location or IP." if no_auth
                else f"The credentials were accepted but don't have permission for {req}.")
        return _d("http_forbidden", f"403: access denied.{said or ' The request is not allowed.'}", expl + said_full,
                  "response", "your_settings",
                  ["Check the key or token has the right permissions / scopes for this endpoint.",
                   "If the API restricts access by IP address, ask the provider to allow Pulseboard's monitoring IPs.",
                   f"Update the credentials in {EDIT} → Authentication."])
    if code == 404:
        return _d("http_not_found", f"404: the API says {path or 'this address'} doesn't exist.",
                  f"{host} answered “Not Found” for {req}. The path may be wrong, or the endpoint was moved or removed."
                  + said_full, "response", "your_settings",
                  [f"Check the URL path in {EDIT} → Request.",
                   "If the endpoint moved or was removed, ask the API provider for the new address."])
    if code == 429:
        ra = _retry_after_text(details.get("retry_after"))
        head = f"429: too many requests. The API asked us to wait {ra}." if ra else "429: too many requests. The API is rate-limiting us."
        return _d("http_rate_limited", head,
                  "The API has a limit on how often it can be called with these credentials, and it's been reached." + said_full,
                  "response", "your_settings",
                  [f"Check less often ({EDIT} → Check interval) or use a key with a higher limit.",
                   "Check whether other apps share this API key and use up its quota."])
    if 500 <= code < 600:
        contact = f"Contact the API provider and share the time of the failure{rid_s}."
        if code == 502:
            return _d("http_bad_gateway", f"502: the API's gateway got a bad answer from the server behind it.{said}",
                      "A proxy or load balancer in front of the API couldn't get a valid answer from the API server; the "
                      "server is probably down or crashing." + said_full, "response", "api_provider",
                      [contact, "Nothing to change on your side; we keep checking and tell you when it recovers."])
        if code == 503:
            ra = _retry_after_text(details.get("retry_after"))
            return _d("http_unavailable", "503: the API is temporarily unavailable" + (f" (retry in {ra})." if ra else ".") + said,
                      "The API is overloaded or down for maintenance." + said_full, "response", "api_provider",
                      ["Check the API provider's status page for maintenance or an outage.", contact])
        if code == 504:
            return _d("http_gateway_timeout", "504: the API's gateway timed out waiting for the server behind it.",
                      "A proxy or load balancer in front of the API waited too long for the API server to answer." + said_full,
                      "response", "api_provider",
                      [contact, "Nothing to change on your side; we keep checking and tell you when it recovers."])
        head = f"{code}: the API failed with an internal error.{said}" if code == 500 else f"{code} {st}: the API failed.{said}"
        return _d("http_server_error", head,
                  f"The API received {req} but failed while handling it. The problem is on the API's side." + said_full,
                  "response", "api_provider",
                  [contact, "Nothing to change on your side; we keep checking and tell you when it recovers."])
    if 400 <= code < 500:
        tips = {
            400: "Check the request body, query parameters and headers",
            405: f"Check the method ({method}) is right for this endpoint",
            415: "Check the request's Content-Type header",
            422: "Check the request body: the API rejected some of its values",
        }
        tip = tips.get(code, "Check the request details")
        return _d("http_client_error", f"{code}{(' ' + st) if st else ''}: the API rejected the request.{said}",
                  f"The API refused {req} because of something in the request." + said_full, "response", "your_settings",
                  [f"{tip} ({EDIT} → Request).", "Compare with the API's documentation for this endpoint."])
    exp = fail.get("expected")
    exp_s = ", ".join(map(str, exp)) if isinstance(exp, list) else (exp or "2xx")
    if exp_s == "2xx":
        exp_s = "a success (2xx) answer"
    loc = headers.get("location")
    extra = f" It redirects to {safe_headers({'location': loc})['location']}." if loc and 300 <= code < 400 else ""
    return _d("unexpected_status", f"Expected {exp_s}, but the API answered {code}{(' ' + st) if st else ''}.",
              f"{req} answered {code}, which this check doesn't accept.{extra}", "response", "your_settings",
              [f"If {code} is a normal answer here, add it to Expected status ({EDIT} → Expected status).",
               "Otherwise ask the API provider why the answer changed."])


# ================================================================== response body
def _json(fail: dict, je: dict, body, content_type, truncated, max_bytes, status_code) -> dict:
    text = _decode(body).lstrip()
    if fail.get("truncated") or (truncated and "truncated" in (fail.get("message") or "")):
        lim = f" ({fmt_bytes(max_bytes)})" if max_bytes else ""
        return _d("response_too_large", f"The response is too large to check: it was cut off at the size limit{lim}.",
                  "The JSON couldn't be read because the response is bigger than the monitoring size limit.", "response",
                  "your_settings",
                  [f"Monitor a smaller response, e.g. add a page-size or limit parameter ({EDIT} → Request)."])
    if fail.get("empty") or not text:
        return _d("invalid_json", "The API sent an empty response, but JSON was expected.",
                  f"The answer (HTTP {status_code}) had no body, so the JSON checks couldn't run.", "validation", "api_provider",
                  ["Ask the API provider why the response is empty.",
                   f"If an empty answer is normal here, remove the JSON checks ({EDIT} → Checks)."])
    if text[:15].lower().startswith(("<!doctype", "<html")) or "html" in (content_type or "").lower():
        t = extract_api_message(body, "text/html")
        return _d("invalid_json", "The API sent an HTML page instead of JSON" + (f" ({_quote(t, 50)})." if t else "."),
                  "JSON was expected, but the answer is a web page. This is often an error, login or maintenance page from "
                  "a proxy in front of the API.", "validation", "api_provider",
                  ["Look at the exact response below to see which page was returned.",
                   f"Check the URL points at the API, not the website ({EDIT} → Request)."])
    where = f" at line {je['line']}, column {je['column']}" if je.get("line") else ""
    return _d("invalid_json", f"The API's response isn't valid JSON: {je.get('message', 'parse error')}{where}.",
              "The body couldn't be read as JSON, so the checks couldn't run." +
              (f" Near: {je['snippet']}" if je.get("snippet") else ""), "validation", "api_provider",
              ["Ask the API provider to fix the response format.",
               f"If this endpoint doesn't return JSON, remove the JSON checks ({EDIT} → Checks)."])


def fmt_bytes(n: int | None) -> str:
    if not n:
        return "?"
    if n >= 1024 * 1024:
        return f"{n / 1024 / 1024:.0f} MB"
    return f"{n / 1024:.0f} KB"


def _checks(items: list[dict]) -> dict:
    first = items[0]
    actual = f", but it's {first['actual']}" if first.get("actual") else ""
    if len(items) == 1:
        head = f"Check failed: {first['label']}{actual}."
    else:
        head = f"{len(items)} checks failed, e.g. {first['label']}{actual}."
    lines = [f"{i['label']}" + (f" (got {i['actual']})" if i.get("actual") else "") for i in items[:3]]
    return _d("assertion_failed", head, "The API answered, but the response didn't pass your checks: " + "; ".join(lines) + ".",
              "validation", "api_provider",
              ["If the API changed this on purpose, update the check (" + EDIT + " → Checks).",
               "Otherwise report it to the API provider with the exact response below."])


def _schema(items: list[dict]) -> dict:
    first = items[0]
    head = f"The response doesn't match the schema: {_field(first['path'])} {first['message']}."
    if len(items) > 1:
        head = f"The response doesn't match the schema ({len(items)} problems), e.g. {_field(first['path'])} {first['message']}."
    return _d("schema_failed", head,
              "The API answered, but the JSON doesn't follow the schema you set: "
              + "; ".join(f"{i['path']} {i['message']}" for i in items[:3]) + ".", "validation", "api_provider",
              ["Ask the API provider whether the response format changed.",
               f"If the new format is correct, update the JSON schema ({EDIT} → Checks)."])


def _changes(items: list[dict], severity: str | None) -> dict:
    breaking = [c for c in items if c["kind"] in ("removed", "type_changed")]
    first = (breaking or items)[0]
    more = f" (+{len(items) - 1} more)" if len(items) > 1 else ""
    return _d("breaking_change", f"The response format changed: {_change_sentence(first)}{more}.",
              "Compared with the approved baseline: " + "; ".join(_change_sentence(c) for c in items[:4]) + ". "
              "Apps that read these fields may break.", "validation", "api_provider",
              ["Ask the API provider whether this change is intentional (check their changelog).",
               "If it is, approve the new format as the baseline (Responses tab → Update baseline)."])


def _slow(latency: int | None, limit: int | None, timings: dict | None) -> dict:
    expl = f"The API answered correctly but took {fmt_duration(latency)}, over your {fmt_duration(limit)} limit."
    t = timings or {}
    parts = {"looking up the address": t.get("dns_ms"), "connecting": t.get("connect_ms"),
             "the secure handshake": t.get("tls_ms"), "waiting for the server": t.get("ttfb_ms")}
    parts = {k: v for k, v in parts.items() if v}
    if parts:
        k, v = max(parts.items(), key=lambda kv: kv[1])
        expl += f" Most of the time ({fmt_duration(v)}) was spent {k}."
    return _d("slow_response", f"The API is slow: it answered in {fmt_duration(latency)}; the limit is {fmt_duration(limit)}.",
              expl, "response", "api_provider",
              ["If this speed is normal for this endpoint, raise the limit (" + EDIT + " → Max response time).",
               "Otherwise share the timing with the API provider."])


def _setup(step: dict) -> dict:
    name = step.get("name") or "Sign in"
    sc = step.get("status_code")
    reason = step.get("reason")
    ecode = step.get("error_code")
    if sc and sc >= 500:
        who = "api_provider"
        head = f"The sign-in step “{name}” failed: the API answered {sc}."
    elif sc:
        who = "your_settings"
        head = f"The sign-in step “{name}” was refused ({sc})" + (f": {_quote(reason, 60)}." if reason else ".")
    elif ecode:
        who = "network" if ecode in ("dns_failure", "connect_timeout", "write_timeout") else "api_provider"
        head = f"The sign-in step “{name}” couldn't reach the API" + (f": {reason[:80]}" if reason else ".")
    else:
        who = "your_settings"
        head = f"The sign-in step “{name}” failed" + (f": {reason[:80]}." if reason else ".")
    expl = (f"Before each check we run “{name}” to get a fresh token. It failed, so the main request wasn't sent."
            + (f" Reason: {reason}." if reason else ""))
    sugg = ([f"Check the sign-in details (username, password, client ID/secret) in {EDIT} → Sign-in step."]
            if who == "your_settings" else ["Ask the API provider whether their sign-in service is working."])
    sugg.append("Run the check again (Run now) after fixing it.")
    return _d("setup_step_failed", head, expl, "setup", who, sugg)


# ================================================================== helpers for callers
def from_probe(res: Any, ev: Any, *, monitor: Any | None = None, setup_step: dict | None = None,
               include_body: bool = True, timeout_ms: int | None = None, max_response_ms: int | None = None,
               auth_type: str | None = None, url: str | None = None, method: str | None = None) -> dict[str, Any] | None:
    """Diagnosis for a fresh probe result + evaluation."""
    host = res.host
    url_path = res.url_path
    scheme = res.scheme
    if host is None and (url or monitor is not None):
        try:
            parts = urlsplit(url or monitor.url)
            host, url_path, scheme = parts.hostname, parts.path or "/", parts.scheme or None
        except ValueError:
            pass
    from app.core.config import get_settings

    return build(
        outcome=ev.outcome,
        error_code=None if setup_step else res.error_code,
        error_type=None if setup_step else res.error_type,
        error_message=res.error_message,
        error_detail=res.error_detail,
        status_code=res.status_code,
        reason_phrase=res.reason,
        headers=res.headers,
        body=res.body,
        content_type=res.content_type,
        truncated=res.truncated,
        failures=[] if setup_step else ev.failures,
        changes=ev.changes,
        change_severity=ev.change_severity,
        latency_ms=res.latency_ms,
        latency_limit_ms=max_response_ms if max_response_ms is not None else getattr(monitor, "max_response_ms", None),
        timeout_ms=res.timeout_ms or timeout_ms or getattr(monitor, "timeout_ms", None),
        elapsed_ms=res.elapsed_ms,
        timings={"dns_ms": res.dns_ms, "connect_ms": res.connect_ms, "tls_ms": res.tls_ms, "ttfb_ms": res.ttfb_ms},
        method=res.method or method or getattr(monitor, "method", None),
        host=host,
        ip=res.ip,
        port=res.port,
        url_path=url_path,
        scheme=scheme,
        redirects=res.redirect_hops,
        cert=res.cert,
        setup_step=setup_step,
        auth_type=auth_type or getattr(monitor, "auth_type", None),
        include_body=include_body,
        max_bytes=get_settings().probe_max_response_bytes,
    )


def from_stored(r: Any, monitor: Any | None = None, sample: Any | None = None) -> dict[str, Any] | None:
    """Best-effort diagnosis for an older result row that has no stored diagnosis."""
    if r.outcome == "up":
        return None
    host = path = scheme = None
    port = None
    if monitor is not None:
        try:
            parts = urlsplit(monitor.url)
            host, path, scheme = parts.hostname, parts.path or "/", parts.scheme or None
            port = parts.port or (443 if parts.scheme == "https" else 80)
        except ValueError:
            pass
    setup = None
    if r.error_type == "setup_failed":
        m = re.search(r"“([^”]+)”", r.error_message or "")
        sc = re.search(r"HTTP (\d{3})", r.error_message or "")
        setup = {"name": m.group(1) if m else "Sign in", "status_code": int(sc.group(1)) if sc else None,
                 "reason": None if sc else (r.error_message or "").split(": ", 1)[-1][:200] or None}
    failures = r.failures or []
    if r.error_type and failures and failures[0].get("rule") == "request":
        failures = []
    headers = dict(sample.headers or {}) if sample is not None else {}
    body = sample.body_excerpt if sample is not None else None
    return build(
        outcome=r.outcome,
        error_type=None if setup else r.error_type,
        error_message=r.error_message,
        status_code=r.status_code,
        headers=headers,
        body=body,
        content_type=getattr(sample, "content_type", None),
        truncated=bool(getattr(sample, "truncated", False)),
        failures=failures,
        changes=r.changes or [],
        change_severity=r.change_severity,
        latency_ms=r.latency_ms,
        latency_limit_ms=getattr(monitor, "max_response_ms", None),
        timeout_ms=getattr(monitor, "timeout_ms", None),
        timings={"dns_ms": r.dns_ms, "connect_ms": r.connect_ms, "tls_ms": r.tls_ms, "ttfb_ms": r.ttfb_ms},
        method=getattr(monitor, "method", None),
        host=host,
        port=port if r.error_type in ("connection_error", "connect_timeout") else None,
        url_path=path,
        scheme=scheme,
        setup_step=setup,
        auth_type=getattr(monitor, "auth_type", None),
    )


def summary(d: dict[str, Any] | None) -> dict[str, Any] | None:
    """Compact form for incident events."""
    if not d:
        return None
    out = {k: d.get(k) for k in ("code", "headline", "phase", "who")}
    sc = (d.get("details") or {}).get("status_code")
    if sc:
        out["status_code"] = sc
    return out


def without_evidence(d: dict[str, Any] | None) -> dict[str, Any] | None:
    """Diagnosis for webhooks / emails: everything but the response evidence."""
    if not d:
        return None
    return {k: v for k, v in d.items() if k != "evidence"}


def client_headline(h: str | None) -> str | None:
    """Headline for client-facing reports: drop quoted API messages (they may carry internal details)."""
    if not h:
        return h
    h = re.sub(r"\s*The API said: '.*?'\.?$", "", h)
    h = re.sub(r"\s*\('[^']*'\)\.$", ".", h)
    h = re.sub(r":\s*'[^']*'\.?$", ".", h)
    return h.strip()


def client_safe(d: dict[str, Any] | None) -> dict[str, Any] | None:
    if not d:
        return None
    return {"code": d.get("code"), "headline": client_headline(d.get("headline"))}


def same_cause(a: dict[str, Any] | None, b: dict[str, Any] | None) -> bool:
    if not a or not b:
        return a == b
    return a.get("code") == b.get("code") and (a.get("details") or {}).get("status_code") == (b.get("details") or {}).get("status_code")
