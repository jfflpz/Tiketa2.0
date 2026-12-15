import json
from datetime import UTC, date, timedelta
from types import SimpleNamespace
from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.encoders import jsonable_encoder
from fastapi.responses import StreamingResponse
from sqlalchemy import and_, func, select

from app.api.deps import DB, CurrentUser, require_permission
from app.core.cache import cache
from app.core.config import settings
from app.core.permissions import user_has_permission
from app.core.security import decrypt, digest, encrypt
from app.models import (
    Company,
    Department,
    Location,
    MaintenancePlan,
    Requester,
    TaskCategory,
    Ticket,
    TicketTechnician,
    User,
)
from app.schemas import (
    AssetServiceAgeReportResponse,
    AssetStatus,
    ChronicRequesterDrilldownResponse,
    ChronicRequesterTicketPage,
    ClassificationRiskReportResponse,
)
from app.services.assets import build_asset_service_age_report
from app.services.reports import (
    REPORT_COLUMNS,
    build_chronic_requester_drilldown,
    build_chronic_requester_tickets,
    build_classification_risk_report,
    build_report,
    csv_chunks,
    percentage,
    pms_report,
)
from app.services.tickets import local, now

router = APIRouter(prefix="/reports", tags=["Reports"])
REPORTS = Literal[
    "monthly-sla",
    "staff-productivity",
    "department-demand",
    "backlog-exception",
    "transit-lag",
    "hardware-vulnerability",
    "pms-compliance",
    "chronic-requestors",
]


async def _get_report_cache(name: str, params: dict) -> Response | None:
    try:
        version = await cache.get("queue:version") or "0"
        param_hash = digest(json.dumps(jsonable_encoder(params), sort_keys=True))
        cached = await cache.get(f"rpt:{version}:{name}:{param_hash}")
        if cached:
            return Response(decrypt(cached), media_type="application/json")
    except Exception:
        pass
    return None


async def _set_report_cache(name: str, params: dict, payload_obj: dict) -> Response:
    encoded = json.dumps(jsonable_encoder(payload_obj))
    try:
        version = await cache.get("queue:version") or "0"
        param_hash = digest(json.dumps(jsonable_encoder(params), sort_keys=True))
        await cache.set(f"rpt:{version}:{name}:{param_hash}", encrypt(encoded), ex=30)
    except Exception:
        pass
    return Response(encoded, media_type="application/json")


def window(date_from, date_to):
    today = local(now()).date()
    start, end = date_from or today.replace(day=1), date_to or today
    if end < start:
        raise HTTPException(422, "Start date must not be after end date")
    return start, end


async def report_window(db, date_from, date_to, all_time, pms=False):
    if not all_time:
        return window(date_from, date_to)

    if date_from is not None or date_to is not None:
        raise HTTPException(422, "Use either all_time=true or custom dates, not both")

    today = local(now()).date()
    field = Ticket.date_finished if pms else Ticket.date_started
    query = select(func.min(field), func.max(field))
    if pms:
        query = query.where(Ticket.task_code.in_(["PC-PMS", "PRN-PMS"]))

    first_ticket, last_ticket = (await db.execute(query)).one()
    dates = [value for value in (first_ticket, last_ticket) if value is not None]

    if pms:
        first_plan, last_plan = (
            await db.execute(
                select(
                    func.min(MaintenancePlan.month_start),
                    func.max(MaintenancePlan.month_start),
                )
            )
        ).one()
        dates.extend(value for value in (first_plan, last_plan) if value is not None)

    start = min(dates) if dates else today.replace(day=1)
    end = max(dates) if dates else today
    return start, end


async def load_rows(db, start, end, company_id, location_id, department_id, pms=False):
    query = (
        select(
            Ticket,
            Company.name.label("company"),
            Location.name.label("location"),
            Department.name.label("department"),
            User.full_name.label("technician"),
            Requester.employee_record_id.label("requester_employee_record_id"),
            Requester.requester_type.label("requester_type"),
            TaskCategory.parent_code.label("parent_category_code"),
        )
        .join(Company, Ticket.company_id == Company.id)
        .join(Location, Ticket.location_id == Location.id)
        .join(Department, Ticket.department_id == Department.id)
        .outerjoin(User, Ticket.assigned_tech_id == User.id)
        .outerjoin(Requester, Ticket.requester_id == Requester.id)
        .outerjoin(TaskCategory, Ticket.task_code == TaskCategory.code)
    )
    field = Ticket.date_finished if pms else Ticket.date_started
    query = query.where(field.between(start, end))
    if pms:
        query = query.where(Ticket.task_code.in_(["PC-PMS", "PRN-PMS"]))
    for column, value in (
        (Ticket.company_id, company_id),
        (Ticket.location_id, location_id),
        (Ticket.department_id, department_id),
    ):
        if value:
            query = query.where(column == value)
    records = (await db.execute(query)).all()
    ticket_ids = [row[0].id for row in records]
    collab_map: dict[UUID, list[tuple[UUID, str]]] = {}
    if ticket_ids:
        tech_rows = (
            await db.execute(
                select(TicketTechnician.ticket_id, User.id, User.full_name)
                .join(User, User.id == TicketTechnician.technician_id)
                .where(TicketTechnician.ticket_id.in_(ticket_ids))
                .order_by(
                    TicketTechnician.ticket_id,
                    TicketTechnician.is_primary.desc(),
                    TicketTechnician.assigned_at.asc(),
                )
            )
        ).all()
        for tid, uid, full_name in tech_rows:
            collab_map.setdefault(tid, []).append((uid, full_name))
    return [
        SimpleNamespace(
            **{
                column.name: getattr(row[0], column.name)
                for column in Ticket.__table__.columns
            },
            company=row.company,
            location=row.location,
            department=row.department,
            technician=row.technician,
            collaborators=collab_map.get(row[0].id, []),
            requester_employee_record_id=row.requester_employee_record_id,
            requester_type=row.requester_type,
            parent_category_code=row.parent_category_code,
        )
        for row in records
    ]


@router.get("/kpis")
async def kpis(
    db: DB,
    user: CurrentUser,
    date_from: date | None = None,
    date_to: date | None = None,
    all_time: bool = False,
    company_id: UUID | None = None,
    location_id: UUID | None = None,
    department_id: UUID | None = None,
):
    cache_params = {
        "date_from": date_from,
        "date_to": date_to,
        "all_time": all_time,
        "company_id": company_id,
        "location_id": location_id,
        "department_id": department_id,
    }
    if cached := await _get_report_cache("kpis", cache_params):
        return cached
    start, end = await report_window(db, date_from, date_to, all_time)
    done = Ticket.status.in_(["RESL", "CLSD"])
    active = Ticket.status.in_(["OPEN", "PROG"])
    overdue = and_(active, Ticket.created_at < now() - timedelta(hours=48))
    query = (
        select(
            func.count().label("total"),
            func.count().filter(done).label("completed"),
            func.count().filter(active).label("active"),
            func.count().filter(overdue).label("overdue"),
            func.avg(Ticket.duration * 60).filter(done).label("labor"),
            func.count()
            .filter(and_(done, Ticket.date_finished == Ticket.date_started))
            .label("same_day"),
            func.count()
            .filter(
                and_(
                    done, Ticket.resolved_at - Ticket.created_at <= timedelta(hours=48)
                )
            )
            .label("on_time"),
        )
        .select_from(Ticket)
        .where(Ticket.date_started.between(start, end))
    )
    for column, value in (
        (Ticket.company_id, company_id),
        (Ticket.location_id, location_id),
        (Ticket.department_id, department_id),
    ):
        if value:
            query = query.where(column == value)
    row = (await db.execute(query)).one()
    return await _set_report_cache(
        "kpis",
        cache_params,
        dict(
            total_tickets=row.total,
            active_tickets=row.active,
            completed=row.completed,
            overdue_backlog=row.overdue,
            avg_labor_minutes=round(float(row.labor), 4)
            if row.labor is not None
            else None,
            same_day_resolution_pct=percentage(row.same_day, row.completed),
            sla_compliance_pct=percentage(row.on_time, row.completed + row.overdue),
        ),
    )


@router.get("/hourly-demand")
async def hourly_demand(
    db: DB,
    user: Annotated[User, Depends(require_permission("analytics:view"))],
    date_from: date | None = None,
    date_to: date | None = None,
    company_id: UUID | None = None,
    location_id: UUID | None = None,
    department_id: UUID | None = None,
    all_time: bool = False,
):
    """Publish hourly repair start demand across 24 ordered bins in Asia/Manila."""
    cache_params = {
        "date_from": date_from,
        "date_to": date_to,
        "company_id": company_id,
        "location_id": location_id,
        "department_id": department_id,
        "all_time": all_time,
    }
    if cached := await _get_report_cache("hourly-demand", cache_params):
        return cached
    start, end = await report_window(db, date_from, date_to, all_time)

    query = select(Ticket.started_at).where(
        Ticket.date_started.between(start, end),
        Ticket.started_at.is_not(None),
    )
    for column, value in (
        (Ticket.company_id, company_id),
        (Ticket.location_id, location_id),
        (Ticket.department_id, department_id),
    ):
        if value:
            query = query.where(column == value)

    records = (await db.scalars(query)).all()

    tz = ZoneInfo(settings.BUSINESS_TIMEZONE)
    hour_counts = {h: 0 for h in range(24)}
    for dt in records:
        if dt:
            dt_aware = dt if dt.tzinfo else dt.replace(tzinfo=UTC)
            local_hour = dt_aware.astimezone(tz).hour
            hour_counts[local_hour] += 1

    return await _set_report_cache(
        "hourly-demand",
        cache_params,
        {
            "date_from": start,
            "date_to": end,
            "timezone": settings.BUSINESS_TIMEZONE,
            "source_field": "started_at",
            "rows": [
                {"hour": f"{h:02d}:00", "tickets": hour_counts[h]} for h in range(24)
            ],
        },
    )


@router.get(
    "/chronic-requestors/drilldown",
    response_model=ChronicRequesterDrilldownResponse,
)
async def chronic_requestors_drilldown(
    db: DB,
    user: Annotated[User, Depends(require_permission("reports:export"))],
    date_from: date | None = None,
    date_to: date | None = None,
    all_time: bool = False,
    company_id: UUID | None = None,
    location_id: UUID | None = None,
    department_id: UUID | None = None,
    min_tickets: int = Query(3, ge=3, le=1000),
    include_legacy: bool = True,
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
):
    cache_params = {
        "date_from": date_from,
        "date_to": date_to,
        "all_time": all_time,
        "company_id": company_id,
        "location_id": location_id,
        "department_id": department_id,
        "min_tickets": min_tickets,
        "include_legacy": include_legacy,
        "offset": offset,
        "limit": limit,
    }
    if cached := await _get_report_cache("chronic-drilldown", cache_params):
        return cached
    start, end = await report_window(db, date_from, date_to, all_time)
    rows = await load_rows(db, start, end, company_id, location_id, department_id)
    persons = build_chronic_requester_drilldown(
        rows, min_tickets=min_tickets, include_legacy=include_legacy
    )
    return await _set_report_cache(
        "chronic-drilldown",
        cache_params,
        {
            "date_from": start,
            "date_to": end,
            "all_time": all_time,
            "threshold": min_tickets,
            "total": len(persons),
            "offset": offset,
            "limit": limit,
            "reconciled_total_tickets": sum(p["total_tickets"] for p in persons),
            "items": persons[offset : offset + limit],
        },
    )


@router.get(
    "/chronic-requestors/tickets",
    response_model=ChronicRequesterTicketPage,
)
async def chronic_requestors_tickets(
    db: DB,
    user: Annotated[User, Depends(require_permission("reports:export"))],
    identity_key: str = Query(min_length=1, max_length=300),
    date_from: date | None = None,
    date_to: date | None = None,
    all_time: bool = False,
    company_id: UUID | None = None,
    location_id: UUID | None = None,
    department_id: UUID | None = None,
    group_company_id: UUID | None = None,
    group_location_id: UUID | None = None,
    group_department_id: UUID | None = None,
    min_tickets: int = Query(3, ge=3, le=1000),
    offset: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=200),
):
    if not user_has_permission(user, "tickets:view"):
        raise HTTPException(
            403, "Ticket view permission required for requester drilldown"
        )
    start, end = await report_window(db, date_from, date_to, all_time)
    rows = await load_rows(db, start, end, company_id, location_id, department_id)
    items = build_chronic_requester_tickets(
        rows,
        identity_key=identity_key,
        min_tickets=min_tickets,
        group_company_id=group_company_id,
        group_location_id=group_location_id,
        group_department_id=group_department_id,
    )
    return {
        "identity_key": identity_key,
        "date_from": start,
        "date_to": end,
        "all_time": all_time,
        "threshold": min_tickets,
        "total": len(items),
        "offset": offset,
        "limit": limit,
        "items": items[offset : offset + limit],
    }


@router.get("/asset-service-age", response_model=AssetServiceAgeReportResponse)
async def asset_service_age_report(
    db: DB,
    user: Annotated[User, Depends(require_permission("analytics:view"))],
    date_from: date | None = None,
    date_to: date | None = None,
    all_time: bool = False,
    company_id: UUID | None = None,
    location_id: UUID | None = None,
    department_id: UUID | None = None,
    asset_type: str | None = None,
    status: AssetStatus | None = None,
    include_inactive: bool = False,
    include_unserviced: bool = True,
    offset: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
):
    start, end = await report_window(db, date_from, date_to, all_time)
    as_of = local(now()).date()
    summary, items = await build_asset_service_age_report(
        db,
        start=start,
        end=end,
        as_of=as_of,
        company_id=company_id,
        location_id=location_id,
        department_id=department_id,
        asset_type=asset_type,
        status=status,
        include_inactive=include_inactive,
        include_unserviced=include_unserviced,
    )
    return {
        "date_from": start,
        "date_to": end,
        "all_time": all_time,
        "as_of": as_of,
        "units": {
            "age": "months",
            "age_days": "days",
            "service_count": "tickets",
            "labor": "hours",
            "service_cost": "currency",
            "acquisition_cost": "currency",
        },
        "total": len(items),
        "offset": offset,
        "limit": limit,
        "summary": summary,
        "items": items[offset : offset + limit],
    }


@router.get(
    "/classification-risk",
    response_model=ClassificationRiskReportResponse,
)
async def classification_risk_report(
    db: DB,
    user: Annotated[User, Depends(require_permission("analytics:view"))],
    date_from: date | None = None,
    date_to: date | None = None,
    all_time: bool = False,
    company_id: UUID | None = None,
    location_id: UUID | None = None,
    department_id: UUID | None = None,
    risk: Literal["Low", "Medium", "High", "Critical", "unknown"] | None = None,
    category_code: str | None = None,
):
    cache_params = {
        "date_from": date_from,
        "date_to": date_to,
        "all_time": all_time,
        "company_id": company_id,
        "location_id": location_id,
        "department_id": department_id,
        "risk": risk,
        "category_code": category_code,
    }
    if cached := await _get_report_cache("classification-risk", cache_params):
        return cached
    start, end = await report_window(db, date_from, date_to, all_time)
    rows = await load_rows(db, start, end, company_id, location_id, department_id)
    cat_names = {c.code: c.name for c in (await db.scalars(select(TaskCategory))).all()}
    data = build_classification_risk_report(
        rows,
        cat_names,
        risk_filter=risk,
        category_code_filter=category_code,
    )
    return await _set_report_cache(
        "classification-risk",
        cache_params,
        {
            "date_from": start,
            "date_to": end,
            "all_time": all_time,
            **data,
        },
    )


@router.get("/{report_name}")
async def report(
    report_name: REPORTS,
    db: DB,
    user: Annotated[User, Depends(require_permission("reports:export"))],
    date_from: date | None = None,
    date_to: date | None = None,
    all_time: bool = False,
    company_id: UUID | None = None,
    location_id: UUID | None = None,
    department_id: UUID | None = None,
    format: Literal["json", "csv", "xlsx"] = Query("json"),
):
    is_pms = report_name == "pms-compliance"
    cache_params = {
        "report_name": report_name,
        "date_from": date_from,
        "date_to": date_to,
        "all_time": all_time,
        "company_id": company_id,
        "location_id": location_id,
        "department_id": department_id,
    }
    if format == "json":
        if cached := await _get_report_cache(f"report:{report_name}", cache_params):
            return cached
    if is_pms and not all_time and date_to is None:
        import calendar

        today = local(now()).date()
        date_to = today.replace(day=calendar.monthrange(today.year, today.month)[1])
    start, end = await report_window(db, date_from, date_to, all_time, pms=is_pms)
    rows = await load_rows(
        db, start, end, company_id, location_id, department_id, is_pms
    )
    if is_pms:
        # PMS is monthly: disallow partial months to avoid misleading denominators.
        import calendar

        if start.day != 1 or end.day != calendar.monthrange(end.year, end.month)[1]:
            raise HTTPException(422, "PMS reports require complete calendar months")
        query = select(MaintenancePlan).where(
            MaintenancePlan.month_start.between(start, end)
        )
        for column, value in (
            (MaintenancePlan.location_id, location_id),
            (MaintenancePlan.department_id, department_id),
        ):
            if value:
                query = query.where(column == value)
        plans = (await db.scalars(query)).all()
        loc_map = {
            loc.id: loc.name for loc in (await db.scalars(select(Location))).all()
        }
        dept_map = {d.id: d.name for d in (await db.scalars(select(Department))).all()}
        data = pms_report(
            rows, plans, local(now()).date(), bool(company_id), loc_map, dept_map
        )
    else:
        data = build_report(report_name, rows, now())

    if format in ("csv", "xlsx"):
        if report_name == "hardware-vulnerability":
            raise HTTPException(
                400,
                "Hardware Hotspots export has been removed; JSON data remains available.",
            )
        columns = REPORT_COLUMNS[report_name]
        if format == "xlsx":
            import io

            import openpyxl
            from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

            wb = openpyxl.Workbook()
            ws = wb.active
            ws.title = "Report"
            headers = [c.replace("_", " ").title() for c in columns]
            ws.append(headers)

            ws.row_dimensions[1].height = 24.0
            header_fill = PatternFill(
                start_color="1F4E78", end_color="1F4E78", fill_type="solid"
            )
            header_font = Font(name="Arial", size=11, bold=True, color="FFFFFF")
            header_align = Alignment(horizontal="center", vertical="center")
            for col_idx in range(1, len(columns) + 1):
                cell = ws.cell(row=1, column=col_idx)
                cell.fill = header_fill
                cell.font = header_font
                cell.alignment = header_align

            thin_border = Border(
                left=Side(style="thin", color="BFBFBF"),
                right=Side(style="thin", color="BFBFBF"),
                top=Side(style="thin", color="BFBFBF"),
                bottom=Side(style="thin", color="BFBFBF"),
            )
            data_font = Font(name="Arial", size=10)
            data_align = Alignment(vertical="center")

            for item in data:
                row_vals = []
                for key in columns:
                    val = item.get(key, "")
                    if isinstance(val, str) and val.startswith(("=", "+", "-", "@")):
                        val = f"'{val}"
                    row_vals.append(val if val is not None else "")
                ws.append(row_vals)
                row_idx = ws.max_row
                for col_idx in range(1, len(columns) + 1):
                    c = ws.cell(row=row_idx, column=col_idx)
                    c.font = data_font
                    c.border = thin_border
                    c.alignment = data_align

            for col_idx in range(1, len(columns) + 1):
                col_letter = openpyxl.utils.get_column_letter(col_idx)
                ws.column_dimensions[col_letter].width = 20

            ws.views.sheetView[0].showGridLines = True
            ws.freeze_panes = "A2"
            buf = io.BytesIO()
            wb.save(buf)
            buf.seek(0)
            return Response(
                content=buf.getvalue(),
                media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                headers={
                    "Content-Disposition": f'attachment; filename="{report_name}.xlsx"'
                },
            )

        return StreamingResponse(
            csv_chunks(data, columns),
            media_type="text/csv",
            headers={
                "Content-Disposition": f'attachment; filename="{report_name}.csv"'
            },
        )

    return await _set_report_cache(
        f"report:{report_name}",
        cache_params,
        {
            "all_time": all_time,
            "date_from": start,
            "date_to": end,
            "rows": data,
        },
    )
