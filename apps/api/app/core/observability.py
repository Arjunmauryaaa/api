"""Request ids, JSON log formatting and optional Sentry error reporting (API + worker).

Sentry is enabled only when SENTRY_DSN is set and the `sentry-sdk` package is installed.
Events are scrubbed: no request bodies, cookies, auth headers, query strings or local variables.
"""
from __future__ import annotations

import contextvars
import json
import logging
import re
import uuid
from datetime import datetime, timezone
from typing import Any

request_id_var: contextvars.ContextVar[str | None] = contextvars.ContextVar("request_id", default=None)
REQUEST_ID_HEADER = "X-Request-ID"
_VALID_INCOMING_ID = re.compile(r"^[A-Za-z0-9._\-]{8,128}$")

log = logging.getLogger("app.observability")


def new_request_id(incoming: str | None) -> str:
    """Reuse a well-formed id from the proxy (Caddy/Next) so logs correlate; otherwise mint one."""
    if incoming and _VALID_INCOMING_ID.match(incoming):
        return incoming
    return uuid.uuid4().hex


class RequestIdFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        if getattr(record, "request_id", None) is None:
            record.request_id = request_id_var.get()
        return True


class JsonFormatter(logging.Formatter):
    """One JSON object per line: easy to ship to Loki, Datadog, CloudWatch, Better Stack, ..."""

    def format(self, record: logging.LogRecord) -> str:
        data: dict[str, Any] = {
            "ts": datetime.fromtimestamp(record.created, timezone.utc).isoformat(timespec="milliseconds"),
            "level": record.levelname,
            "logger": record.name,
            "msg": record.getMessage(),
        }
        rid = getattr(record, "request_id", None)
        if rid:
            data["request_id"] = rid
        for key in ("method", "path", "status", "duration_ms", "worker_id", "role"):
            val = getattr(record, key, None)
            if val is not None:
                data[key] = val
        if record.exc_info:
            data["exc"] = self.formatException(record.exc_info)
        return json.dumps(data, default=str, ensure_ascii=False)


# ---------------------------------------------------------------- Sentry
_SENSITIVE_HEADERS = {"authorization", "cookie", "set-cookie", "x-api-key", "proxy-authorization", "x-provider-signature"}


def scrub_event(event: dict[str, Any], hint: Any = None) -> dict[str, Any]:  # noqa: ARG001
    """before_send hook: strip anything that could contain credentials or client data."""
    req = event.get("request")
    if isinstance(req, dict):
        req.pop("data", None)
        req.pop("cookies", None)
        req.pop("query_string", None)
        headers = req.get("headers")
        if isinstance(headers, dict):
            req["headers"] = {k: ("[Filtered]" if k.lower() in _SENSITIVE_HEADERS else v) for k, v in headers.items()}
        url = req.get("url")
        if isinstance(url, str):
            req["url"] = re.sub(r"/(r|public/reports)/[^/?#]+", r"/\1/[token]", url.split("?", 1)[0])
    for exc in (event.get("exception") or {}).get("values", []) or []:
        for frame in ((exc.get("stacktrace") or {}).get("frames") or []):
            frame.pop("vars", None)
    event.pop("user", None)
    return event


def init_sentry(component: str) -> bool:
    from app.core.config import get_settings

    s = get_settings()
    if not s.sentry_dsn:
        return False
    try:
        import sentry_sdk
    except ImportError:
        log.warning("SENTRY_DSN is set but sentry-sdk is not installed; error reporting disabled")
        return False
    sentry_sdk.init(
        dsn=s.sentry_dsn,
        environment=s.sentry_environment or s.app_env,
        traces_sample_rate=s.sentry_traces_sample_rate,
        send_default_pii=False,
        include_local_variables=False,
        max_request_body_size="never",
        before_send=scrub_event,
        server_name=component,
    )
    sentry_sdk.set_tag("component", component)
    return True
