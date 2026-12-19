import secrets
import uuid
from datetime import UTC, datetime, time, timedelta
from decimal import Decimal
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import Integer, cast, func, select
from sqlalchemy.dialects.postgresql import insert

from app.core.cache import invalidate_queue_version
from app.core.config import settings
from app.core.names import format_person_name_last_first
from app.core.security import decrypt, encrypt, verify_match_token
from app.models import (
    Company,
    Department,
    Employee,
    Location,
    LocationDepartment,
    LocationObservation,
    Requester,
    TaskCategory,
    Ticket,
    TicketCounter,
    TicketDelegation,
    TicketEvent,
    TicketTechnician,
    TicketWorkInterval,
    User,
)
from app.services.assets import validate_ticket_asset
from app.services.categories import (
    resolve_category_risk,
    validate_ticket_classification,
)
from app.services.directory import (
    find_employee,
    find_nonemployee_requester,
    validate_scope,
)

PUBLIC_KIOSK_ISSUES = {
    "PRN-TS",
    "NET-CFG",
    "SW-ASST",
    "PC-HW-REP",
    "SRV-ASSESS",
    "PC-PMS",
}


def now():
    return datetime.now(UTC)


def local(value):
    return value.astimezone(ZoneInfo(settings.BUSINESS_TIMEZONE))


def record_ticket_event(
    db,
    *,
    ticket_id,
    event_type: str,
    actor_name: str,
    actor_role: str,
    actor_id=None,
    changes: dict | None = None,
    at: datetime | None = None,
) -> None:
    db.add(
        TicketEvent(
            ticket_id=ticket_id,
            actor_id=actor_id,
            actor_name=actor_name,
            actor_role=actor_role,
            event_type=event_type,
            changes=changes or {},
            created_at=at or now(),
        )
    )


async def synchronize_ticket_counter(db, month):
    """Lock the month and recover a missing/stale counter without rewinding it."""
    await db.execute(
        insert(TicketCounter)
        .values(month=month, value=0)
        .on_conflict_do_nothing(index_elements=[TicketCounter.month])
    )
    counter = await db.scalar(
        select(TicketCounter).where(TicketCounter.month == month).with_for_update()
    )
    highest = await db.scalar(
        select(func.max(cast(func.substring(Ticket.ticket_code, 8), Integer))).where(
            Ticket.ticket_code.op("~")(f"^T-{month}-[0-9]{{4,}}$")
        )
    )
    counter.value = max(counter.value, highest or 0)
    return counter


async def next_code(db, day):
    month = day.strftime("%y%m")
    counter = await synchronize_ticket_counter(db, month)
    counter.value += 1
    # Flush before another allocation in this transaction; the row lock is held
    # until commit so concurrent submissions cannot allocate the same number.
    await db.flush()
    return f"T-{month}-{counter.value:04d}"


async def ensure_employee_requester(db, employee: Employee) -> Requester:
    req = await db.scalar(
        select(Requester).where(Requester.employee_record_id == employee.id)
    )
    if req:
        return req
    await db.execute(
        insert(Requester)
        .values(
            id=uuid.uuid4(),
            requester_type="employee",
            employee_record_id=employee.id,
            full_name=format_person_name_last_first(employee.full_name),
            email=employee.email.lower() if employee.email else None,
            company_id=employee.company_id,
            location_id=employee.location_id,
            department_id=employee.department_id,
            is_active=employee.is_active,
        )
        .on_conflict_do_nothing(index_elements=[Requester.employee_record_id])
    )
    req = await db.scalar(
        select(Requester).where(Requester.employee_record_id == employee.id)
    )
    assert req is not None
    return req


async def _resolve_staff_requester(db, body) -> tuple[Employee | None, Requester]:
    target_employee: Employee | None = None
    target_requester: Requester | None = None
    if getattr(body, "requester_id", None):
        target_requester = await db.get(Requester, body.requester_id)
        if not target_requester or not target_requester.is_active:
            raise HTTPException(422, "Invalid or inactive requester_id")
        if target_requester.employee_record_id:
            target_employee = await db.get(
                Employee, target_requester.employee_record_id
            )
    elif body.employee_id:
        target_employee = await find_employee(db, body.employee_id)
        target_requester = await ensure_employee_requester(db, target_employee)
    else:
        raise HTTPException(422, "employee_id or requester_id is required")
    return target_employee, target_requester


async def _resolve_ticket_scope(db, body, target_requester: Requester):
    req_location_id = getattr(body, "location_id", None)
    req_department_id = getattr(body, "department_id", None)
    if (
        (req_location_id and req_location_id != target_requester.location_id)
        or (req_department_id and req_department_id != target_requester.department_id)
    ) and target_requester.requester_type != "nonemployee":
        raise HTTPException(
            422,
            "Terminal and department are auto-locked for verified employees",
        )
    eff_location_id = req_location_id or target_requester.location_id
    eff_department_id = req_department_id or target_requester.department_id
    await validate_scope(
        db, eff_location_id, eff_department_id, target_requester.company_id
    )
    return eff_location_id, eff_department_id


async def submit(db, body, creator_id=None, session_id=None):
    is_public = creator_id is None
    target_employee: Employee | None = None
    target_requester: Requester | None = None
    reporter_emp_id = None
    reporter_name = None

    if is_public:
        if not session_id or not body.match_token:
            raise HTTPException(
                403,
                "Valid match_token bound to active session is required for public ticket submission",
            )
        try:
            verified_emp_id = verify_match_token(body.match_token, session_id)
        except Exception:
            raise HTTPException(
                403, "Invalid or expired match_token, or session mismatch"
            )
        if verified_emp_id.isdigit():
            matched_emp = await find_employee(db, verified_emp_id)
            if getattr(body, "actual_requester_employee_id", None):
                target_employee = await find_employee(
                    db, body.actual_requester_employee_id
                )
                target_requester = await ensure_employee_requester(db, target_employee)
                if target_employee.id != matched_emp.id:
                    reporter_emp_id = matched_emp.id
                    reporter_name = matched_emp.full_name
            elif getattr(body, "requester_id", None):
                target_requester = await db.get(Requester, body.requester_id)
                if not target_requester or not target_requester.is_active:
                    raise HTTPException(422, "Invalid or inactive requester_id")
                if target_requester.employee_record_id:
                    target_employee = await db.get(
                        Employee, target_requester.employee_record_id
                    )
                if target_requester.employee_record_id != matched_emp.id:
                    reporter_emp_id = matched_emp.id
                    reporter_name = matched_emp.full_name
            else:
                target_employee = matched_emp
                target_requester = await ensure_employee_requester(db, matched_emp)
        else:
            if getattr(body, "actual_requester_employee_id", None) or getattr(
                body, "requester_id", None
            ):
                raise HTTPException(
                    403,
                    "Only verified employees may submit tickets on behalf of another requester",
                )
            target_requester = await find_nonemployee_requester(db, verified_emp_id)
    else:
        target_employee, target_requester = await _resolve_staff_requester(db, body)

        if getattr(body, "reporter_employee_id", None):
            rep = await find_employee(db, body.reporter_employee_id)
            reporter_emp_id = rep.id
            reporter_name = rep.full_name

    selected_cat, parent_cat = await validate_ticket_classification(
        db,
        task_code=body.task_code,
        subcategory_code=getattr(body, "subcategory_code", None),
        is_public=is_public,
        allowed_public_codes=PUBLIC_KIOSK_ISSUES,
    )
    effective_task_code = selected_cat.code
    resolved_risk, risk_source = resolve_category_risk(selected_cat, parent_cat)

    if is_public:
        if body.reported_issue_code:
            clean_rep = body.reported_issue_code.strip().upper()
            allowed_match = {effective_task_code}
            if parent_cat:
                allowed_match.add(parent_cat.code)
            if clean_rep not in allowed_match:
                raise HTTPException(
                    422,
                    "Mismatch between reported_issue_code and task_code for public intake",
                )
            reported_issue = clean_rep
        else:
            reported_issue = effective_task_code
    else:
        reported_issue = (
            body.reported_issue_code.strip().upper()
            if body.reported_issue_code
            else None
        )
        if reported_issue:
            rep_cat = await db.get(TaskCategory, reported_issue)
            if not rep_cat or not rep_cat.is_active:
                raise HTTPException(
                    422, f"Invalid or inactive reported issue code: {reported_issue}"
                )

    linked_asset = None
    if getattr(body, "asset_id", None):
        linked_asset = await validate_ticket_asset(
            db, body.asset_id, company_id=target_requester.company_id
        )

    contact_email = (
        target_employee.email
        if target_employee
        else (target_requester.email if target_requester else None)
    )
    if is_public:
        eff_location_id = target_requester.location_id
        eff_department_id = target_requester.department_id
    else:
        eff_location_id, eff_department_id = await _resolve_ticket_scope(
            db, body, target_requester
        )
    site_loc = (getattr(body, "site_location", None) or "").strip() or None

    day = local(now()).date()
    row = Ticket(
        ticket_code=await next_code(db, day),
        employee_id=target_employee.id if target_employee else None,
        requester_id=target_requester.id if target_requester else None,
        reporter_employee_id=reporter_emp_id,
        reporter_name=reporter_name,
        creator_id=creator_id,
        company_id=target_requester.company_id,
        location_id=eff_location_id,
        department_id=eff_department_id,
        site_location=site_loc,
        requester_name=target_requester.full_name,
        requester_contact_enc=encrypt(contact_email) if contact_email else None,
        reported_issue_code=reported_issue,
        task_code=effective_task_code,
        resolved_risk=resolved_risk,
        risk_source=risk_source,
        description_enc=encrypt(body.description),
        asset_id=linked_asset.id if linked_asset else None,
        mode=getattr(body, "mode", None) if creator_id else None,
        date_started=day,
        month=day.strftime("%B %Y"),
        status="OPEN",
    )
    db.add(row)
    await db.flush()
    if getattr(body, "observation_id", None):
        obs = await db.get(LocationObservation, body.observation_id)
        if obs and obs.ticket_id is None:
            obs.ticket_id = row.id
    actor = await db.get(User, creator_id) if creator_id else None
    created_changes: dict = {
        "status": {"from": None, "to": "OPEN"},
        "task_code": {"from": None, "to": row.task_code},
        "resolved_risk": {"from": None, "to": resolved_risk},
        "risk_source": {"from": None, "to": risk_source},
    }
    if site_loc:
        created_changes["site_location"] = {"from": None, "to": site_loc}
    if linked_asset:
        created_changes["asset_id"] = {"from": None, "to": str(linked_asset.id)}
    record_ticket_event(
        db,
        ticket_id=row.id,
        event_type="created",
        actor_id=creator_id,
        actor_name=actor.full_name if actor else (reporter_name or row.requester_name),
        actor_role=actor.role if actor else "employee",
        changes=created_changes,
        at=row.created_at or now(),
    )
    await db.commit()
    await invalidate_queue_version()
    return row


async def _resolve_default_past_scope(db, body, actor: User):
    comp = await db.scalar(
        select(Company)
        .where(Company.is_active.is_(True))
        .order_by(Company.code.asc(), Company.id.asc())
    )
    if not comp:
        raise HTTPException(422, "No active company configured for past job log")

    loc_id = getattr(body, "location_id", None) or getattr(actor, "location_id", None)
    if not loc_id:
        loc = await db.scalar(
            select(Location)
            .where(Location.is_active.is_(True))
            .order_by(Location.code.asc(), Location.id.asc())
        )
        if not loc:
            raise HTTPException(422, "No active location configured for past job log")
        loc_id = loc.id

    dept_id = getattr(body, "department_id", None)
    if not dept_id:
        na_dept = await db.scalar(
            select(Department).where(
                func.upper(Department.code).in_(["NA", "N/A"]),
                Department.is_active.is_(True),
            )
        )
        if na_dept:
            dept_id = na_dept.id
        else:
            mapped = await db.scalar(
                select(LocationDepartment.department_id).where(
                    LocationDepartment.location_id == loc_id,
                    LocationDepartment.is_active.is_(True),
                )
            )
            if mapped:
                dept_id = mapped
            else:
                any_dept = await db.scalar(
                    select(Department)
                    .where(Department.is_active.is_(True))
                    .order_by(Department.code.asc(), Department.id.asc())
                )
                if not any_dept:
                    raise HTTPException(422, "No active department configured")
                dept_id = any_dept.id

    await db.execute(
        insert(LocationDepartment)
        .values(location_id=loc_id, department_id=dept_id, is_active=True)
        .on_conflict_do_nothing()
    ) if (
        await db.scalar(
            select(Department.id).where(
                Department.id == dept_id,
                func.upper(Department.code).in_(["NA", "N/A"]),
                Department.is_active.is_(True),
            )
        )
    ) else None

    await validate_scope(db, loc_id, dept_id, comp.id)
    return comp.id, loc_id, dept_id


def validate_past_job_schedule(body):
    current_utc = now()
    current_local = local(current_utc)
    today_local = current_local.date()
    if body.date_started and body.date_started > today_local:
        raise HTTPException(422, "Past job start date cannot be in the future")
    if body.date_finished and body.date_finished > today_local:
        raise HTTPException(422, "Past job finish date cannot be in the future")

    tz = ZoneInfo(settings.BUSINESS_TIMEZONE)
    eff_date_start = body.date_started or today_local
    default_start_time = (
        min(time(9, 0, 0), current_local.time().replace(microsecond=0))
        if eff_date_start >= today_local
        else time(9, 0, 0)
    )
    eff_time_start = body.time_started or default_start_time
    eff_date_finish = body.date_finished or eff_date_start
    eff_time_finish = body.time_finished or eff_time_start

    started_local = datetime.combine(eff_date_start, eff_time_start, tzinfo=tz)
    finished_local = datetime.combine(eff_date_finish, eff_time_finish, tzinfo=tz)
    if body.time_started and started_local.astimezone(UTC) > current_utc:
        raise HTTPException(422, "Past job start time cannot be in the future")
    if body.time_finished and finished_local.astimezone(UTC) > current_utc:
        raise HTTPException(422, "Past job finish time cannot be in the future")
    if finished_local < started_local:
        raise HTTPException(
            422, "Finish date and time must not be before start date and time"
        )
    return eff_date_start, eff_date_finish, started_local, finished_local


async def create_past_job_log(
    db,
    body,
    actor: User,
    *,
    creator_id: UUID | None = None,
    commit: bool = True,
) -> Ticket:
    """Record a forgotten/outside-system resolved ticket directly as CLSD without SMTP email."""
    if actor.role not in ("intern", "it", "supervisor", "admin"):
        raise HTTPException(403, "Not authorized to record past job logs")

    eff_date_start, eff_date_finish, started_local, finished_local = (
        validate_past_job_schedule(body)
    )

    raw_emp_id = (getattr(body, "employee_id", None) or "").strip() or None
    custom_raw = (getattr(body, "requester_name", None) or "").strip() or None
    custom_name = format_person_name_last_first(custom_raw) if custom_raw else None
    has_requester_id = bool(getattr(body, "requester_id", None))

    target_employee: Employee | None = None
    target_requester: Requester | None = None
    if has_requester_id:
        target_employee, target_requester = await _resolve_staff_requester(db, body)
        eff_company_id = target_requester.company_id
        eff_location_id, eff_department_id = await _resolve_ticket_scope(
            db, body, target_requester
        )
        req_display_name = custom_name or target_requester.full_name
        contact_email = (
            target_employee.email if target_employee else target_requester.email
        )
    elif raw_emp_id:
        matched_emp = await db.scalar(
            select(Employee).where(
                Employee.employee_id == raw_emp_id,
                Employee.is_active.is_(True),
            )
        )
        if matched_emp:
            await validate_scope(
                db,
                matched_emp.location_id,
                matched_emp.department_id,
                matched_emp.company_id,
            )
            target_employee = matched_emp
            target_requester = await ensure_employee_requester(db, matched_emp)
            eff_company_id = target_requester.company_id
            eff_location_id, eff_department_id = await _resolve_ticket_scope(
                db, body, target_requester
            )
            req_display_name = custom_name or target_requester.full_name
            contact_email = target_employee.email
        else:
            (
                eff_company_id,
                eff_location_id,
                eff_department_id,
            ) = await _resolve_default_past_scope(db, body, actor)
            req_display_name = custom_name or f"Employee #{raw_emp_id}"
            contact_email = None
    else:
        (
            eff_company_id,
            eff_location_id,
            eff_department_id,
        ) = await _resolve_default_past_scope(db, body, actor)
        req_display_name = custom_name or "Unspecified"
        contact_email = None

    tech_id = body.assigned_tech_id or actor.id
    if actor.role in ("intern", "it") and tech_id != actor.id:
        raise HTTPException(403, "Technicians may only record past jobs for themselves")
    tech = await db.get(User, tech_id)
    if not tech or not tech.is_active or tech.role not in ("intern", "it", "admin"):
        raise HTTPException(422, "Assigned technician not found or inactive")

    started_utc = started_local.astimezone(UTC)
    finished_utc = finished_local.astimezone(UTC)
    active_sec = int((finished_utc - started_utc).total_seconds())
    duration = Decimal(str(active_sec / 3600)).quantize(Decimal("0.0001"))

    eff_task_code = (getattr(body, "task_code", None) or "").strip()
    if not eff_task_code:
        fallback_cat = await db.scalar(
            select(TaskCategory).where(
                TaskCategory.code.in_(["NA", "SW-ASST", "PRN-TS"]),
                TaskCategory.is_active.is_(True),
            )
        ) or await db.scalar(
            select(TaskCategory)
            .where(TaskCategory.is_active.is_(True))
            .order_by(TaskCategory.code.asc())
        )
        if not fallback_cat:
            raise HTTPException(422, "No active task category configured")
        eff_task_code = fallback_cat.code

    selected_cat, parent_cat = await validate_ticket_classification(
        db,
        task_code=eff_task_code,
        subcategory_code=body.subcategory_code,
        is_public=False,
    )
    resolved_risk, risk_source = resolve_category_risk(selected_cat, parent_cat)

    site_loc = (body.site_location or "").strip() or None
    res_notes = (body.resolution_notes or "").strip() or None
    eff_mode = body.mode or "SITE"

    row = Ticket(
        ticket_code=await next_code(db, eff_date_start),
        employee_id=target_employee.id if target_employee else None,
        requester_id=target_requester.id if target_requester else None,
        creator_id=creator_id or actor.id,
        company_id=eff_company_id,
        location_id=eff_location_id,
        department_id=eff_department_id,
        site_location=site_loc,
        requester_name=req_display_name,
        requester_contact_enc=encrypt(contact_email) if contact_email else None,
        task_code=selected_cat.code,
        resolved_risk=resolved_risk,
        risk_source=risk_source,
        description_enc=encrypt((body.description or "").strip()),
        resolution_notes_enc=encrypt(res_notes) if res_notes else None,
        mode=eff_mode,
        date_started=eff_date_start,
        date_finished=eff_date_finish,
        month=eff_date_start.strftime("%B %Y"),
        started_at=started_utc,
        repair_started_at=started_utc,
        resolved_at=finished_utc,
        closed_at=finished_utc,
        active_labor_seconds=active_sec,
        elapsed_seconds=active_sec,
        duration=duration,
        status="CLSD",
        assigned_tech_id=tech.id,
        closure_reason="past_job_manual",
    )
    db.add(row)
    await db.flush()
    db.add(
        TicketTechnician(
            ticket_id=row.id,
            technician_id=tech.id,
            assigned_at=started_utc,
            is_primary=True,
        )
    )
    db.add(
        TicketWorkInterval(
            ticket_id=row.id,
            technician_id=tech.id,
            started_at=started_utc,
            ended_at=finished_utc,
        )
    )
    record_ticket_event(
        db,
        ticket_id=row.id,
        event_type="past_job_logged",
        actor_id=actor.id,
        actor_name=actor.full_name,
        actor_role=actor.role,
        changes={
            "status": {"from": None, "to": "CLSD"},
            "task_code": {"from": None, "to": row.task_code},
            "assigned_tech_id": {"from": None, "to": str(tech.id)},
            "mode": {"from": None, "to": eff_mode},
            "duration": {"from": None, "to": str(duration)},
        },
        at=now(),
    )
    if commit:
        await db.commit()
        await invalidate_queue_version()
    return row


async def get_ticket(db, ticket_id, lock=False):
    query = select(Ticket).where(Ticket.id == ticket_id)
    if lock:
        query = query.with_for_update()
    row = await db.scalar(query)
    if not row:
        raise HTTPException(404, "Ticket not found")
    return row


async def claim(db, row, user):
    if row.status != "OPEN" or row.assigned_tech_id:
        raise HTTPException(409, "Ticket already claimed or no longer open")
    row.status = "PROG"
    row.assigned_tech_id = user.id
    row.started_at = now()
    db.add(
        TicketTechnician(
            ticket_id=row.id,
            technician_id=user.id,
            assigned_at=row.started_at,
            is_primary=True,
        )
    )
    record_ticket_event(
        db,
        ticket_id=row.id,
        event_type="claimed",
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=user.role,
        changes={
            "status": {"from": "OPEN", "to": "PROG"},
            "assigned_tech_id": {"from": None, "to": str(user.id)},
        },
        at=row.started_at,
    )
    await open_work_interval(db, row.id, user.id, row.started_at)


async def open_work_interval(db, ticket_id, technician_id, at: datetime):
    existing = await db.scalar(
        select(TicketWorkInterval).where(
            TicketWorkInterval.ticket_id == ticket_id,
            TicketWorkInterval.ended_at.is_(None),
        )
    )
    if existing:
        return existing
    iv = TicketWorkInterval(
        ticket_id=ticket_id,
        technician_id=technician_id,
        started_at=at,
    )
    db.add(iv)
    return iv


async def close_open_work_interval(
    db, ticket_id, at: datetime, reason: str | None = None
) -> None:
    iv = await db.scalar(
        select(TicketWorkInterval).where(
            TicketWorkInterval.ticket_id == ticket_id,
            TicketWorkInterval.ended_at.is_(None),
        )
    )
    if iv:
        iv.ended_at = at if at >= iv.started_at else iv.started_at
        if reason is not None:
            iv.pause_reason = reason


async def compute_active_labor_seconds(db, row: Ticket) -> int:
    intervals = (
        await db.scalars(
            select(TicketWorkInterval).where(TicketWorkInterval.ticket_id == row.id)
        )
    ).all()
    if not intervals or (
        len(intervals) == 1 and not row.is_paused and intervals[0].pause_reason is None
    ):
        if row.started_at and row.resolved_at:
            return max(
                0, int(round((row.resolved_at - row.started_at).total_seconds()))
            )
        if not intervals:
            return 0
    total = 0
    for iv in intervals:
        if iv.ended_at:
            total += max(0, int(round((iv.ended_at - iv.started_at).total_seconds())))
    return total


async def close_expired_resolved_tickets(
    db, current_time: datetime | None = None
) -> int:
    cutoff = current_time or now()
    rows = (
        await db.scalars(
            select(Ticket)
            .where(
                Ticket.status == "RESL",
                Ticket.auto_close_at.is_not(None),
                Ticket.auto_close_at <= cutoff,
            )
            .with_for_update(skip_locked=True)
        )
    ).all()
    if not rows:
        return 0
    for row in rows:
        row.status = "CLSD"
        row.closure_token_hash = None
        row.closure_token_expires_at = None
        row.auto_close_at = None
        row.closure_reason = "auto_closed_1h"
        row.closed_at = cutoff
        row.updated_at = cutoff
        record_ticket_event(
            db,
            ticket_id=row.id,
            event_type="auto_closed",
            actor_id=None,
            actor_name="System",
            actor_role="system",
            changes={
                "status": {"from": "RESL", "to": "CLSD"},
                "closure_reason": {"from": None, "to": "auto_closed_1h"},
            },
            at=cutoff,
        )
    await db.commit()
    await invalidate_queue_version()
    return len(rows)


def reset_pause_reminders(row: Ticket) -> None:
    """Clear pause reminder markers so the next pause gets a fresh 30m/1h cycle."""
    row.pause_reminder_30m_sent_at = None
    row.pause_reminder_60m_sent_at = None


async def sync_technician_availability(
    db, tech_id: UUID | None, at: datetime | None = None
) -> None:
    """Keep primary technician availability in sync with started PROG tickets.

    - Switches to 'busy' when at least one assigned PROG ticket has started repair
      (including while paused, and even if previously on_leave/off_duty).
    - Switches back to 'available' when none remain.
    """
    if not tech_id:
        return
    tech = await db.get(User, tech_id)
    if not tech or not tech.is_active:
        return
    has_started_prog = bool(
        await db.scalar(
            select(Ticket.id)
            .where(
                Ticket.assigned_tech_id == tech_id,
                Ticket.status == "PROG",
                Ticket.repair_started_at.is_not(None),
            )
            .limit(1)
        )
    )
    target = "busy" if has_started_prog else "available"
    if tech.availability_status != target:
        tech.availability_status = target
        tech.availability_updated_at = at or now()


async def send_due_pause_reminders(db, current_time: datetime | None = None) -> int:
    """Send 30-min and 1-hr reminders for paused PROG tickets (assigned tech only)."""
    import logging

    from app.services import mail
    from app.services.push import send_push_to_user

    logger = logging.getLogger(__name__)
    cutoff = current_time or now()
    cutoff_30 = cutoff - timedelta(minutes=30)
    cutoff_60 = cutoff - timedelta(minutes=60)

    rows = (
        await db.scalars(
            select(Ticket)
            .where(
                Ticket.status == "PROG",
                Ticket.is_paused.is_(True),
                Ticket.paused_at.is_not(None),
                Ticket.assigned_tech_id.is_not(None),
                Ticket.paused_at <= cutoff_30,
                Ticket.pause_reminder_60m_sent_at.is_(None),
            )
            .with_for_update(skip_locked=True)
        )
    ).all()
    if not rows:
        return 0

    sent_count = 0
    notifications_to_dispatch: list[tuple[UUID, str | None, str, int]] = []
    for row in rows:
        if row.paused_at is None or row.assigned_tech_id is None:
            continue
        is_60m = row.paused_at <= cutoff_60
        if is_60m and row.pause_reminder_60m_sent_at is None:
            minutes = 60
            event_type = "pause_reminder_60m"
            row.pause_reminder_30m_sent_at = row.pause_reminder_30m_sent_at or cutoff
            row.pause_reminder_60m_sent_at = cutoff
        elif row.pause_reminder_30m_sent_at is None:
            minutes = 30
            event_type = "pause_reminder_30m"
            row.pause_reminder_30m_sent_at = cutoff
        else:
            continue

        tech = await db.get(User, row.assigned_tech_id)
        if not tech or not tech.is_active:
            continue

        record_ticket_event(
            db,
            ticket_id=row.id,
            event_type=event_type,
            actor_id=None,
            actor_name="System",
            actor_role="system",
            changes={"minutes_paused": minutes, "assigned_tech_id": str(tech.id)},
            at=cutoff,
        )
        notifications_to_dispatch.append(
            (tech.id, tech.email, row.ticket_code, minutes)
        )
        sent_count += 1

    await db.commit()

    for tech_id, email, code, minutes in notifications_to_dispatch:
        label = "1 hour" if minutes >= 60 else "30 minutes"
        if email:
            try:
                await mail.send_paused_reminder(email, code, minutes)
            except Exception:
                logger.warning("Failed sending pause reminder email for %s", code)
        try:
            await send_push_to_user(
                db,
                tech_id,
                {
                    "title": f"Tiketa {code} paused for {label}",
                    "body": "Tap to open your workbench and resume or resolve the job.",
                    "url": "/workbench",
                    "tag": f"pause-{code}-{minutes}",
                },
            )
        except Exception:
            logger.warning("Failed sending Web Push pause reminder for %s", code)
    await db.commit()
    return sent_count


def apply_reopen_reset(row: Ticket, at: datetime) -> None:
    """Clear resolution, closure, pause, and confirmation attribution on reopen."""
    row.status = "PROG"
    row.closure_token_hash = None
    row.closure_token_expires_at = None
    row.resolved_at = None
    row.date_finished = None
    row.auto_close_at = None
    row.closure_reason = None
    row.closed_at = None
    row.confirmed_by_employee_id = None
    row.confirmed_by_name = None
    row.confirmed_via_delegation_id = None
    row.is_paused = False
    row.paused_at = None
    reset_pause_reminders(row)
    row.updated_at = at


def ticket_view(row, employee_id_number: str | None = None):
    fields = (
        "id",
        "ticket_code",
        "employee_id",
        "requester_id",
        "reporter_employee_id",
        "reporter_name",
        "creator_id",
        "company_id",
        "location_id",
        "department_id",
        "site_location",
        "requester_name",
        "reported_issue_code",
        "task_code",
        "mode",
        "month",
        "date_started",
        "date_finished",
        "started_at",
        "resolved_at",
        "repair_started_at",
        "active_labor_seconds",
        "elapsed_seconds",
        "duration",
        "status",
        "assigned_tech_id",
        "created_at",
        "updated_at",
        "user_confirmed_at",
        "closed_at",
        "is_paused",
        "paused_at",
        "auto_close_at",
        "closure_reason",
        "scheduled_date",
        "visit_completed_at",
        "confirmed_by_employee_id",
        "confirmed_by_name",
        "confirmed_via_delegation_id",
        "asset_id",
        "service_cost",
        "resolved_risk",
        "risk_source",
        "risk_overridden_by_id",
        "risk_overridden_at",
    )
    result = {key: getattr(row, key, None) for key in fields}
    if result.get("closed_at") is None and row.status == "CLSD":
        result["closed_at"] = (
            row.user_confirmed_at or row.updated_at or row.auto_close_at
        )
    result["employee_id_number"] = employee_id_number
    result["description"] = decrypt(row.description_enc) if row.description_enc else ""
    result["diagnosis"] = (
        decrypt(row.diagnosis_enc) if getattr(row, "diagnosis_enc", None) else None
    )
    result["resolution_notes"] = (
        decrypt(row.resolution_notes_enc)
        if getattr(row, "resolution_notes_enc", None)
        else None
    )
    result["time_started"] = local(row.started_at).time() if row.started_at else None
    result["time_finished"] = local(row.resolved_at).time() if row.resolved_at else None
    result["transit_lag_days"] = (
        (row.date_finished - row.date_started).days + 1 - float(row.duration) / 8
        if row.date_finished is not None and row.duration is not None
        else None
    )
    active_sec = getattr(row, "active_labor_seconds", None)
    elapsed_sec = getattr(row, "elapsed_seconds", None)
    result["active_labor_minutes"] = (
        round(active_sec / 60, 2)
        if active_sec is not None
        else (round(float(row.duration) * 60, 2) if row.duration is not None else None)
    )
    result["elapsed_minutes"] = (
        round(elapsed_sec / 60, 2)
        if elapsed_sec is not None
        else (
            round((row.resolved_at - row.started_at).total_seconds() / 60, 2)
            if row.resolved_at and row.started_at
            else None
        )
    )
    return result


def delegation_is_active(
    delegation: TicketDelegation, at: datetime | None = None
) -> bool:
    check_at = at or now()
    return delegation.revoked_at is None and (
        delegation.expires_at is None or delegation.expires_at > check_at
    )


async def get_active_employee_by_number(db, employee_number: str) -> Employee | None:
    clean = employee_number.strip()
    if not clean or not clean.isdigit():
        return None
    return await db.scalar(
        select(Employee).where(
            Employee.employee_id == clean,
            Employee.is_active.is_(True),
        )
    )


async def get_active_nonemployee_by_ref(db, external_ref: str) -> Requester | None:
    clean = external_ref.strip().upper()
    if not clean or clean.isdigit():
        return None
    return await db.scalar(
        select(Requester).where(
            Requester.requester_type == "nonemployee",
            Requester.external_ref.is_not(None),
            func.upper(Requester.external_ref) == clean,
            Requester.is_active.is_(True),
        )
    )


def _check_delegation_capability(
    delegation: TicketDelegation,
    action: Literal["track", "comment", "reopen", "confirm"],
) -> None:
    if action == "track" and not (delegation.can_track or delegation.can_confirm):
        raise HTTPException(403, "Delegation does not permit ticket access")
    if action == "comment" and not delegation.can_track:
        raise HTTPException(403, "Delegation does not permit ticket conversation")
    if action in ("reopen", "confirm") and not delegation.can_confirm:
        raise HTTPException(403, "Delegation does not permit confirmation or reopening")


async def _resolve_active_delegation_for_target(
    db,
    ticket_id: UUID,
    *,
    action: Literal["track", "comment", "reopen", "confirm"],
    employee_id: UUID | None = None,
    requester_id: UUID | None = None,
) -> TicketDelegation:
    target_filter = (
        TicketDelegation.delegate_employee_id == employee_id
        if employee_id is not None
        else TicketDelegation.delegate_requester_id == requester_id
    )
    delegations = (
        await db.scalars(
            select(TicketDelegation)
            .where(TicketDelegation.ticket_id == ticket_id, target_filter)
            .order_by(TicketDelegation.created_at.desc(), TicketDelegation.id.desc())
        )
    ).all()
    active = next((d for d in delegations if delegation_is_active(d)), None)
    if not active:
        if delegations:
            raise HTTPException(
                403, "Delegated ticket access has been revoked or expired"
            )
        raise HTTPException(
            403,
            "Registered Email & Employee ID does not match the ticket requester",
        )
    _check_delegation_capability(active, action)
    return active


async def resolve_match_access(
    db,
    ticket: Ticket,
    employee_number: str,
    *,
    action: Literal["track", "comment", "reopen", "confirm"],
) -> tuple[Employee | None, TicketDelegation | None]:
    """Resolve verified employee/non-employee access as ticket owner or explicit active delegate."""
    clean = employee_number.strip()
    if not clean.isdigit():
        req = await get_active_nonemployee_by_ref(db, clean)
        if not req:
            raise HTTPException(
                403,
                "Registered Email & Employee ID does not match the ticket requester",
            )
        if ticket.requester_id and req.id == ticket.requester_id:
            return None, None
        active = await _resolve_active_delegation_for_target(
            db, ticket.id, action=action, requester_id=req.id
        )
        return None, active

    emp = await get_active_employee_by_number(db, clean)
    if not emp:
        raise HTTPException(
            403,
            "Registered Email & Employee ID does not match the ticket requester",
        )
    if ticket.employee_id and emp.id == ticket.employee_id:
        return emp, None
    if ticket.requester_id:
        linked_req = await db.get(Requester, ticket.requester_id)
        if linked_req and linked_req.employee_record_id == emp.id:
            return emp, None

    if ticket.reporter_employee_id and emp.id == ticket.reporter_employee_id:
        if action in ("track", "comment"):
            return emp, None
        raise HTTPException(
            403,
            "Only the affected employee or an authorized delegate may perform this action",
        )

    active = await _resolve_active_delegation_for_target(
        db, ticket.id, action=action, employee_id=emp.id
    )
    return emp, active


async def resolve_ticket_access_claims(
    db,
    ticket: Ticket,
    emp_claims: dict,
    *,
    action: Literal["comment", "reopen", "confirm"],
) -> tuple[Employee | None, TicketDelegation | None]:
    """Validate employee_ticket_access or employee_match claims for ticket actions."""
    claim_type = emp_claims.get("type")
    if claim_type == "employee_ticket_access":
        if action == "comment" and emp_claims.get("scope") == "ticket_closure":
            raise HTTPException(
                403, "Closure-scoped credentials cannot be used for conversation"
            )
        if emp_claims.get("sub") != str(ticket.id):
            raise HTTPException(403, "Ticket-scoped token cannot access other tickets")
        if action == "reopen":
            if not emp_claims.get("can_reopen"):
                raise HTTPException(403, "Token lacks reopening capability")
            if ticket.status == "RESL":
                if (
                    ticket.closure_token_expires_at
                    and now() > ticket.closure_token_expires_at
                ) or (
                    not ticket.closure_token_expires_at
                    and ticket.resolved_at
                    and (now() - ticket.resolved_at > timedelta(hours=1))
                ):
                    raise HTTPException(
                        410, "Verification credentials have expired (1-hour window)"
                    )
            if emp_claims.get("closure_hash") and (
                not ticket.closure_token_hash
                or not secrets.compare_digest(
                    ticket.closure_token_hash, emp_claims["closure_hash"]
                )
            ):
                raise HTTPException(
                    401,
                    "Verification credentials have been rotated; please use the newly reissued link",
                )
        if action == "confirm":
            if emp_claims.get("can_close") is not True or emp_claims.get(
                "scope"
            ) not in ("ticket_closure", "delegated_ticket_access"):
                raise HTTPException(400, "Invalid or consumed closure token")
            has_delegation = bool(emp_claims.get("delegation_id"))
            if not has_delegation:
                if not ticket.closure_token_hash or not secrets.compare_digest(
                    ticket.closure_token_hash, emp_claims.get("closure_hash") or ""
                ):
                    raise HTTPException(
                        401,
                        "Closure credentials have been rotated; please use the newly reissued link",
                    )
            elif emp_claims.get("closure_hash") and (
                not ticket.closure_token_hash
                or not secrets.compare_digest(
                    ticket.closure_token_hash, emp_claims["closure_hash"]
                )
            ):
                raise HTTPException(
                    401,
                    "Closure credentials have been rotated; please use the newly reissued link",
                )

        delegation_id_str = emp_claims.get("delegation_id")
        if delegation_id_str:
            try:
                del_uuid = UUID(str(delegation_id_str))
            except ValueError as exc:
                raise HTTPException(403, "Invalid delegation reference") from exc
            delegation = await db.get(TicketDelegation, del_uuid)
            if (
                not delegation
                or delegation.ticket_id != ticket.id
                or not delegation_is_active(delegation)
            ):
                raise HTTPException(
                    403, "Delegated ticket access has been revoked or expired"
                )
            delegate_emp: Employee | None = None
            if delegation.delegate_employee_id:
                delegate_emp = await db.get(Employee, delegation.delegate_employee_id)
                if not delegate_emp or not delegate_emp.is_active:
                    raise HTTPException(403, "Delegate employee is inactive")
            elif delegation.delegate_requester_id:
                delegate_req = await db.get(Requester, delegation.delegate_requester_id)
                if not delegate_req or not delegate_req.is_active:
                    raise HTTPException(403, "Delegate requester is inactive")
            else:
                raise HTTPException(403, "Invalid delegation target")
            _check_delegation_capability(delegation, action)
            return delegate_emp, delegation

        emp_num = (emp_claims.get("employee_id") or "").strip()
        owner_emp = (
            await get_active_employee_by_number(db, emp_num) if emp_num else None
        )
        return owner_emp, None

    if claim_type == "employee_match":
        emp, delegation = await resolve_match_access(
            db, ticket, emp_claims.get("employee_id") or "", action=action
        )
        if action == "confirm" and delegation is None:
            raise HTTPException(400, "Invalid or consumed closure token")
        return emp, delegation

    raise HTTPException(403, "Unauthorized ticket access")


async def require_delegation_manager(
    db,
    ticket: Ticket,
    staff_user: User | None,
    emp_claims: dict | None,
) -> Employee | None:
    """Allow IT, supervisor, admin, or verified requester owner (never delegates or interns) to manage delegations."""
    if staff_user:
        if staff_user.role not in ("it", "supervisor", "admin"):
            raise HTTPException(
                403,
                "Only IT staff, supervisors, administrators, or the verified requester may manage delegations",
            )
        return None

    if not emp_claims:
        raise HTTPException(401, "Authentication required to manage delegations")

    if not ticket.employee_id:
        raise HTTPException(
            403, "Staff authorization required to manage delegations for this ticket"
        )

    owner_emp = await db.get(Employee, ticket.employee_id)
    if not owner_emp or not owner_emp.is_active:
        raise HTTPException(403, "Ticket requester is inactive")

    claim_type = emp_claims.get("type")
    if claim_type == "employee_match":
        if emp_claims.get("employee_id") == owner_emp.employee_id:
            return owner_emp
    elif claim_type == "employee_ticket_access":
        if (
            emp_claims.get("sub") == str(ticket.id)
            and not emp_claims.get("delegation_id")
            and emp_claims.get("scope") != "ticket_closure"
            and emp_claims.get("employee_id") == owner_emp.employee_id
        ):
            return owner_emp

    raise HTTPException(403, "Not authorized to manage delegations for this ticket")


async def resolve_delegation_actor_name(
    db,
    delegation: TicketDelegation | None,
    actor_emp: Employee | None,
    fallback: str,
) -> str:
    if actor_emp:
        return actor_emp.full_name
    if delegation and delegation.delegate_requester_id:
        delegate_req = await db.get(Requester, delegation.delegate_requester_id)
        if delegate_req:
            return delegate_req.full_name
    return fallback


def build_delegation_out(
    delegation: TicketDelegation,
    delegate_emp: Employee | None,
    delegate_req: Requester | None = None,
) -> dict:
    is_nonemployee = delegation.delegate_requester_id is not None and not delegate_emp
    name = (
        delegate_emp.full_name
        if delegate_emp
        else (delegate_req.full_name if delegate_req else None)
    )
    return {
        "id": delegation.id,
        "ticket_id": delegation.ticket_id,
        "requester_id": delegation.requester_id,
        "delegate_employee_id": delegation.delegate_employee_id,
        "delegate_employee_number": delegate_emp.employee_id if delegate_emp else None,
        "delegate_requester_id": delegation.delegate_requester_id,
        "delegate_external_ref": delegate_req.external_ref if delegate_req else None,
        "delegate_type": "nonemployee" if is_nonemployee else "employee",
        "delegate_name": name,
        "can_track": delegation.can_track,
        "can_confirm": delegation.can_confirm,
        "expires_at": delegation.expires_at,
        "revoked_at": delegation.revoked_at,
        "granted_by_user_id": delegation.granted_by_user_id,
        "granted_by_employee_id": delegation.granted_by_employee_id,
        "created_at": delegation.created_at,
    }
