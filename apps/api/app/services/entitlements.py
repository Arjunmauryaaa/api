"""Entitlement service: the single backend gate for plan limits and paid features."""
from __future__ import annotations

import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.exceptions import AppError
from app.core.plans import PLANS, plan_or_free
from app.models import (
    Client,
    Monitor,
    NotificationChannel,
    Project,
    Subscription,
    WorkspaceInvitation,
    WorkspaceMember,
)


def effective_plan_code(db: Session, ws_id: uuid.UUID) -> str:
    sub = db.execute(select(Subscription).where(Subscription.workspace_id == ws_id)).scalar_one_or_none()
    if sub is None:
        return "free"
    now = datetime.now(timezone.utc)
    if sub.status == "canceled":
        return "free"
    if sub.status == "past_due" and (sub.grace_until is None or sub.grace_until < now):
        return "free"
    if sub.current_period_end and sub.current_period_end < now and sub.plan_code != "free":
        # Period ended without a renewal webhook: fall back to free after the grace window.
        if sub.grace_until is None or sub.grace_until < now:
            return "free"
    return sub.plan_code if sub.plan_code in PLANS else "free"


def entitlements(db: Session, ws_id: uuid.UUID) -> dict[str, Any]:
    code = effective_plan_code(db, ws_id)
    plan = plan_or_free(code)
    return {"plan": code, "name": plan["name"], "limits": plan["limits"], "features": plan["features"]}


def usage(db: Session, ws_id: uuid.UUID) -> dict[str, int]:
    def count(stmt) -> int:
        return int(db.execute(stmt).scalar_one())

    return {
        "clients": count(select(func.count()).select_from(Client).where(Client.workspace_id == ws_id, Client.deleted_at.is_(None))),
        "projects": count(
            select(func.count()).select_from(Project).where(Project.workspace_id == ws_id, Project.deleted_at.is_(None))
        ),
        "monitors": count(
            select(func.count()).select_from(Monitor).where(Monitor.workspace_id == ws_id, Monitor.archived_at.is_(None))
        ),
        "team_members": count(select(func.count()).select_from(WorkspaceMember).where(WorkspaceMember.workspace_id == ws_id))
        + count(
            select(func.count())
            .select_from(WorkspaceInvitation)
            .where(
                WorkspaceInvitation.workspace_id == ws_id,
                WorkspaceInvitation.accepted_at.is_(None),
                WorkspaceInvitation.revoked_at.is_(None),
                WorkspaceInvitation.expires_at > datetime.now(timezone.utc),
            )
        ),
        "notification_channels": count(
            select(func.count()).select_from(NotificationChannel).where(NotificationChannel.workspace_id == ws_id)
        ),
    }


_LABEL = {
    "clients": "clients",
    "projects": "projects",
    "monitors": "monitors",
    "team_members": "team members",
    "notification_channels": "notification channels",
}


def require_capacity(db: Session, ws_id: uuid.UUID, resource: str, adding: int = 1) -> None:
    ent = entitlements(db, ws_id)
    limit = ent["limits"][resource]
    current = usage(db, ws_id)[resource]
    if current + adding > limit:
        raise AppError(
            402,
            f"{resource.upper()}_LIMIT_REACHED",
            f"Your {ent['name']} plan allows {limit} {_LABEL[resource]}. Upgrade to add more.",
            {"limit": limit, "current": current, "plan": ent["plan"]},
        )


def require_feature(db: Session, ws_id: uuid.UUID, feature: str, label: str) -> None:
    ent = entitlements(db, ws_id)
    if not ent["features"].get(feature):
        raise AppError(
            402,
            "FEATURE_NOT_IN_PLAN",
            f"{label} is not included in your {ent['name']} plan.",
            {"feature": feature, "plan": ent["plan"]},
        )


def has_feature(db: Session, ws_id: uuid.UUID, feature: str) -> bool:
    return bool(entitlements(db, ws_id)["features"].get(feature))


def require_interval(db: Session, ws_id: uuid.UUID, interval_seconds: int) -> None:
    ent = entitlements(db, ws_id)
    minimum = ent["limits"]["min_interval_seconds"]
    if interval_seconds < minimum:
        raise AppError(
            402,
            "INTERVAL_NOT_IN_PLAN",
            f"Your {ent['name']} plan supports checks every {minimum // 60} minute(s) or slower.",
            {"min_interval_seconds": minimum, "plan": ent["plan"]},
        )


def overages_for(db: Session, ws_id: uuid.UUID, plan_code: str) -> list[dict[str, Any]]:
    limits = PLANS[plan_code]["limits"]
    current = usage(db, ws_id)
    out = []
    for key in ("clients", "projects", "monitors", "team_members", "notification_channels"):
        if current[key] > limits[key]:
            out.append({"resource": key, "current": current[key], "limit": limits[key]})
    return out
