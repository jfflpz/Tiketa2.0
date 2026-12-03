from datetime import datetime

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import TaskCategory, TaskCategoryEvent, User
from app.services.tickets import now


def resolve_category_risk(
    cat: TaskCategory, parent: TaskCategory | None
) -> tuple[str | None, str]:
    """Resolve effective risk: explicit -> inherited from parent -> missing."""
    if cat.default_risk:
        return cat.default_risk, "explicit"
    if cat.parent_code and parent and parent.default_risk:
        return parent.default_risk, "inherited"
    return None, "missing"


def build_category_view(cat: TaskCategory, parent: TaskCategory | None) -> dict:
    effective_risk, risk_source = resolve_category_risk(cat, parent)
    return {
        "code": cat.code,
        "name": cat.name,
        "parent_code": cat.parent_code,
        "default_risk": cat.default_risk,
        "effective_risk": effective_risk,
        "risk_source": risk_source,
        "is_active": cat.is_active,
        "created_at": cat.created_at,
        "updated_at": cat.updated_at,
    }


async def build_category_views(
    db: AsyncSession, cats: list[TaskCategory]
) -> list[dict]:
    if not cats:
        return []
    parent_codes = {c.parent_code for c in cats if c.parent_code}
    parent_map: dict[str, TaskCategory] = {}
    if parent_codes:
        parents = (
            await db.scalars(
                select(TaskCategory).where(TaskCategory.code.in_(parent_codes))
            )
        ).all()
        parent_map = {p.code: p for p in parents}
    return [
        build_category_view(c, parent_map.get(c.parent_code) if c.parent_code else None)
        for c in cats
    ]


async def validate_category_parent(
    db: AsyncSession,
    *,
    code: str,
    parent_code: str | None,
    existing: TaskCategory | None = None,
) -> TaskCategory | None:
    if parent_code is None:
        return None
    if parent_code == code:
        raise HTTPException(422, "Category cannot be its own parent")

    parent = await db.get(TaskCategory, parent_code)
    if not parent or not parent.is_active:
        raise HTTPException(422, "Parent category not found or inactive")
    if parent.parent_code is not None:
        raise HTTPException(
            422,
            "Only one subcategory level is supported; parent_code must be a top-level category",
        )
    if existing is not None:
        has_children = await db.scalar(
            select(TaskCategory.code)
            .where(TaskCategory.parent_code == existing.code)
            .limit(1)
        )
        if has_children:
            raise HTTPException(
                422, "Category with existing subcategories cannot become a subcategory"
            )
    return parent


def record_category_event(
    db: AsyncSession,
    *,
    category_code: str,
    actor: User,
    event_type: str,
    changes: dict,
    at: datetime | None = None,
) -> None:
    db.add(
        TaskCategoryEvent(
            category_code=category_code,
            actor_id=actor.id,
            actor_name=actor.full_name,
            actor_role=actor.role,
            event_type=event_type,
            changes=changes,
            created_at=at or now(),
        )
    )
