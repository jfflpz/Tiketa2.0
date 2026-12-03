from decimal import Decimal
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_, select

from app.api.deps import DB, CurrentUser, require_roles
from app.core.permissions import user_has_permission
from app.models import Asset, Ticket, User
from app.schemas import (
    AssetCreate,
    AssetOut,
    AssetServiceHistoryOut,
    AssetStatus,
    AssetUpdate,
)
from app.services.assets import (
    build_asset_views,
    check_asset_uniqueness,
    validate_assigned_requester,
)
from app.services.directory import validate_scope

router = APIRouter(prefix="/assets", tags=["Assets"])


@router.get("", response_model=list[AssetOut])
async def list_assets(
    db: DB,
    user: CurrentUser,
    q: str | None = None,
    company_id: UUID | None = None,
    location_id: UUID | None = None,
    department_id: UUID | None = None,
    asset_type: str | None = None,
    status: AssetStatus | None = None,
    include_inactive: bool = False,
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
):
    query = select(Asset)
    if not include_inactive:
        query = query.where(Asset.is_active.is_(True))
    if company_id:
        query = query.where(Asset.company_id == company_id)
    if location_id:
        query = query.where(Asset.location_id == location_id)
    if department_id:
        query = query.where(Asset.department_id == department_id)
    if asset_type:
        query = query.where(Asset.asset_type == asset_type.strip().lower())
    if status:
        query = query.where(Asset.status == status)
    if q:
        clean_q = f"%{q.strip().lower()}%"
        query = query.where(
            or_(
                func.lower(Asset.asset_tag).like(clean_q),
                func.lower(func.coalesce(Asset.serial_number, "")).like(clean_q),
                func.lower(Asset.name).like(clean_q),
                func.lower(func.coalesce(Asset.manufacturer, "")).like(clean_q),
                func.lower(func.coalesce(Asset.model, "")).like(clean_q),
            )
        )
    rows = (
        await db.scalars(
            query.order_by(Asset.name, Asset.asset_tag).offset(offset).limit(limit)
        )
    ).all()
    return await build_asset_views(db, list(rows))


@router.post("", status_code=201, response_model=AssetOut)
async def create_asset(
    body: AssetCreate,
    db: DB,
    user: Annotated[User, Depends(require_roles("it", "admin"))],
):
    await validate_scope(db, body.location_id, body.department_id, body.company_id)
    if body.assigned_requester_id:
        await validate_assigned_requester(
            db, body.assigned_requester_id, body.company_id
        )
    await check_asset_uniqueness(
        db, asset_tag=body.asset_tag, serial_number=body.serial_number
    )

    asset = Asset(
        asset_tag=body.asset_tag,
        serial_number=body.serial_number,
        name=body.name,
        asset_type=body.asset_type,
        manufacturer=body.manufacturer,
        model=body.model,
        company_id=body.company_id,
        location_id=body.location_id,
        department_id=body.department_id,
        assigned_requester_id=body.assigned_requester_id,
        acquired_at=body.acquired_at,
        acquisition_cost=body.acquisition_cost,
        warranty_expires_at=body.warranty_expires_at,
        status=body.status,
        is_active=True,
        created_by_id=user.id,
    )
    db.add(asset)
    await db.commit()
    await db.refresh(asset)
    return (await build_asset_views(db, [asset]))[0]


@router.get("/{asset_id}", response_model=AssetOut)
async def get_asset(asset_id: UUID, db: DB, user: CurrentUser):
    asset = await db.get(Asset, asset_id)
    if not asset:
        raise HTTPException(404, "Asset not found")
    return (await build_asset_views(db, [asset]))[0]


@router.patch("/{asset_id}", response_model=AssetOut)
async def update_asset(
    asset_id: UUID,
    body: AssetUpdate,
    db: DB,
    user: Annotated[User, Depends(require_roles("it", "admin"))],
):
    asset = await db.get(Asset, asset_id, with_for_update=True)
    if not asset:
        raise HTTPException(404, "Asset not found")

    next_company = (
        body.company_id
        if "company_id" in body.model_fields_set and body.company_id
        else asset.company_id
    )
    next_location = (
        body.location_id
        if "location_id" in body.model_fields_set and body.location_id
        else asset.location_id
    )
    next_department = (
        body.department_id
        if "department_id" in body.model_fields_set and body.department_id
        else asset.department_id
    )
    if body.model_fields_set & {"company_id", "location_id", "department_id"}:
        await validate_scope(db, next_location, next_department, next_company)

    next_req_id = (
        body.assigned_requester_id
        if "assigned_requester_id" in body.model_fields_set
        else asset.assigned_requester_id
    )
    if next_req_id and body.model_fields_set & {
        "company_id",
        "assigned_requester_id",
    }:
        await validate_assigned_requester(db, next_req_id, next_company)

    next_acquired = (
        body.acquired_at
        if "acquired_at" in body.model_fields_set
        else asset.acquired_at
    )
    next_warranty = (
        body.warranty_expires_at
        if "warranty_expires_at" in body.model_fields_set
        else asset.warranty_expires_at
    )
    if next_acquired and next_warranty and next_warranty < next_acquired:
        raise HTTPException(422, "warranty_expires_at cannot precede acquired_at")

    next_tag = (
        body.asset_tag
        if "asset_tag" in body.model_fields_set and body.asset_tag
        else asset.asset_tag
    )
    next_serial = (
        body.serial_number
        if "serial_number" in body.model_fields_set
        else asset.serial_number
    )
    if body.model_fields_set & {"asset_tag", "serial_number"}:
        await check_asset_uniqueness(
            db,
            asset_tag=next_tag,
            serial_number=next_serial,
            exclude_asset_id=asset.id,
        )

    for field in body.model_fields_set:
        setattr(asset, field, getattr(body, field))

    await db.commit()
    await db.refresh(asset)
    return (await build_asset_views(db, [asset]))[0]


@router.get("/{asset_id}/history", response_model=AssetServiceHistoryOut)
async def asset_service_history(
    asset_id: UUID,
    db: DB,
    user: CurrentUser,
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
):
    if not user_has_permission(user, "tickets:view"):
        raise HTTPException(403, "Ticket read permission required for asset history")

    asset = await db.get(Asset, asset_id)
    if not asset:
        raise HTTPException(404, "Asset not found")

    all_tickets = (
        await db.scalars(
            select(Ticket)
            .where(Ticket.asset_id == asset_id)
            .order_by(
                Ticket.date_started.desc(),
                Ticket.created_at.desc(),
                Ticket.id.desc(),
            )
        )
    ).all()

    known_costs = [t.service_cost for t in all_tickets if t.service_cost is not None]
    known_durations = [t.duration for t in all_tickets if t.duration is not None]
    page_rows = all_tickets[offset : offset + limit]

    tech_ids = {t.assigned_tech_id for t in page_rows if t.assigned_tech_id}
    tech_map: dict[UUID, str] = {}
    if tech_ids:
        tech_map = {
            u.id: u.full_name
            for u in (await db.scalars(select(User).where(User.id.in_(tech_ids)))).all()
        }

    asset_view = (await build_asset_views(db, [asset]))[0]
    return {
        "asset": asset_view,
        "total_tickets": len(all_tickets),
        "completed_tickets": sum(
            1 for t in all_tickets if t.status in ("RESL", "CLSD")
        ),
        "known_cost_ticket_count": len(known_costs),
        "total_known_service_cost": (
            sum(known_costs, Decimal("0.00")) if known_costs else None
        ),
        "total_labor_hours": (
            sum(known_durations, Decimal("0")) if known_durations else None
        ),
        "offset": offset,
        "limit": limit,
        "items": [
            {
                "ticket_id": t.id,
                "ticket_code": t.ticket_code,
                "task_code": t.task_code,
                "reported_issue_code": t.reported_issue_code,
                "status": t.status,
                "mode": t.mode,
                "date_started": t.date_started,
                "date_finished": t.date_finished,
                "duration": t.duration,
                "service_cost": t.service_cost,
                "requester_name": t.requester_name,
                "technician_name": tech_map.get(t.assigned_tech_id)
                if t.assigned_tech_id
                else None,
                "created_at": t.created_at,
            }
            for t in page_rows
        ],
    }
