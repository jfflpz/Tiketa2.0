from datetime import date
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import and_, func, or_, select

from app.api.deps import DB, CurrentUser, SupervisorOrAdmin
from app.core.cache import invalidate_queue_version
from app.core.permissions import DEFAULT_STAFF_TITLES
from app.core.security import encrypt
from app.models import (
    Company,
    Department,
    Employee,
    Location,
    LocationDepartment,
    Requester,
    RescheduleRequest,
    TaskCategory,
    TechnicianSchedule,
    Ticket,
    TicketComment,
    TicketTechnician,
    User,
    UserProfilePhoto,
)
from app.schemas import (
    BranchScheduleCreate,
    BranchScheduleOut,
    BranchScheduleUpdate,
    CalendarAssignmentOut,
    CalendarResponse,
    RescheduleActionOut,
    RescheduleDecisionInput,
    RescheduleRequestCreate,
    RescheduleRequestOut,
    StaffAvailabilityOut,
    VisitCompleteOut,
)
from app.services.assets import validate_ticket_asset
from app.services.categories import (
    resolve_category_risk,
    validate_ticket_classification,
)
from app.services.directory import find_employee
from app.services.tickets import (
    ensure_employee_requester,
    get_ticket,
    local,
    next_code,
    now,
    open_work_interval,
    record_ticket_event,
)

router = APIRouter(prefix="/calendar", tags=["Calendar"])


def _is_pool_account(user: User) -> bool:
    return (
        user.username.strip().lower() == "unassigned_it"
        or user.full_name.strip().lower() == "general it pool"
    )


def _ensure_not_past_date(target_date: date, label: str = "Scheduled date") -> None:
    today_local = local(now()).date()
    if target_date < today_local:
        raise HTTPException(
            422, f"{label} cannot be in the past (before {today_local.isoformat()})"
        )


async def _build_reschedule_out(
    db, req: RescheduleRequest, ticket_code: str
) -> RescheduleRequestOut:
    ids = {req.requester_id, req.assignee_id}
    if req.decision_by_id:
        ids.add(req.decision_by_id)
    users = (await db.scalars(select(User).where(User.id.in_(ids)))).all()
    names = {u.id: u.full_name for u in users}
    return RescheduleRequestOut(
        id=req.id,
        ticket_id=req.ticket_id,
        ticket_code=ticket_code,
        requester_id=req.requester_id,
        requester_name=names.get(req.requester_id, ""),
        assignee_id=req.assignee_id,
        assignee_name=names.get(req.assignee_id, ""),
        original_date=req.original_date,
        proposed_date=req.proposed_date,
        reason=req.reason,
        status=req.status,  # type: ignore
        decision_by_id=req.decision_by_id,
        decision_by_name=names.get(req.decision_by_id) if req.decision_by_id else None,
        decision_at=req.decision_at,
        decision_note=req.decision_note,
        created_at=req.created_at,
    )


async def _get_photo_map(db, user_ids: set[UUID]) -> dict[UUID, str]:
    if not user_ids:
        return {}
    rows = (
        await db.execute(
            select(UserProfilePhoto.user_id, UserProfilePhoto.updated_at).where(
                UserProfilePhoto.user_id.in_(user_ids)
            )
        )
    ).all()
    return {
        row.user_id: f"/api/v1/users/{row.user_id}/photo?v={int(row.updated_at.timestamp())}"
        for row in rows
    }


async def _build_schedule_out(
    db,
    sched: TechnicianSchedule,
    staff_map: dict[UUID, User] | None = None,
    loc_map: dict[UUID, str] | None = None,
    photo_map: dict[UUID, str] | None = None,
    ticket_map: dict[UUID, Ticket] | None = None,
    task_map: dict[str, str] | None = None,
) -> BranchScheduleOut:
    tech = staff_map.get(sched.technician_id) if staff_map else None
    if not tech:
        tech = await db.get(User, sched.technician_id)
    creator = (
        staff_map.get(sched.created_by_id)
        if (staff_map and sched.created_by_id)
        else None
    )
    if not creator and sched.created_by_id:
        creator = await db.get(User, sched.created_by_id)

    loc_name = loc_map.get(sched.location_id) if loc_map else None
    if loc_name is None:
        loc = await db.get(Location, sched.location_id)
        loc_name = loc.name if loc else None

    if photo_map is None:
        photo_map = await _get_photo_map(db, {sched.technician_id})

    linked_ticket: Ticket | None = None
    if sched.ticket_id:
        linked_ticket = ticket_map.get(sched.ticket_id) if ticket_map else None
        if not linked_ticket:
            linked_ticket = await db.get(Ticket, sched.ticket_id)

    linked_task_name = None
    if linked_ticket:
        if task_map:
            linked_task_name = task_map.get(linked_ticket.task_code)
        if not linked_task_name:
            cat = await db.get(TaskCategory, linked_ticket.task_code)
            linked_task_name = cat.name if cat else linked_ticket.task_code

    return BranchScheduleOut(
        id=sched.id,
        technician_id=sched.technician_id,
        technician_name=tech.full_name if tech else "",
        technician_avatar=photo_map.get(sched.technician_id),
        technician_staff_title=(
            tech.staff_title or DEFAULT_STAFF_TITLES.get(tech.role, "IT Staff")
            if tech
            else None
        ),
        technician_availability_status=(
            tech.availability_status if tech else "available"
        ),  # type: ignore
        location_id=sched.location_id,
        location_name=loc_name,
        scheduled_date=sched.scheduled_date,
        visit_type=sched.visit_type,
        notes=sched.notes,
        status=sched.status,  # type: ignore
        ticket_id=linked_ticket.id if linked_ticket else None,
        ticket_code=linked_ticket.ticket_code if linked_ticket else None,
        task_code=linked_ticket.task_code if linked_ticket else None,
        task_name=linked_task_name,
        mode=linked_ticket.mode if linked_ticket else None,  # type: ignore
        created_by_id=sched.created_by_id,
        created_by_name=creator.full_name if creator else None,
        created_at=sched.created_at,
    )


@router.get("", response_model=CalendarResponse)
async def get_calendar(
    db: DB,
    user: CurrentUser,
    date_from: date = Query(...),
    date_to: date = Query(...),
    include_undated: bool = False,
):
    if date_to < date_from or (date_to - date_from).days > 93:
        raise HTTPException(422, "Calendar date range must be between 1 and 94 days")

    staff_rows = (
        await db.scalars(
            select(User).where(User.is_active.is_(True)).order_by(User.full_name)
        )
    ).all()
    staff_map = {u.id: u for u in staff_rows}
    loc_map = {loc.id: loc.name for loc in (await db.scalars(select(Location))).all()}
    dept_map = {d.id: d.name for d in (await db.scalars(select(Department))).all()}
    comp_map = {c.id: c.name for c in (await db.scalars(select(Company))).all()}
    task_map = {
        cat.code: cat.name for cat in (await db.scalars(select(TaskCategory))).all()
    }

    schedule_rows = (
        await db.scalars(
            select(TechnicianSchedule)
            .where(
                TechnicianSchedule.scheduled_date.between(date_from, date_to),
                TechnicianSchedule.status != "cancelled",
            )
            .order_by(
                TechnicianSchedule.scheduled_date.asc(),
                TechnicianSchedule.created_at.asc(),
            )
        )
    ).all()

    user_ids_for_photos = {u.id for u in staff_rows} | {
        s.technician_id for s in schedule_rows
    }

    undated_count = (
        await db.scalar(
            select(func.count())
            .select_from(Ticket)
            .where(
                Ticket.assigned_tech_id.is_not(None),
                Ticket.status.in_(["OPEN", "PROG", "RESL"]),
                Ticket.scheduled_date.is_(None),
            )
        )
        or 0
    )

    closed_fallback_date = func.coalesce(Ticket.date_finished, Ticket.date_started)
    in_range_filter = or_(
        Ticket.scheduled_date.between(date_from, date_to),
        and_(
            Ticket.status == "CLSD",
            Ticket.scheduled_date.is_(None),
            closed_fallback_date.between(date_from, date_to),
        ),
    )
    date_filter = in_range_filter
    if include_undated:
        date_filter = or_(date_filter, Ticket.scheduled_date.is_(None))

    tickets = (
        await db.scalars(
            select(Ticket)
            .where(
                Ticket.assigned_tech_id.is_not(None),
                Ticket.status.in_(["OPEN", "PROG", "RESL", "CLSD"]),
                date_filter,
            )
            .order_by(
                Ticket.scheduled_date.asc().nulls_last(), Ticket.ticket_code.asc()
            )
        )
    ).all()

    ticket_map: dict[UUID, Ticket] = {t.id: t for t in tickets}
    missing_sched_ticket_ids = {
        s.ticket_id
        for s in schedule_rows
        if s.ticket_id and s.ticket_id not in ticket_map
    }
    if missing_sched_ticket_ids:
        extra_tickets = (
            await db.scalars(
                select(Ticket).where(Ticket.id.in_(missing_sched_ticket_ids))
            )
        ).all()
        for et in extra_tickets:
            ticket_map[et.id] = et

    ticket_ids = [t.id for t in tickets]
    pending_map: dict[UUID, RescheduleRequest] = {}
    if ticket_ids:
        pending_rows = (
            await db.scalars(
                select(RescheduleRequest).where(
                    RescheduleRequest.ticket_id.in_(ticket_ids),
                    RescheduleRequest.status == "pending",
                )
            )
        ).all()
        pending_map = {r.ticket_id: r for r in pending_rows}

    photo_ids = user_ids_for_photos | {
        t.assigned_tech_id for t in tickets if t.assigned_tech_id
    }
    missing_user_ids = (
        photo_ids | {s.created_by_id for s in schedule_rows if s.created_by_id}
    ) - set(staff_map)
    if missing_user_ids:
        extra_users = (
            await db.scalars(select(User).where(User.id.in_(missing_user_ids)))
        ).all()
        for eu in extra_users:
            staff_map[eu.id] = eu
    photo_map = await _get_photo_map(db, photo_ids)

    assignments = []
    for t in tickets:
        assignee = staff_map.get(t.assigned_tech_id) if t.assigned_tech_id else None
        if not assignee:
            assignee = (
                await db.get(User, t.assigned_tech_id) if t.assigned_tech_id else None
            )
        pending = pending_map.get(t.id)
        effective_date = t.scheduled_date or (
            (t.date_finished or t.date_started) if t.status == "CLSD" else None
        )
        assignments.append(
            CalendarAssignmentOut(
                ticket_id=t.id,
                ticket_code=t.ticket_code,
                status=t.status,
                scheduled_date=effective_date,
                visit_completed_at=t.visit_completed_at,
                assignee_id=t.assigned_tech_id,  # type: ignore
                assignee_name=assignee.full_name if assignee else "",
                assignee_avatar=photo_map.get(t.assigned_tech_id)
                if t.assigned_tech_id
                else None,
                assignee_staff_title=(
                    assignee.staff_title
                    or DEFAULT_STAFF_TITLES.get(assignee.role, "IT Staff")
                    if assignee
                    else None
                ),
                assignee_availability_status=(
                    assignee.availability_status if assignee else "available"
                ),  # type: ignore
                location_id=t.location_id,
                location_name=loc_map.get(t.location_id),
                department_name=dept_map.get(t.department_id),
                company_name=comp_map.get(t.company_id),
                requestor_name=t.requester_name,
                task_code=t.task_code,
                task_name=task_map.get(t.task_code, t.task_code),
                mode=t.mode,  # type: ignore
                resolved_risk=t.resolved_risk,  # type: ignore
                date_started=t.date_started,
                date_finished=t.date_finished,
                duration=float(t.duration) if t.duration is not None else None,
                pending_reschedule_id=pending.id if pending else None,
                pending_proposed_date=pending.proposed_date if pending else None,
            )
        )

    staff_out = [
        StaffAvailabilityOut(
            id=u.id,
            full_name=u.full_name,
            role=u.role,
            staff_title=u.staff_title or DEFAULT_STAFF_TITLES.get(u.role, "IT Staff"),
            location_id=u.location_id,
            availability_status=u.availability_status,  # type: ignore
            availability_note=u.availability_note,
            availability_updated_at=u.availability_updated_at,
            availability_updated_by_id=u.availability_updated_by_id,
            availability_updated_by_name=(
                staff_map[u.availability_updated_by_id].full_name
                if u.availability_updated_by_id in staff_map
                else None
            ),
            avatar_url=photo_map.get(u.id),
        )
        for u in staff_rows
        if not _is_pool_account(u)
    ]

    schedules_out = [
        await _build_schedule_out(
            db,
            s,
            staff_map=staff_map,
            loc_map=loc_map,
            photo_map=photo_map,
            ticket_map=ticket_map,
            task_map=task_map,
        )
        for s in schedule_rows
    ]

    return CalendarResponse(
        date_from=date_from,
        date_to=date_to,
        undated_count=undated_count,
        assignments=assignments,
        staff=staff_out,
        schedules=schedules_out,
    )


@router.post("/schedules", response_model=BranchScheduleOut, status_code=201)
async def create_branch_schedule(
    body: BranchScheduleCreate,
    db: DB,
    user: SupervisorOrAdmin,
):
    _ensure_not_past_date(body.scheduled_date, "Scheduled date")
    tech = await db.get(User, body.technician_id)
    if not tech or not tech.is_active:
        raise HTTPException(404, "Assigned technician not found or inactive")
    if tech.role not in ("it", "intern", "admin") or _is_pool_account(tech):
        raise HTTPException(
            422,
            "Assigned technician must be an active IT, intern, or admin person (not General IT Pool)",
        )
    loc = await db.get(Location, body.location_id)
    if not loc:
        raise HTTPException(404, "Target branch location not found")

    action_time = now()
    reason_text = (body.description or "").strip() or (body.notes or "").strip()
    if not reason_text:
        reason_text = f"Scheduled {body.visit_type.strip()} at {loc.name}"
    if len(reason_text) < 10:
        reason_text = f"{reason_text} — scheduled site visit at {loc.name}"

    linked_ticket_id: UUID | None = None
    if body.create_ticket:
        target_employee: Employee | None = None
        target_requester: Requester | None = None
        reporter_emp_id: UUID | None = None
        reporter_name: str | None = None

        if body.requester_id:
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

        if body.reporter_employee_id:
            rep = await find_employee(db, body.reporter_employee_id)
            reporter_emp_id = rep.id
            reporter_name = rep.full_name

        # Determine valid (location_id, department_id) satisfying ForeignKeyConstraint
        ticket_loc_id = body.location_id
        ticket_comp_id = body.company_id or (
            target_requester.company_id if target_requester else None
        )
        if not ticket_comp_id:
            comp = await db.scalar(
                select(Company).where(Company.is_active.is_(True)).limit(1)
            )
            if not comp:
                comp = await db.scalar(select(Company).limit(1))
            if not comp:
                raise HTTPException(
                    422, "No active company configured for ticket intake"
                )
            ticket_comp_id = comp.id

        ticket_dept_id = body.department_id or (
            target_requester.department_id
            if target_requester and target_requester.location_id == ticket_loc_id
            else None
        )
        if ticket_dept_id:
            ld_exists = await db.scalar(
                select(LocationDepartment).where(
                    LocationDepartment.location_id == ticket_loc_id,
                    LocationDepartment.department_id == ticket_dept_id,
                )
            )
            if not ld_exists:
                if body.department_id:
                    raise HTTPException(
                        422,
                        "Selected department is not linked to the chosen branch/terminal hub",
                    )
                ticket_dept_id = None

        if not ticket_dept_id:
            ld = await db.scalar(
                select(LocationDepartment)
                .where(LocationDepartment.location_id == ticket_loc_id)
                .limit(1)
            )
            if ld:
                ticket_dept_id = ld.department_id
            else:
                # Auto-link IT or first active department if branch has no mappings yet
                dept = await db.scalar(
                    select(Department).where(Department.is_active.is_(True)).limit(1)
                )
                if not dept:
                    raise HTTPException(
                        422,
                        "No department mapped to this branch; map a department in Locations first",
                    )
                db.add(
                    LocationDepartment(location_id=ticket_loc_id, department_id=dept.id)
                )
                await db.flush()
                ticket_dept_id = dept.id

        selected_cat, parent_cat = await validate_ticket_classification(
            db,
            task_code=body.task_code,
            subcategory_code=body.subcategory_code,
            is_public=False,
        )
        effective_task_code = selected_cat.code
        resolved_risk, risk_source = resolve_category_risk(selected_cat, parent_cat)

        linked_asset = None
        if body.asset_id:
            linked_asset = await validate_ticket_asset(
                db, body.asset_id, company_id=ticket_comp_id
            )

        contact_email = (
            target_employee.email
            if target_employee
            else (target_requester.email if target_requester else None)
        )
        effective_req_name = (
            (target_requester.full_name if target_requester else None)
            or (body.requester_name.strip() if body.requester_name else None)
            or f"{loc.name} Visit"
        )
        today_local = local(action_time).date()
        ticket_row = Ticket(
            ticket_code=await next_code(db, today_local),
            employee_id=target_employee.id if target_employee else None,
            requester_id=target_requester.id if target_requester else None,
            reporter_employee_id=reporter_emp_id,
            reporter_name=reporter_name,
            creator_id=user.id,
            company_id=ticket_comp_id,
            location_id=ticket_loc_id,
            department_id=ticket_dept_id,
            requester_name=effective_req_name,
            requester_contact_enc=encrypt(contact_email) if contact_email else None,
            task_code=effective_task_code,
            resolved_risk=resolved_risk,
            risk_source=risk_source,
            description_enc=encrypt(reason_text),
            asset_id=linked_asset.id if linked_asset else None,
            mode=body.mode,
            date_started=today_local,
            month=today_local.strftime("%B %Y"),
            started_at=action_time,
            scheduled_date=body.scheduled_date,
            status="PROG",
            assigned_tech_id=tech.id,
        )
        db.add(ticket_row)
        await db.flush()

        db.add(
            TicketTechnician(
                ticket_id=ticket_row.id,
                technician_id=tech.id,
                assigned_at=action_time,
                is_primary=True,
            )
        )
        await open_work_interval(db, ticket_row.id, tech.id, action_time)

        record_ticket_event(
            db,
            ticket_id=ticket_row.id,
            event_type="created",
            actor_id=user.id,
            actor_name=user.full_name,
            actor_role=user.role,
            changes={
                "status": {"from": None, "to": "PROG"},
                "task_code": {"from": None, "to": ticket_row.task_code},
                "assigned_tech_id": {"from": None, "to": str(tech.id)},
                "scheduled_date": {"from": None, "to": str(body.scheduled_date)},
                "resolved_risk": {"from": None, "to": resolved_risk},
                "risk_source": {"from": None, "to": risk_source},
            },
            at=action_time,
        )
        linked_ticket_id = ticket_row.id

    sched_notes = (body.notes or "").strip() or (
        reason_text[:500] if body.description else None
    )
    sched = TechnicianSchedule(
        technician_id=body.technician_id,
        location_id=body.location_id,
        ticket_id=linked_ticket_id,
        scheduled_date=body.scheduled_date,
        visit_type=body.visit_type.strip(),
        notes=sched_notes or None,
        status="scheduled",
        created_by_id=user.id,
    )
    db.add(sched)
    await db.commit()
    await invalidate_queue_version()
    await db.refresh(sched)
    return await _build_schedule_out(db, sched)


@router.patch("/schedules/{schedule_id}", response_model=BranchScheduleOut)
async def update_branch_schedule(
    schedule_id: UUID,
    body: BranchScheduleUpdate,
    db: DB,
    user: CurrentUser,
):
    sched = await db.scalar(
        select(TechnicianSchedule)
        .where(TechnicianSchedule.id == schedule_id)
        .with_for_update()
    )
    if not sched:
        raise HTTPException(404, "Schedule not found")

    is_lead = user.role in ("admin", "supervisor")
    if not is_lead and sched.technician_id != user.id:
        raise HTTPException(
            403, "Not authorized to modify another technician's schedule"
        )
    if not is_lead and (
        body.technician_id is not None
        or body.location_id is not None
        or body.scheduled_date is not None
        or body.visit_type is not None
    ):
        raise HTTPException(
            403, "Only supervisors or admins can reassign technician, branch, or date"
        )

    linked_ticket = await db.get(Ticket, sched.ticket_id) if sched.ticket_id else None
    active_linked = (
        linked_ticket
        if (linked_ticket and linked_ticket.status in ("OPEN", "PROG"))
        else None
    )

    if body.technician_id is not None:
        tech = await db.get(User, body.technician_id)
        if not tech or not tech.is_active:
            raise HTTPException(404, "Assigned technician not found or inactive")
        if tech.role not in ("it", "intern", "admin") or _is_pool_account(tech):
            raise HTTPException(
                422,
                "Assigned technician must be an active IT, intern, or admin person (not General IT Pool)",
            )
        prev_tech_id = sched.technician_id
        sched.technician_id = body.technician_id
        if active_linked and prev_tech_id != body.technician_id:
            action_time = now()
            active_linked.assigned_tech_id = body.technician_id
            active_linked.updated_at = action_time
            tech_rows = (
                await db.scalars(
                    select(TicketTechnician).where(
                        TicketTechnician.ticket_id == active_linked.id
                    )
                )
            ).all()
            found_assoc = None
            for assoc in tech_rows:
                assoc.is_primary = assoc.technician_id == body.technician_id
                if assoc.technician_id == body.technician_id:
                    found_assoc = assoc
                    assoc.assigned_at = action_time
            if not found_assoc:
                db.add(
                    TicketTechnician(
                        ticket_id=active_linked.id,
                        technician_id=body.technician_id,
                        assigned_at=action_time,
                        is_primary=True,
                    )
                )
    if body.location_id is not None:
        loc = await db.get(Location, body.location_id)
        if not loc:
            raise HTTPException(404, "Target branch location not found")
        sched.location_id = body.location_id
        if active_linked:
            active_linked.location_id = body.location_id
            active_linked.updated_at = now()
    if body.scheduled_date is not None:
        date_changed = body.scheduled_date != sched.scheduled_date
        if date_changed:
            _ensure_not_past_date(body.scheduled_date, "Scheduled date")
            if sched.status == "completed" and body.status is None:
                sched.status = "scheduled"
        sched.scheduled_date = body.scheduled_date
        if active_linked:
            active_linked.scheduled_date = body.scheduled_date
            if date_changed:
                active_linked.visit_completed_at = None
            active_linked.updated_at = now()
    if body.visit_type is not None:
        sched.visit_type = body.visit_type.strip()
    if body.notes is not None:
        sched.notes = body.notes.strip() if body.notes.strip() else None
    if body.status is not None:
        sched.status = body.status

    await db.commit()
    if sched.ticket_id:
        await invalidate_queue_version()
    await db.refresh(sched)
    return await _build_schedule_out(db, sched)


@router.delete("/schedules/{schedule_id}")
async def delete_branch_schedule(
    schedule_id: UUID,
    db: DB,
    user: SupervisorOrAdmin,
):
    sched = await db.get(TechnicianSchedule, schedule_id, with_for_update=True)
    if not sched:
        raise HTTPException(404, "Schedule not found")
    linked_ticket_id = sched.ticket_id
    if linked_ticket_id:
        ticket = await db.get(Ticket, linked_ticket_id, with_for_update=True)
        if ticket:
            if ticket.status in ("RESL", "CLSD"):
                raise HTTPException(
                    409,
                    "Cannot delete schedule after its linked dispatch ticket is resolved or closed",
                )
            has_comments = await db.scalar(
                select(TicketComment.id)
                .where(TicketComment.ticket_id == ticket.id)
                .limit(1)
            )
            if (
                has_comments
                or ticket.diagnosis_enc
                or ticket.resolution_notes_enc
                or ticket.is_paused
                or (ticket.active_labor_seconds or 0) > 0
            ):
                raise HTTPException(
                    409,
                    "Cannot delete schedule after technician work or comments have been logged",
                )
            await db.delete(sched)
            await db.flush()
            await db.delete(ticket)
            await db.commit()
            await invalidate_queue_version()
            return {
                "ok": True,
                "id": str(schedule_id),
                "deleted_ticket_id": str(linked_ticket_id),
            }
    await db.delete(sched)
    await db.commit()
    return {"ok": True, "id": str(schedule_id)}


@router.post("/assignments/{ticket_id}/reschedule", response_model=RescheduleActionOut)
async def reschedule_assignment(
    ticket_id: UUID,
    body: RescheduleRequestCreate,
    db: DB,
    user: CurrentUser,
):
    ticket = await get_ticket(db, ticket_id, lock=True)
    if ticket.status in ("RESL", "CLSD"):
        raise HTTPException(409, "Cannot reschedule resolved or closed tickets")
    if not ticket.assigned_tech_id:
        raise HTTPException(409, "Unassigned tickets cannot be rescheduled")
    is_initial_schedule = ticket.scheduled_date is None
    is_lead = user.role in ("admin", "supervisor")
    if ticket.assigned_tech_id != user.id and not is_lead:
        raise HTTPException(403, "You can only reschedule your own assigned work")
    if ticket.scheduled_date == body.proposed_date:
        raise HTTPException(409, "Proposed date matches the current scheduled date")
    _ensure_not_past_date(body.proposed_date, "Proposed reschedule date")

    reason = body.reason.strip() if body.reason else None
    action_time = now()

    if is_initial_schedule or is_lead:
        prev_date = ticket.scheduled_date
        ticket.scheduled_date = body.proposed_date
        ticket.visit_completed_at = None
        ticket.updated_at = action_time
        linked_scheds = (
            await db.scalars(
                select(TechnicianSchedule).where(
                    TechnicianSchedule.ticket_id == ticket.id,
                    TechnicianSchedule.status.in_(["scheduled", "completed"]),
                )
            )
        ).all()
        for sched in linked_scheds:
            sched.scheduled_date = body.proposed_date
            sched.status = "scheduled"
        changes_payload: dict = {
            "scheduled_date": {
                "from": str(prev_date) if prev_date else None,
                "to": str(body.proposed_date),
            }
        }
        if reason:
            changes_payload["reason"] = reason
        record_ticket_event(
            db,
            ticket_id=ticket.id,
            event_type="visit_scheduled" if is_initial_schedule else "rescheduled",
            actor_id=user.id,
            actor_name=user.full_name,
            actor_role=user.role,
            changes=changes_payload,
            at=action_time,
        )
        await db.commit()
        await invalidate_queue_version()
        return RescheduleActionOut(
            mode="applied",
            ticket_id=ticket.id,
            scheduled_date=ticket.scheduled_date,
            request=None,
        )

    existing = await db.scalar(
        select(RescheduleRequest).where(
            RescheduleRequest.ticket_id == ticket.id,
            RescheduleRequest.status == "pending",
        )
    )
    if existing:
        raise HTTPException(
            409, "A pending reschedule request already exists for this assignment"
        )

    req = RescheduleRequest(
        ticket_id=ticket.id,
        requester_id=user.id,
        assignee_id=ticket.assigned_tech_id,
        original_date=ticket.scheduled_date,
        proposed_date=body.proposed_date,
        reason=reason,
        status="pending",
        created_at=action_time,
    )
    db.add(req)
    await db.commit()
    await db.refresh(req)
    return RescheduleActionOut(
        mode="pending",
        ticket_id=ticket.id,
        scheduled_date=ticket.scheduled_date,
        request=await _build_reschedule_out(db, req, ticket.ticket_code),
    )


@router.get("/reschedule-requests", response_model=list[RescheduleRequestOut])
async def list_reschedule_requests(
    db: DB,
    user: CurrentUser,
    status: Literal["pending", "approved", "rejected", "cancelled"] | None = None,
):
    query = select(RescheduleRequest).order_by(RescheduleRequest.created_at.desc())
    if status:
        query = query.where(RescheduleRequest.status == status)
    if user.role not in ("admin", "supervisor"):
        query = query.where(
            or_(
                RescheduleRequest.requester_id == user.id,
                RescheduleRequest.assignee_id == user.id,
            )
        )
    rows = (await db.scalars(query)).all()
    if not rows:
        return []
    ticket_ids = {r.ticket_id for r in rows}
    tickets = (await db.scalars(select(Ticket).where(Ticket.id.in_(ticket_ids)))).all()
    code_map = {t.id: t.ticket_code for t in tickets}
    return [
        await _build_reschedule_out(db, r, code_map.get(r.ticket_id, "")) for r in rows
    ]


@router.post(
    "/reschedule-requests/{request_id}/decision", response_model=RescheduleRequestOut
)
async def decide_reschedule_request(
    request_id: UUID,
    body: RescheduleDecisionInput,
    db: DB,
    user: SupervisorOrAdmin,
):
    req = await db.scalar(
        select(RescheduleRequest)
        .where(RescheduleRequest.id == request_id)
        .with_for_update()
    )
    if not req:
        raise HTTPException(404, "Reschedule request not found")
    if req.status != "pending":
        raise HTTPException(409, f"Reschedule request already {req.status}")

    ticket = await get_ticket(db, req.ticket_id, lock=True)
    decision_time = now()
    note = body.note.strip() if body.note else None

    if body.decision == "reject":
        req.status = "rejected"
        req.decision_by_id = user.id
        req.decision_at = decision_time
        req.decision_note = note
        await db.commit()
        await db.refresh(req)
        return await _build_reschedule_out(db, req, ticket.ticket_code)

    if ticket.status in ("RESL", "CLSD"):
        raise HTTPException(
            409, "Cannot approve reschedule for resolved or closed ticket"
        )
    if ticket.assigned_tech_id != req.assignee_id:
        raise HTTPException(
            409, "Ticket assignment changed since reschedule request was submitted"
        )
    if ticket.scheduled_date != req.original_date:
        raise HTTPException(
            409, "Ticket schedule changed since reschedule request was submitted"
        )

    ticket.scheduled_date = req.proposed_date
    ticket.visit_completed_at = None
    ticket.updated_at = decision_time
    linked_scheds = (
        await db.scalars(
            select(TechnicianSchedule).where(
                TechnicianSchedule.ticket_id == ticket.id,
                TechnicianSchedule.status.in_(["scheduled", "completed"]),
            )
        )
    ).all()
    for sched in linked_scheds:
        sched.scheduled_date = req.proposed_date
        sched.status = "scheduled"
    req.status = "approved"
    req.decision_by_id = user.id
    req.decision_at = decision_time
    req.decision_note = note
    record_ticket_event(
        db,
        ticket_id=ticket.id,
        event_type="rescheduled",
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=user.role,
        changes={
            "scheduled_date": {
                "from": str(req.original_date) if req.original_date else None,
                "to": str(req.proposed_date),
            },
            "requested_by_id": str(req.requester_id),
            "reschedule_request_id": str(req.id),
        },
        at=decision_time,
    )
    await db.commit()
    await invalidate_queue_version()
    await db.refresh(req)
    return await _build_reschedule_out(db, req, ticket.ticket_code)


@router.post(
    "/assignments/{ticket_id}/visit-complete",
    response_model=VisitCompleteOut,
)
async def mark_assignment_visit_complete(
    ticket_id: UUID,
    db: DB,
    user: CurrentUser,
):
    ticket = await get_ticket(db, ticket_id, lock=True)
    if ticket.status in ("RESL", "CLSD"):
        raise HTTPException(
            409, "Resolved or closed tickets already finished their visit"
        )
    if not ticket.assigned_tech_id:
        raise HTTPException(409, "Unassigned tickets cannot mark a site visit complete")
    if ticket.scheduled_date is None:
        raise HTTPException(409, "Set a Planned Visit Date before marking visited")
    is_lead = user.role in ("admin", "supervisor")
    if ticket.assigned_tech_id != user.id and not is_lead:
        raise HTTPException(
            403, "Only the assigned technician, supervisor, or admin can mark visited"
        )

    if ticket.visit_completed_at is not None:
        return VisitCompleteOut(
            ticket_id=ticket.id,
            visit_completed_at=ticket.visit_completed_at,
        )

    action_time = now()
    ticket.visit_completed_at = action_time
    ticket.updated_at = action_time

    linked_scheds = (
        await db.scalars(
            select(TechnicianSchedule).where(
                TechnicianSchedule.ticket_id == ticket.id,
                TechnicianSchedule.status == "scheduled",
            )
        )
    ).all()
    for sched in linked_scheds:
        sched.status = "completed"

    record_ticket_event(
        db,
        ticket_id=ticket.id,
        event_type="site_visited",
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=user.role,
        changes={
            "scheduled_date": str(ticket.scheduled_date),
            "visit_completed_at": action_time.isoformat(),
        },
        at=action_time,
    )
    await db.commit()
    await invalidate_queue_version()
    return VisitCompleteOut(
        ticket_id=ticket.id,
        visit_completed_at=action_time,
    )
