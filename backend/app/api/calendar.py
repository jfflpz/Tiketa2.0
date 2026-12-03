from datetime import date
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import func, or_, select

from app.api.deps import DB, CurrentUser, SupervisorOrAdmin
from app.core.cache import invalidate_queue_version
from app.core.permissions import DEFAULT_STAFF_TITLES
from app.models import Location, RescheduleRequest, Ticket, User
from app.schemas import (
    CalendarAssignmentOut,
    CalendarResponse,
    RescheduleActionOut,
    RescheduleDecisionInput,
    RescheduleRequestCreate,
    RescheduleRequestOut,
    StaffAvailabilityOut,
)
from app.services.tickets import get_ticket, now, record_ticket_event

router = APIRouter(prefix="/calendar", tags=["Calendar"])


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

    date_filter = Ticket.scheduled_date.between(date_from, date_to)
    if include_undated:
        date_filter = or_(date_filter, Ticket.scheduled_date.is_(None))

    tickets = (
        await db.scalars(
            select(Ticket)
            .where(
                Ticket.assigned_tech_id.is_not(None),
                Ticket.status.in_(["OPEN", "PROG", "RESL"]),
                date_filter,
            )
            .order_by(
                Ticket.scheduled_date.asc().nulls_last(), Ticket.ticket_code.asc()
            )
        )
    ).all()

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

    assignments = []
    for t in tickets:
        assignee = staff_map.get(t.assigned_tech_id) if t.assigned_tech_id else None
        if not assignee:
            assignee = (
                await db.get(User, t.assigned_tech_id) if t.assigned_tech_id else None
            )
        pending = pending_map.get(t.id)
        assignments.append(
            CalendarAssignmentOut(
                ticket_id=t.id,
                ticket_code=t.ticket_code,
                status=t.status,
                scheduled_date=t.scheduled_date,
                assignee_id=t.assigned_tech_id,  # type: ignore
                assignee_name=assignee.full_name if assignee else "",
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
        )
        for u in staff_rows
    ]

    return CalendarResponse(
        date_from=date_from,
        date_to=date_to,
        undated_count=undated_count,
        assignments=assignments,
        staff=staff_out,
    )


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
    if ticket.assigned_tech_id != user.id:
        raise HTTPException(403, "You can only reschedule your own assigned work")
    if ticket.scheduled_date == body.proposed_date:
        raise HTTPException(409, "Proposed date matches the current scheduled date")

    reason = body.reason.strip() if body.reason else None
    action_time = now()

    if user.role in ("admin", "supervisor"):
        prev_date = ticket.scheduled_date
        ticket.scheduled_date = body.proposed_date
        ticket.updated_at = action_time
        record_ticket_event(
            db,
            ticket_id=ticket.id,
            event_type="rescheduled",
            actor_id=user.id,
            actor_name=user.full_name,
            actor_role=user.role,
            changes={
                "scheduled_date": {
                    "from": str(prev_date) if prev_date else None,
                    "to": str(body.proposed_date),
                }
            },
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
    ticket.updated_at = decision_time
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
