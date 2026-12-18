"""Write requests (POST/PUT/PATCH/DELETE) change data in the monitored API.

They never run on a schedule without an explicit confirmation (`Monitor.allow_writes`), and a DELETE
needs a second, separate confirmation before that flag can be set. The check runner and the
scheduler both refuse unconfirmed write monitors, so this holds even if a UI forgets to ask.
"""
from __future__ import annotations

from typing import Any

WRITE_METHODS = frozenset({"POST", "PUT", "PATCH", "DELETE"})

WRITE_NOTE = "This request changes data (creates/updates/deletes). We won't run it automatically unless you turn it on."
DELETE_CONFIRM_MSG = (
    "This request deletes data. Confirm the delete separately (confirm_delete) to run it on a schedule: "
    "each check deletes the record again."
)


def is_write(method: str | None) -> bool:
    return (method or "GET").upper() in WRITE_METHODS


def writes_allowed(monitor: Any) -> bool:
    """True when the monitor may send its request: a safe method, or a confirmed write."""
    return not is_write(getattr(monitor, "method", None)) or bool(getattr(monitor, "allow_writes", False))


def confirmed(method: str | None, allow_writes: bool | None, confirm_delete: bool | None) -> bool:
    """Whether a create/update request carries a valid confirmation for this method."""
    if not is_write(method):
        return False
    if not allow_writes:
        return False
    return (method or "").upper() != "DELETE" or bool(confirm_delete)
