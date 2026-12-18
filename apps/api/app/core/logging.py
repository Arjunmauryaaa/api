"""Structured-ish logging setup with secret redaction."""
from __future__ import annotations

import logging
import re

_REDACT = re.compile(r"(?i)(authorization|bearer|api[-_]?key|password|token|secret)([\"'=:\s]+)([^\s\"',;]+)")


class RedactingFilter(logging.Filter):
    def filter(self, record: logging.LogRecord) -> bool:
        try:
            msg = record.getMessage()
        except Exception:  # noqa: BLE001
            return True
        red = _REDACT.sub(lambda m: f"{m.group(1)}{m.group(2)}[REDACTED]", msg)
        if red != msg:
            record.msg, record.args = red, None
        return True


def setup_logging(level: int | None = None) -> None:
    from app.core.config import get_settings
    from app.core.observability import JsonFormatter, RequestIdFilter

    s = get_settings()
    if level is None:
        resolved = logging.getLevelName(s.log_level.upper())
        level = resolved if isinstance(resolved, int) else logging.INFO
    handler = logging.StreamHandler()
    if s.json_logs:
        handler.setFormatter(JsonFormatter())
    else:
        handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(name)s: %(message)s"))
    handler.addFilter(RedactingFilter())
    handler.addFilter(RequestIdFilter())
    root = logging.getLogger()
    root.handlers[:] = [handler]
    root.setLevel(level)
    logging.getLogger("httpx").setLevel(logging.WARNING)
    logging.getLogger("httpcore").setLevel(logging.WARNING)
