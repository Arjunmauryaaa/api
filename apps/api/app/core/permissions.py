"""Role-based permissions. Centralised so every route uses the same matrix."""
from __future__ import annotations

ROLE_RANK = {"viewer": 0, "member": 1, "admin": 2, "owner": 3}
ROLES = tuple(ROLE_RANK)

# permission -> minimum role
PERMISSIONS: dict[str, str] = {
    "read": "viewer",
    "monitor.run": "member",
    "incident.update": "member",
    "manage": "admin",  # clients, projects, monitors, notification channels, reports
    "baseline.update": "admin",
    "members.manage": "admin",
    "workspace.settings": "admin",
    "billing": "owner",
    "audit.read": "admin",
}


def role_allows(role: str, permission: str) -> bool:
    need = PERMISSIONS[permission]
    return ROLE_RANK.get(role, -1) >= ROLE_RANK[need]


def can_assign_role(actor_role: str, target_role: str) -> bool:
    """Nobody can grant a role above their own; only owners can grant owner/admin."""
    if actor_role == "owner":
        return target_role in ROLE_RANK
    if actor_role == "admin":
        return target_role in ("member", "viewer")
    return False
