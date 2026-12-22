from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import func, select

from app.api.deps import DB, CurrentUser, SupervisorOrAdmin
from app.core.cache import invalidate_dictionaries_version, invalidate_queue_version
from app.models import TaskCategory, TaskCategoryEvent
from app.schemas import (
    CategoryCreate,
    CategoryEventOut,
    CategoryOut,
    CategoryTreeNodeOut,
    CategoryUpdate,
)
from app.services.categories import (
    build_category_views,
    record_category_event,
    validate_category_parent,
)
from app.services.tickets import PUBLIC_KIOSK_ISSUES, now

router = APIRouter(prefix="/categories", tags=["Categories"])


@router.get("/public", response_model=list[CategoryTreeNodeOut])
async def list_public_categories(db: DB):
    """Return active public intake categories and optional 1-level subcategories."""
    parents = (
        await db.scalars(
            select(TaskCategory)
            .where(
                TaskCategory.code.in_(PUBLIC_KIOSK_ISSUES),
                TaskCategory.parent_code.is_(None),
                TaskCategory.is_active.is_(True),
            )
            .order_by(TaskCategory.code)
        )
    ).all()
    parent_codes = [p.code for p in parents]
    children = (
        (
            await db.scalars(
                select(TaskCategory)
                .where(
                    TaskCategory.parent_code.in_(parent_codes),
                    TaskCategory.is_active.is_(True),
                )
                .order_by(TaskCategory.code)
            )
        ).all()
        if parent_codes
        else []
    )
    parent_views = await build_category_views(db, list(parents))
    child_views = await build_category_views(db, list(children))
    by_parent: dict[str, list[dict]] = {}
    for cv in child_views:
        if cv["parent_code"]:
            by_parent.setdefault(cv["parent_code"], []).append(cv)
    return [{**pv, "children": by_parent.get(pv["code"], [])} for pv in parent_views]


@router.get("/tree", response_model=list[CategoryTreeNodeOut])
async def category_tree(
    db: DB,
    user: CurrentUser,
    include_inactive: bool = Query(False),
):
    if include_inactive and user.role not in ("admin", "supervisor"):
        raise HTTPException(
            403, "Only administrators or supervisors can view inactive categories"
        )
    stmt = select(TaskCategory).order_by(TaskCategory.code)
    if not include_inactive:
        stmt = stmt.where(TaskCategory.is_active.is_(True))
    rows = list((await db.scalars(stmt)).all())
    views = await build_category_views(db, rows)
    parents = [v for v in views if v["parent_code"] is None]
    by_parent: dict[str, list[dict]] = {}
    for v in views:
        if v["parent_code"] is not None:
            by_parent.setdefault(v["parent_code"], []).append(v)
    return [{**pv, "children": by_parent.get(pv["code"], [])} for pv in parents]


@router.get("", response_model=list[CategoryOut])
async def list_categories(
    db: DB,
    user: CurrentUser,
    include_inactive: bool = Query(False),
    parent_code: str | None = None,
    top_level_only: bool = False,
):
    if include_inactive and user.role not in ("admin", "supervisor"):
        raise HTTPException(
            403, "Only administrators or supervisors can view inactive categories"
        )
    stmt = select(TaskCategory).order_by(TaskCategory.code)
    if not include_inactive:
        stmt = stmt.where(TaskCategory.is_active.is_(True))
    if top_level_only:
        stmt = stmt.where(TaskCategory.parent_code.is_(None))
    elif parent_code is not None:
        stmt = stmt.where(TaskCategory.parent_code == parent_code.strip().upper())
    rows = list((await db.scalars(stmt)).all())
    return await build_category_views(db, rows)


@router.post("", status_code=201, response_model=CategoryOut)
async def create_category(body: CategoryCreate, db: DB, admin: SupervisorOrAdmin):
    if await db.get(TaskCategory, body.code):
        raise HTTPException(409, "Category code already exists")
    if await db.scalar(
        select(TaskCategory).where(func.lower(TaskCategory.name) == body.name.lower())
    ):
        raise HTTPException(409, "Category name already exists")

    await validate_category_parent(db, code=body.code, parent_code=body.parent_code)
    cat = TaskCategory(
        code=body.code,
        name=body.name,
        parent_code=body.parent_code,
        default_risk=body.default_risk,
        is_active=True,
    )
    db.add(cat)
    await db.flush()
    record_category_event(
        db,
        category_code=cat.code,
        actor=admin,
        event_type="created",
        changes={
            "name": cat.name,
            "parent_code": cat.parent_code,
            "default_risk": cat.default_risk,
        },
        at=now(),
    )
    await db.commit()
    await db.refresh(cat)
    await invalidate_queue_version()
    await invalidate_dictionaries_version()
    return (await build_category_views(db, [cat]))[0]


@router.patch("/{code}", response_model=CategoryOut)
async def update_category(
    code: str, body: CategoryUpdate, db: DB, admin: SupervisorOrAdmin
):
    cat = await db.get(TaskCategory, code.strip().upper(), with_for_update=True)
    if not cat:
        raise HTTPException(404, "Category not found")

    changes: dict = {}
    if "name" in body.model_fields_set and body.name is not None:
        if body.name != cat.name:
            if await db.scalar(
                select(TaskCategory).where(
                    func.lower(TaskCategory.name) == body.name.lower(),
                    TaskCategory.code != cat.code,
                )
            ):
                raise HTTPException(409, "Category name already exists")
            changes["name"] = {"from": cat.name, "to": body.name}
            cat.name = body.name

    if "parent_code" in body.model_fields_set:
        await validate_category_parent(
            db, code=cat.code, parent_code=body.parent_code, existing=cat
        )
        if cat.parent_code != body.parent_code:
            changes["parent_code"] = {
                "from": cat.parent_code,
                "to": body.parent_code,
            }
            cat.parent_code = body.parent_code

    if "default_risk" in body.model_fields_set:
        if cat.default_risk != body.default_risk:
            changes["default_risk"] = {
                "from": cat.default_risk,
                "to": body.default_risk,
            }
            cat.default_risk = body.default_risk

    event_type = "updated"
    if "is_active" in body.model_fields_set and body.is_active is not None:
        if cat.is_active != body.is_active:
            changes["is_active"] = {"from": cat.is_active, "to": body.is_active}
            event_type = "reactivated" if body.is_active else "deactivated"
            cat.is_active = body.is_active

    if changes:
        record_category_event(
            db,
            category_code=cat.code,
            actor=admin,
            event_type=event_type,
            changes=changes,
            at=now(),
        )

    await db.commit()
    await db.refresh(cat)
    await invalidate_queue_version()
    await invalidate_dictionaries_version()
    return (await build_category_views(db, [cat]))[0]


@router.get("/{code}/audit", response_model=list[CategoryEventOut])
async def category_audit(
    code: str,
    db: DB,
    admin: SupervisorOrAdmin,
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
):
    clean_code = code.strip().upper()
    if not await db.get(TaskCategory, clean_code):
        raise HTTPException(404, "Category not found")
    return (
        await db.scalars(
            select(TaskCategoryEvent)
            .where(TaskCategoryEvent.category_code == clean_code)
            .order_by(
                TaskCategoryEvent.created_at.desc(),
                TaskCategoryEvent.id.desc(),
            )
            .offset(offset)
            .limit(limit)
        )
    ).all()
