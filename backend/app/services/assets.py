from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Asset, Company, Department, Location, Requester


async def validate_ticket_asset(
    db: AsyncSession, asset_id: UUID, *, company_id: UUID
) -> Asset:
    asset = await db.get(Asset, asset_id)
    if not asset or not asset.is_active:
        raise HTTPException(422, "Invalid or inactive asset_id")
    if asset.status == "retired":
        raise HTTPException(422, "Retired asset cannot be linked to a ticket")
    if asset.company_id != company_id:
        raise HTTPException(422, "Asset does not belong to the ticket's company")
    return asset


async def validate_assigned_requester(
    db: AsyncSession, requester_id: UUID, company_id: UUID
) -> Requester:
    req = await db.get(Requester, requester_id)
    if not req or not req.is_active:
        raise HTTPException(422, "Invalid or inactive assigned_requester_id")
    if req.company_id != company_id:
        raise HTTPException(
            422, "Assigned requester must belong to the same company as the asset"
        )
    return req


async def check_asset_uniqueness(
    db: AsyncSession,
    *,
    asset_tag: str,
    serial_number: str | None,
    exclude_asset_id: UUID | None = None,
) -> None:
    tag_stmt = select(Asset.id).where(func.upper(Asset.asset_tag) == asset_tag.upper())
    if exclude_asset_id:
        tag_stmt = tag_stmt.where(Asset.id != exclude_asset_id)
    if await db.scalar(tag_stmt):
        raise HTTPException(409, "Asset tag already exists")

    if serial_number:
        sn_stmt = select(Asset.id).where(
            Asset.serial_number.is_not(None),
            func.upper(Asset.serial_number) == serial_number.upper(),
        )
        if exclude_asset_id:
            sn_stmt = sn_stmt.where(Asset.id != exclude_asset_id)
        if await db.scalar(sn_stmt):
            raise HTTPException(409, "Asset serial number already exists")


async def build_asset_views(db: AsyncSession, assets: list[Asset]) -> list[dict]:
    if not assets:
        return []
    company_ids = {a.company_id for a in assets}
    location_ids = {a.location_id for a in assets}
    department_ids = {a.department_id for a in assets}
    requester_ids = {a.assigned_requester_id for a in assets if a.assigned_requester_id}

    comp_map = {
        c.id: c.name
        for c in (
            await db.scalars(select(Company).where(Company.id.in_(company_ids)))
        ).all()
    }
    loc_map = {
        loc.id: loc.name
        for loc in (
            await db.scalars(select(Location).where(Location.id.in_(location_ids)))
        ).all()
    }
    dept_map = {
        d.id: d.name
        for d in (
            await db.scalars(
                select(Department).where(Department.id.in_(department_ids))
            )
        ).all()
    }
    req_map: dict[UUID, str] = {}
    if requester_ids:
        req_map = {
            r.id: r.full_name
            for r in (
                await db.scalars(
                    select(Requester).where(Requester.id.in_(requester_ids))
                )
            ).all()
        }

    return [
        {
            "id": a.id,
            "asset_tag": a.asset_tag,
            "serial_number": a.serial_number,
            "name": a.name,
            "asset_type": a.asset_type,
            "manufacturer": a.manufacturer,
            "model": a.model,
            "company_id": a.company_id,
            "company_name": comp_map.get(a.company_id),
            "location_id": a.location_id,
            "location_name": loc_map.get(a.location_id),
            "department_id": a.department_id,
            "department_name": dept_map.get(a.department_id),
            "assigned_requester_id": a.assigned_requester_id,
            "assigned_requester_name": req_map.get(a.assigned_requester_id)
            if a.assigned_requester_id
            else None,
            "acquired_at": a.acquired_at,
            "acquisition_cost": a.acquisition_cost,
            "warranty_expires_at": a.warranty_expires_at,
            "status": a.status,
            "is_active": a.is_active,
            "created_at": a.created_at,
            "updated_at": a.updated_at,
        }
        for a in assets
    ]
