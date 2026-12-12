from __future__ import annotations

from typing import TYPE_CHECKING

if TYPE_CHECKING:
    from app.models.user import User

ALL_PERMISSIONS: tuple[str, ...] = (
    "workbench:access",
    "notes:view",
    "notes:edit",
    "tickets:view",
    "tickets:claim",
    "terminals:view",
    "analytics:view",
    "reports:export",
    "team:manage",
)

DEFAULT_ROLE_PERMISSIONS: dict[str, set[str]] = {
    "intern": {"workbench:access", "notes:view"},
    "it": {
        "workbench:access",
        "notes:view",
        "notes:edit",
        "tickets:view",
        "tickets:claim",
        "terminals:view",
    },
    "supervisor": {
        "notes:view",
        "tickets:view",
        "terminals:view",
        "analytics:view",
        "reports:export",
        "team:manage",
    },
    "admin": set(ALL_PERMISSIONS),
}

DEFAULT_STAFF_TITLES: dict[str, str] = {
    "intern": "Intern",
    "it": "Junior IT Analyst",
    "supervisor": "Supervisor",
    "admin": "Admin",
}


def get_effective_permissions(user: User) -> list[str]:
    base = DEFAULT_ROLE_PERMISSIONS.get(user.role, set())
    custom = set(user.custom_permissions or [])
    return sorted(base | custom)


def get_staff_title(user: User) -> str:
    return user.staff_title or DEFAULT_STAFF_TITLES.get(user.role, "IT Staff")


def user_has_permission(user: User, perm: str) -> bool:
    return perm in DEFAULT_ROLE_PERMISSIONS.get(user.role, set()) or perm in (
        user.custom_permissions or []
    )
