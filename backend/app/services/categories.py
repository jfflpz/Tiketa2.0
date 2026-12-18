from datetime import UTC, datetime

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    TaskCategory,
    TaskCategoryEvent,
    TicketTechnician,
    TicketWorkInterval,
    User,
)


def _utc_now() -> datetime:
    return datetime.now(UTC)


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
            created_at=at or _utc_now(),
        )
    )


async def validate_ticket_classification(
    db: AsyncSession,
    *,
    task_code: str,
    subcategory_code: str | None = None,
    is_public: bool = False,
    allowed_public_codes: set[str] | None = None,
) -> tuple[TaskCategory, TaskCategory | None]:
    """Validate parent/child category hierarchy and return (selected_category, parent)."""
    clean_task = task_code.strip().upper()
    primary = await db.get(TaskCategory, clean_task)
    if not primary:
        raise HTTPException(422, "Unknown task code")
    if not primary.is_active:
        raise HTTPException(422, f"Category {clean_task} is inactive")

    selected: TaskCategory
    parent: TaskCategory | None = None
    if subcategory_code is not None and subcategory_code.strip():
        clean_sub = subcategory_code.strip().upper()
        if primary.parent_code is not None:
            raise HTTPException(
                422,
                f"{clean_task} is a subcategory and cannot contain another subcategory",
            )
        child = await db.get(TaskCategory, clean_sub)
        if not child:
            raise HTTPException(422, f"Unknown subcategory code: {clean_sub}")
        if not child.is_active:
            raise HTTPException(422, f"Subcategory {clean_sub} is inactive")
        if child.parent_code != primary.code:
            raise HTTPException(
                422,
                f"Subcategory {clean_sub} does not belong to category {primary.code}",
            )
        selected, parent = child, primary
    elif primary.parent_code:
        parent = await db.get(TaskCategory, primary.parent_code)
        if not parent or not parent.is_active:
            raise HTTPException(
                422, f"Parent category {primary.parent_code} is inactive"
            )
        selected = primary
    else:
        selected, parent = primary, None

    if is_public and allowed_public_codes is not None:
        root_code = parent.code if parent else selected.code
        if root_code not in allowed_public_codes:
            raise HTTPException(
                422, f"Invalid public reported issue code: {selected.code}"
            )

    return selected, parent


async def expand_category_filter_codes(
    db: AsyncSession, category_code: str
) -> list[str]:
    clean = category_code.strip().upper()
    child_codes = (
        await db.scalars(
            select(TaskCategory.code).where(TaskCategory.parent_code == clean)
        )
    ).all()
    return [clean, *child_codes]


async def enrich_ticket_views(db: AsyncSession, views: list[dict]) -> list[dict]:
    if not views:
        return views

    codes = {v.get("task_code") for v in views if v.get("task_code")}
    if codes:
        cats = (
            await db.execute(
                select(TaskCategory.code, TaskCategory.parent_code).where(
                    TaskCategory.code.in_(codes)
                )
            )
        ).all()
        parent_map = {code: parent_code for code, parent_code in cats}
        for v in views:
            v["parent_category_code"] = parent_map.get(v.get("task_code"))

    ticket_ids = [v["id"] for v in views if v.get("id")]
    if ticket_ids:
        open_intervals = (
            await db.execute(
                select(
                    TicketWorkInterval.ticket_id, TicketWorkInterval.started_at
                ).where(
                    TicketWorkInterval.ticket_id.in_(ticket_ids),
                    TicketWorkInterval.ended_at.is_(None),
                )
            )
        ).all()
        interval_map = {tid: started for tid, started in open_intervals}

        collab_map: dict = {}
        claim_map: dict = {}
        tech_rows = (
            await db.execute(
                select(
                    TicketTechnician.ticket_id,
                    TicketTechnician.technician_id,
                    TicketTechnician.assigned_at,
                )
                .where(TicketTechnician.ticket_id.in_(ticket_ids))
                .order_by(
                    TicketTechnician.ticket_id,
                    TicketTechnician.is_primary.desc(),
                    TicketTechnician.assigned_at.asc(),
                )
            )
        ).all()
        for tid, tech_id, assigned_at in tech_rows:
            collab_map.setdefault(tid, []).append(tech_id)
            if tid not in claim_map:
                claim_map[tid] = assigned_at

        for v in views:
            tid = v.get("id")
            v["collaborator_ids"] = collab_map.get(tid, [])
            if tid in interval_map and not v.get("is_paused"):
                v["current_interval_started_at"] = interval_map[tid]
            elif "current_interval_started_at" not in v:
                v["current_interval_started_at"] = None

            if v.get("claimed_at") is None:
                v["claimed_at"] = claim_map.get(tid) or (
                    v.get("started_at") if v.get("assigned_tech_id") else None
                )
    return views
