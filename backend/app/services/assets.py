from collections import defaultdict
from datetime import date
from decimal import Decimal
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Asset, Company, Department, Location, Requester, Ticket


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


def summarize_asset_tickets(tickets: list[Ticket]) -> dict:
    """Summarize service history counts/costs/hours without fabricating unknowns."""
    known_costs = [t.service_cost for t in tickets if t.service_cost is not None]
    known_durations = [t.duration for t in tickets if t.duration is not None]
    service_dates = [t.date_started for t in tickets if t.date_started is not None]
    return {
        "ticket_count": len(tickets),
        "completed_ticket_count": sum(
            1 for t in tickets if t.status in ("RESL", "CLSD")
        ),
        "known_cost_ticket_count": len(known_costs),
        "missing_cost_ticket_count": len(tickets) - len(known_costs),
        "total_known_service_cost": (
            sum(known_costs, Decimal("0.00")) if known_costs else None
        ),
        "total_labor_hours": (
            sum(known_durations, Decimal("0")) if known_durations else None
        ),
        "first_service_date": min(service_dates) if service_dates else None,
        "last_service_date": max(service_dates) if service_dates else None,
    }


async def build_asset_service_age_report(
    db: AsyncSession,
    *,
    start: date,
    end: date,
    as_of: date,
    company_id: UUID | None = None,
    location_id: UUID | None = None,
    department_id: UUID | None = None,
    asset_type: str | None = None,
    status: str | None = None,
    include_inactive: bool = False,
    include_unserviced: bool = True,
) -> tuple[dict, list[dict]]:
    """Aggregate supported age, service count, labor, and cost measures."""
    asset_stmt = select(Asset)
    if not include_inactive:
        asset_stmt = asset_stmt.where(Asset.is_active.is_(True))
    if company_id:
        asset_stmt = asset_stmt.where(Asset.company_id == company_id)
    if location_id:
        asset_stmt = asset_stmt.where(Asset.location_id == location_id)
    if department_id:
        asset_stmt = asset_stmt.where(Asset.department_id == department_id)
    if asset_type:
        asset_stmt = asset_stmt.where(Asset.asset_type == asset_type.strip().lower())
    if status:
        asset_stmt = asset_stmt.where(Asset.status == status)

    assets = list((await db.scalars(asset_stmt)).all())
    asset_views = await build_asset_views(db, assets)

    unlinked_stmt = (
        select(func.count())
        .select_from(Ticket)
        .where(Ticket.date_started.between(start, end), Ticket.asset_id.is_(None))
    )
    for col, val in (
        (Ticket.company_id, company_id),
        (Ticket.location_id, location_id),
        (Ticket.department_id, department_id),
    ):
        if val:
            unlinked_stmt = unlinked_stmt.where(col == val)
    unlinked_tickets = int((await db.scalar(unlinked_stmt)) or 0)

    tickets_by_asset: dict[UUID, list[Ticket]] = defaultdict(list)
    if assets:
        asset_ids = [a.id for a in assets]
        linked_tickets = (
            await db.scalars(
                select(Ticket).where(
                    Ticket.asset_id.in_(asset_ids),
                    Ticket.date_started.between(start, end),
                )
            )
        ).all()
        for ticket in linked_tickets:
            if ticket.asset_id is not None:
                tickets_by_asset[ticket.asset_id].append(ticket)

    items: list[dict] = []
    for view in asset_views:
        asset_tickets = tickets_by_asset.get(view["id"], [])
        if not include_unserviced and not asset_tickets:
            continue

        metrics = summarize_asset_tickets(asset_tickets)
        acquired_at = view["acquired_at"]
        age_known = acquired_at is not None and acquired_at <= as_of
        age_days = (as_of - acquired_at).days if age_known else None
        age_months = round(age_days / 30.4375, 1) if age_days is not None else None

        gaps: list[str] = []
        if not age_known:
            gaps.append("missing_acquisition_date")
        if view["acquisition_cost"] is None:
            gaps.append("missing_acquisition_cost")
        if metrics["ticket_count"] == 0:
            gaps.append("no_service_history_in_window")
        elif metrics["known_cost_ticket_count"] == 0:
            gaps.append("missing_all_service_costs")
        elif metrics["missing_cost_ticket_count"] > 0:
            gaps.append("partial_service_costs")

        items.append(
            {
                "asset_id": view["id"],
                "asset_tag": view["asset_tag"],
                "serial_number": view["serial_number"],
                "name": view["name"],
                "asset_type": view["asset_type"],
                "status": view["status"],
                "company_id": view["company_id"],
                "company_name": view["company_name"],
                "location_id": view["location_id"],
                "location_name": view["location_name"],
                "department_id": view["department_id"],
                "department_name": view["department_name"],
                "acquired_at": acquired_at,
                "age_known": age_known,
                "age_days": age_days,
                "age_months": age_months,
                "acquisition_cost": view["acquisition_cost"],
                "ticket_count": metrics["ticket_count"],
                "completed_ticket_count": metrics["completed_ticket_count"],
                "known_labor_hours": metrics["total_labor_hours"],
                "known_service_cost": metrics["total_known_service_cost"],
                "known_cost_ticket_count": metrics["known_cost_ticket_count"],
                "missing_cost_ticket_count": metrics["missing_cost_ticket_count"],
                "first_service_date": metrics["first_service_date"],
                "last_service_date": metrics["last_service_date"],
                "data_gaps": gaps,
            }
        )

    items.sort(
        key=lambda item: (
            -item["ticket_count"],
            -(item["age_days"] if item["age_days"] is not None else -1),
            item["name"].casefold(),
            item["asset_tag"],
        )
    )

    known_labor_vals = [
        item["known_labor_hours"]
        for item in items
        if item["known_labor_hours"] is not None
    ]
    known_cost_vals = [
        item["known_service_cost"]
        for item in items
        if item["known_service_cost"] is not None
    ]
    summary = {
        "total_assets": len(items),
        "assets_with_known_age": sum(1 for item in items if item["age_known"]),
        "assets_with_unknown_age": sum(1 for item in items if not item["age_known"]),
        "assets_with_tickets": sum(1 for item in items if item["ticket_count"] > 0),
        "assets_without_tickets": sum(1 for item in items if item["ticket_count"] == 0),
        "assets_with_known_acquisition_cost": sum(
            1 for item in items if item["acquisition_cost"] is not None
        ),
        "assets_with_unknown_acquisition_cost": sum(
            1 for item in items if item["acquisition_cost"] is None
        ),
        "total_tickets": sum(item["ticket_count"] for item in items),
        "total_completed_tickets": sum(
            item["completed_ticket_count"] for item in items
        ),
        "unlinked_tickets_in_window": unlinked_tickets,
        "total_known_labor_hours": (
            sum(known_labor_vals, Decimal("0")) if known_labor_vals else None
        ),
        "total_known_service_cost": (
            sum(known_cost_vals, Decimal("0.00")) if known_cost_vals else None
        ),
        "known_service_cost_tickets": sum(
            item["known_cost_ticket_count"] for item in items
        ),
        "missing_service_cost_tickets": sum(
            item["missing_cost_ticket_count"] for item in items
        ),
    }
    return summary, items
