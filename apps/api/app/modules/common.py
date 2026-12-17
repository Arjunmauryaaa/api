"""Shared helpers for routers: serialisation, pagination, audit logging, time ranges."""
from __future__ import annotations

import uuid
from datetime import datetime, timedelta, timezone
from typing import Any

from pydantic import BaseModel, ConfigDict
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.exceptions import bad_request
from app.models import AuditLog


class Schema(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


def iso(dt: datetime | None) -> str | None:
    return dt.isoformat() if dt else None


def sid(v: uuid.UUID | None) -> str | None:
    return str(v) if v else None


def audit(
    db: Session,
    ws_id: uuid.UUID | None,
    user_id: uuid.UUID | None,
    action: str,
    target_type: str | None = None,
    target_id: Any = None,
    summary: str = "",
    meta: dict | None = None,
) -> None:
    db.add(
        AuditLog(
            workspace_id=ws_id,
            user_id=user_id,
            action=action,
            target_type=target_type,
            target_id=str(target_id) if target_id else None,
            summary=summary[:300],
            meta=meta or {},
        )
    )


def paginate(db: Session, stmt, page: int, page_size: int) -> tuple[list[Any], dict[str, int]]:
    page = max(1, page)
    page_size = max(1, min(page_size, 200))
    total = db.execute(select(func.count()).select_from(stmt.order_by(None).subquery())).scalar_one()
    rows = list(db.execute(stmt.limit(page_size).offset((page - 1) * page_size)).scalars())
    return rows, {"page": page, "page_size": page_size, "total": int(total), "pages": max(1, -(-int(total) // page_size))}


RANGES = {"24h": timedelta(hours=24), "7d": timedelta(days=7), "30d": timedelta(days=30), "90d": timedelta(days=90)}


def resolve_range(range_: str | None, start: str | None, end: str | None, max_days: int | None = None) -> tuple[datetime, datetime]:
    now = datetime.now(timezone.utc)
    if start or end:
        try:
            s = datetime.fromisoformat(start.replace("Z", "+00:00")) if start else now - timedelta(days=7)
            e = datetime.fromisoformat(end.replace("Z", "+00:00")) if end else now
        except ValueError:
            raise bad_request("INVALID_RANGE", "Dates must be ISO-8601.")
        if s.tzinfo is None:
            s = s.replace(tzinfo=timezone.utc)
        if e.tzinfo is None:
            e = e.replace(tzinfo=timezone.utc)
        if e <= s:
            raise bad_request("INVALID_RANGE", "End must be after start.")
    else:
        delta = RANGES.get(range_ or "24h")
        if delta is None:
            raise bad_request("INVALID_RANGE", "Range must be one of 24h, 7d, 30d, 90d.")
        s, e = now - delta, now
    if max_days is not None and s < now - timedelta(days=max_days):
        s = now - timedelta(days=max_days)
    return s, e


def bucket_for(start: datetime, end: datetime) -> str:
    span = end - start
    if span <= timedelta(hours=36):
        return "hour"
    return "day"
