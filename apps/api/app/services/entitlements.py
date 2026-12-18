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
        # the "Owner email" channel created with the workspace is free: it doesn't use a channel slot
        "notification_channels": max(
            0,
            count(select(func.count()).select_from(NotificationChannel).where(NotificationChannel.workspace_id == ws_id))
            - min(1, count(_owner_channel_stmt(ws_id))),
        ),
    }


def _owner_channel_stmt(ws_id: uuid.UUID):
    """The email channel created together with the workspace (same transaction, so same moment)."""
    from datetime import timedelta

    from app.models import Workspace

    created = select(Workspace.created_at).where(Workspace.id == ws_id).scalar_subquery()
    return (
        select(func.count())
        .select_from(NotificationChannel)
        .where(
            NotificationChannel.workspace_id == ws_id,
            NotificationChannel.kind == "email",
            NotificationChannel.created_at <= created + timedelta(seconds=5),
        )
    )


_LABEL = {
    "clients": ("client", "clients"),
    "projects": ("project", "projects"),
    "monitors": ("monitor", "monitors"),
    "team_members": ("team member", "team members"),
    "notification_channels": ("notification channel", "notification channels"),
}


def plural(n: int, one: str, many: str | None = None) -> str:
    """'1 team member', '3 team members'."""
    return f"{n} {one if n == 1 else (many or one + 's')}"


def every(seconds: int) -> str:
    """'every minute', 'every 5 minutes', 'every hour'."""
    if seconds % 3600 == 0:
        h = seconds // 3600
        return "every hour" if h == 1 else f"every {h} hours"
    m = max(1, seconds // 60)
    return "every minute" if m == 1 else f"every {m} minutes"


def require_capacity(db: Session, ws_id: uuid.UUID, resource: str, adding: int = 1) -> None:
    ent = entitlements(db, ws_id)
    limit = ent["limits"][resource]
    current = usage(db, ws_id)[resource]
    if current + adding > limit:
        raise AppError(
            402,
            f"{resource.upper()}_LIMIT_REACHED",
            f"Your {ent['name']} plan allows {plural(limit, *_LABEL[resource])}. Upgrade to add more.",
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
            f"Your {ent['name']} plan supports checks {every(minimum)} or slower.",
            {"min_interval_seconds": minimum, "plan": ent["plan"]},
        )


def overages_for(db: Session, ws_id: uuid.UUID, plan_code: str) -> list[dict[str, Any]]:
    limits = PLANS[plan_code]["limits"]
    current = usage(db, ws_id)
    out = []
    for key in ("clients", "projects", "monitors", "team_members", "notification_channels"):
        if current[key] > limits[key]:
            out.append({"resource": key, "current": current[key], "limit": limits[key]})
    # Workspaces: the plan's workspace allowance applies to everything the owner(s) of this workspace own.
    from app.models import Workspace

    # An owner may own as many workspaces as their best plan allows (see create_workspace), so the
    # allowance after the change is the max of the target plan and the owner's other workspaces.
    owners = list(db.execute(
        select(WorkspaceMember.user_id).where(WorkspaceMember.workspace_id == ws_id, WorkspaceMember.role == "owner")
    ).scalars())
    for uid in owners:
        owned = list(db.execute(
            select(WorkspaceMember.workspace_id)
            .join(Workspace, Workspace.id == WorkspaceMember.workspace_id)
            .where(WorkspaceMember.user_id == uid, WorkspaceMember.role == "owner", Workspace.deleted_at.is_(None))
        ).scalars())
        allowed = max([limits["workspaces"]] + [entitlements(db, w)["limits"]["workspaces"] for w in owned if w != ws_id])
        if len(owned) > allowed:
            out.append({"resource": "workspaces", "current": len(owned), "limit": allowed})
            break
    # Check frequency: monitors scheduled faster than the plan allows.
    fast = int(
        db.execute(
            select(func.count()).select_from(Monitor).where(
                Monitor.workspace_id == ws_id,
                Monitor.archived_at.is_(None),
                Monitor.interval_seconds < limits["min_interval_seconds"],
            )
        ).scalar_one()
    )
    if fast:
        out.append({"resource": "fast_monitors", "current": fast, "limit": 0,
                    "message": f"{fast} monitor(s) check more often than every {limits['min_interval_seconds'] // 60} min"})
    return out
