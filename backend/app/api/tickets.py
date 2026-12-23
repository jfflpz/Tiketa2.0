import logging
import secrets
import smtplib
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Annotated, Literal
from urllib.parse import quote
from uuid import UUID
from zoneinfo import ZoneInfo

import jwt
from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query,
    Request,
    Response,
    UploadFile,
)
from fastapi.concurrency import run_in_threadpool
from pydantic import TypeAdapter
from redis.exceptions import RedisError
from sqlalchemy import case, delete, func, or_, select
from sqlalchemy.dialects.postgresql import insert

from app.api.deps import (
    DB,
    CurrentUser,
    SupervisorOrAdmin,
    client_ip,
    require_roles,
    validated_user,
)
from app.core.cache import cache, invalidate_queue_version, rate_limit
from app.core.config import settings
from app.core.names import format_person_name_last_first
from app.core.security import (
    decrypt,
    decrypt_bytes,
    digest,
    encrypt,
    encrypt_bytes,
    issue_employee_ticket_token,
    verify_employee_ticket_token,
    verify_match_token,
)
from app.models import (
    Company,
    Department,
    Employee,
    Location,
    LocationDepartment,
    PastJobRequest,
    Requester,
    TaskCategory,
    Ticket,
    TicketAttachment,
    TicketComment,
    TicketDelegation,
    TicketEvent,
    TicketTechnician,
    TicketWorkInterval,
    User,
)
from app.schemas import (
    AssignInput,
    ClosureInput,
    CommentInput,
    CommentOut,
    DelegationCreate,
    DelegationOut,
    LinkTicketRequesterInput,
    LinkTicketRequesterOut,
    PastJobLogInput,
    PastJobRequestOut,
    PastJobRequestRejectInput,
    PauseInput,
    PublicTicket,
    QuickIntakeInput,
    ReassignTicketRequesterInput,
    ReopenInput,
    ServiceRecordUpdate,
    StatusInput,
    TicketActivityPage,
    TicketInput,
    TicketOut,
    TicketVerifyAccessInput,
    TicketVerifyAccessOut,
)
from app.services import mail
from app.services.assets import validate_ticket_asset
from app.services.categories import (
    enrich_ticket_views,
    expand_category_filter_codes,
    resolve_category_risk,
    validate_ticket_classification,
)
from app.services.reports import build_styled_xlsx
from app.services.tickets import (
    apply_reopen_reset,
    build_delegation_out,
    claim,
    close_open_work_interval,
    compute_active_labor_seconds,
    create_past_job_log,
    delegation_is_active,
    ensure_employee_requester,
    get_ticket,
    local,
    now,
    open_work_interval,
    record_ticket_event,
    require_delegation_manager,
    reset_pause_reminders,
    resolve_delegation_actor_name,
    resolve_match_access,
    resolve_ticket_access_claims,
    submit,
    sync_technician_availability,
    ticket_view,
    validate_past_job_schedule,
)

logger = logging.getLogger(__name__)


router = APIRouter(prefix="/tickets", tags=["Tickets"])

queue_adapter = TypeAdapter(list[TicketOut])


async def get_requester_identity(
    request: Request,
    db: DB,
) -> tuple[User | None, dict | None]:

    auth = request.headers.get("Authorization") or ""

    emp_token = request.headers.get("X-Employee-Token") or request.headers.get(
        "X-Match-Token"
    )

    if auth.startswith("Bearer "):
        token = auth.split("Bearer ", 1)[1].strip()

        try:
            user, _ = await validated_user(token, "access", db)

            return user, None

        except Exception:
            pass

        try:
            claims = verify_employee_ticket_token(token)

            return None, claims

        except Exception:
            pass

        try:
            session_id = (
                request.headers.get("X-Kiosk-Session-ID")
                or request.headers.get("x-kiosk-session-id")
                or ""
            )

            emp_id = verify_match_token(token, session_id if session_id else None)

            return None, {"employee_id": emp_id, "type": "employee_match"}

        except Exception:
            pass

    if emp_token:
        try:
            claims = verify_employee_ticket_token(emp_token)

            return None, claims

        except Exception:
            pass

        try:
            session_id = (
                request.headers.get("X-Kiosk-Session-ID")
                or request.headers.get("x-kiosk-session-id")
                or ""
            )

            emp_id = verify_match_token(emp_token, session_id if session_id else None)

            return None, {"employee_id": emp_id, "type": "employee_match"}

        except Exception:
            pass

    return None, None


def enforce_ticket_read_scope(ticket: Ticket, user: User) -> None:
    """Enforce read scope: tickets:view grants fleet reads; Intern without it is assigned-only."""
    from app.core.permissions import user_has_permission

    if (
        not user_has_permission(user, "tickets:view")
        and ticket.assigned_tech_id != user.id
    ):
        raise HTTPException(403, "Interns may only access their assigned tickets")


def enforce_ticket_mutation_scope(ticket: Ticket, user: User) -> None:
    """Enforce mutation scope: Admin/Supervisor have fleet override; assigned tickets are owner-only for tech."""

    if user.role in ("admin", "supervisor"):
        return

    if ticket.assigned_tech_id and ticket.assigned_tech_id != user.id:
        raise HTTPException(403, "Only the assigned technician may edit this ticket")


async def _notify_assigned(
    row: Ticket, technician_name: str
) -> Literal["sent", "skipped_no_email", "delivery_failed"]:
    if not row.requester_contact_enc:
        return "skipped_no_email"
    try:
        await mail.send_ticket_assigned(
            decrypt(row.requester_contact_enc), row.ticket_code, technician_name
        )
        return "sent"
    except (OSError, smtplib.SMTPException):
        logger.warning(
            "Assignment notification delivery failed for ticket %s; proceeding",
            row.ticket_code,
        )
        return "delivery_failed"


async def _deliver_closure_mail(
    row: Ticket, token: str
) -> Literal["sent", "skipped_no_email", "delivery_failed"]:
    if not row.requester_contact_enc:
        return "skipped_no_email"
    try:
        await mail.send_closure(
            decrypt(row.requester_contact_enc),
            row.ticket_code,
            str(row.id),
            token,
        )
        return "sent"
    except (OSError, smtplib.SMTPException):
        if settings.ENVIRONMENT == "production":
            logger.warning(
                "Closure confirmation delivery failed in production; ticket %s resolved without email",
                row.ticket_code,
            )
        else:
            logger.warning(
                "Closure confirmation delivery failed in non-production environment; proceeding with resolution"
            )
        return "delivery_failed"


@router.post("/submit", status_code=201, response_model=PublicTicket)
async def public_submit(body: TicketInput, request: Request, db: DB):

    session_id = request.headers.get("X-Kiosk-Session-ID") or request.headers.get(
        "x-kiosk-session-id"
    )

    await rate_limit("submit:" + digest(client_ip(request)), 10, 60)

    return await submit(db, body, creator_id=None, session_id=session_id)


@router.post("/quick-intake", status_code=201, response_model=TicketOut)
async def quick_intake(body: QuickIntakeInput, db: DB, user: CurrentUser):
    v = ticket_view(await submit(db, body, user.id))
    return (await enrich_ticket_views(db, [v]))[0]


@router.post("/past-job", status_code=201, response_model=TicketOut)
async def past_job_log(body: PastJobLogInput, db: DB, user: SupervisorOrAdmin):
    v = ticket_view(await create_past_job_log(db, body, user))
    return (await enrich_ticket_views(db, [v]))[0]


async def _past_job_request_views(
    db: DB, rows: list[PastJobRequest]
) -> list[PastJobRequestOut]:
    if not rows:
        return []
    user_ids = {
        uid
        for r in rows
        for uid in (r.submitted_by_id, r.assigned_tech_id, r.reviewed_by_id)
        if uid
    }
    loc_ids = {r.location_id for r in rows if r.location_id}
    dept_ids = {r.department_id for r in rows if r.department_id}
    task_codes = {r.task_code for r in rows if r.task_code}
    ticket_ids = {r.approved_ticket_id for r in rows if r.approved_ticket_id}

    users_map = (
        {
            u.id: u.full_name
            for u in (await db.scalars(select(User).where(User.id.in_(user_ids)))).all()
        }
        if user_ids
        else {}
    )
    loc_map = (
        {
            loc.id: loc.name
            for loc in (
                await db.scalars(select(Location).where(Location.id.in_(loc_ids)))
            ).all()
        }
        if loc_ids
        else {}
    )
    dept_map = (
        {
            d.id: d.name
            for d in (
                await db.scalars(select(Department).where(Department.id.in_(dept_ids)))
            ).all()
        }
        if dept_ids
        else {}
    )
    task_map = (
        {
            c.code: c.name
            for c in (
                await db.scalars(
                    select(TaskCategory).where(TaskCategory.code.in_(task_codes))
                )
            ).all()
        }
        if task_codes
        else {}
    )
    ticket_code_map = (
        {
            t.id: t.ticket_code
            for t in (
                await db.scalars(select(Ticket).where(Ticket.id.in_(ticket_ids)))
            ).all()
        }
        if ticket_ids
        else {}
    )
    return [
        PastJobRequestOut(
            id=r.id,
            employee_id=r.employee_id,
            requester_id=r.requester_id,
            requester_name=r.requester_name,
            location_id=r.location_id,
            location_name=loc_map.get(r.location_id, "") if r.location_id else "",
            department_id=r.department_id,
            department_name=dept_map.get(r.department_id, "")
            if r.department_id
            else "",
            site_location=r.site_location,
            task_code=r.task_code,
            task_name=task_map.get(r.task_code, "") if r.task_code else "",
            subcategory_code=r.subcategory_code,
            mode=r.mode,  # type: ignore[arg-type]
            assigned_tech_id=r.assigned_tech_id,
            technician_name=users_map.get(r.assigned_tech_id)
            if r.assigned_tech_id
            else None,
            date_started=r.date_started,
            time_started=r.time_started,
            date_finished=r.date_finished,
            time_finished=r.time_finished,
            description=decrypt(r.description_enc) if r.description_enc else "",
            resolution_notes=(
                decrypt(r.resolution_notes_enc) if r.resolution_notes_enc else None
            ),
            status=r.status,  # type: ignore[arg-type]
            rejection_reason=r.rejection_reason,
            submitted_by_id=r.submitted_by_id,
            submitter_name=users_map.get(r.submitted_by_id),
            reviewed_by_id=r.reviewed_by_id,
            reviewer_name=users_map.get(r.reviewed_by_id) if r.reviewed_by_id else None,
            reviewed_at=r.reviewed_at,
            approved_ticket_id=r.approved_ticket_id,
            approved_ticket_code=(
                ticket_code_map.get(r.approved_ticket_id)
                if r.approved_ticket_id
                else None
            ),
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.post("/past-job-requests", status_code=201, response_model=PastJobRequestOut)
async def create_past_job_request(body: PastJobLogInput, db: DB, user: CurrentUser):
    if user.role not in ("intern", "it", "supervisor", "admin"):
        raise HTTPException(403, "Not authorized to submit past job requests")
    validate_past_job_schedule(body)
    tech_id = body.assigned_tech_id or user.id
    if user.role in ("intern", "it") and tech_id != user.id:
        raise HTTPException(403, "Technicians may only submit past jobs for themselves")
    req = PastJobRequest(
        employee_id=(body.employee_id or "").strip() or None,
        requester_id=body.requester_id,
        requester_name=(
            format_person_name_last_first(body.requester_name)
            if body.requester_name
            else None
        ),
        location_id=body.location_id,
        department_id=body.department_id,
        site_location=(body.site_location or "").strip() or None,
        task_code=body.task_code,
        subcategory_code=body.subcategory_code,
        mode=body.mode,
        assigned_tech_id=tech_id,
        date_started=body.date_started,
        time_started=body.time_started,
        date_finished=body.date_finished,
        time_finished=body.time_finished,
        description_enc=encrypt((body.description or "").strip()),
        resolution_notes_enc=(
            encrypt(body.resolution_notes.strip())
            if body.resolution_notes and body.resolution_notes.strip()
            else None
        ),
        status="pending",
        submitted_by_id=user.id,
    )
    db.add(req)
    await db.commit()
    await db.refresh(req)
    return (await _past_job_request_views(db, [req]))[0]


@router.get("/past-job-requests", response_model=list[PastJobRequestOut])
async def list_past_job_requests(
    db: DB,
    user: CurrentUser,
    status: str | None = None,
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
):
    if user.role not in ("intern", "it", "supervisor", "admin"):
        raise HTTPException(403, "Not authorized to view past job requests")
    query = select(PastJobRequest).order_by(PastJobRequest.created_at.desc())
    if user.role not in ("admin", "supervisor"):
        query = query.where(PastJobRequest.submitted_by_id == user.id)
    if status and status in ("pending", "approved", "rejected"):
        query = query.where(PastJobRequest.status == status)
    rows = list((await db.scalars(query.offset(offset).limit(limit))).all())
    return await _past_job_request_views(db, rows)


@router.post(
    "/past-job-requests/{request_id}/approve", response_model=PastJobRequestOut
)
async def approve_past_job_request(
    request_id: UUID,
    db: DB,
    user: SupervisorOrAdmin,
):
    req = await db.scalar(
        select(PastJobRequest).where(PastJobRequest.id == request_id).with_for_update()
    )
    if not req:
        raise HTTPException(404, "Past job request not found")
    if req.status != "pending":
        raise HTTPException(
            409, f"Cannot approve past job request with status '{req.status}'"
        )
    payload = PastJobLogInput(
        employee_id=req.employee_id,
        requester_id=req.requester_id,
        requester_name=req.requester_name,
        location_id=req.location_id,
        department_id=req.department_id,
        site_location=req.site_location,
        task_code=req.task_code,
        subcategory_code=req.subcategory_code,
        mode=req.mode,  # type: ignore[arg-type]
        assigned_tech_id=req.assigned_tech_id or req.submitted_by_id,
        date_started=req.date_started,
        time_started=req.time_started,
        date_finished=req.date_finished,
        time_finished=req.time_finished,
        description=decrypt(req.description_enc) if req.description_enc else "",
        resolution_notes=(
            decrypt(req.resolution_notes_enc) if req.resolution_notes_enc else None
        ),
    )
    ticket_row = await create_past_job_log(
        db,
        payload,
        user,
        creator_id=req.submitted_by_id,
        commit=False,
    )
    req.status = "approved"
    req.reviewed_by_id = user.id
    req.reviewed_at = now()
    req.approved_ticket_id = ticket_row.id
    await db.commit()
    await db.refresh(req)
    await invalidate_queue_version()
    return (await _past_job_request_views(db, [req]))[0]


@router.post("/past-job-requests/{request_id}/reject", response_model=PastJobRequestOut)
async def reject_past_job_request(
    request_id: UUID,
    body: PastJobRequestRejectInput,
    db: DB,
    user: SupervisorOrAdmin,
):
    req = await db.scalar(
        select(PastJobRequest).where(PastJobRequest.id == request_id).with_for_update()
    )
    if not req:
        raise HTTPException(404, "Past job request not found")
    if req.status != "pending":
        raise HTTPException(
            409, f"Cannot reject past job request with status '{req.status}'"
        )
    req.status = "rejected"
    req.rejection_reason = body.rejection_reason.strip()
    req.reviewed_by_id = user.id
    req.reviewed_at = now()
    await db.commit()
    await db.refresh(req)
    return (await _past_job_request_views(db, [req]))[0]


@router.get("/track/{code}", response_model=PublicTicket)
async def track(code: str, request: Request, db: DB):

    await rate_limit("track:" + digest(client_ip(request)), 60, 60)

    clean_code = code.strip().upper()
    row = await db.scalar(
        select(Ticket).where(func.upper(Ticket.ticket_code) == clean_code)
    )

    if not row:
        raise HTTPException(404, "Ticket not found")

    return row


@router.get("/my-tickets", response_model=list[TicketOut])
async def my_tickets(request: Request, db: DB):

    staff_user, emp_claims = await get_requester_identity(request, db)

    if emp_claims and emp_claims.get("type") == "employee_ticket_access":
        raise HTTPException(
            403, "Ticket-scoped token cannot access employee ticket list"
        )

    target_emp_id = None

    if (
        emp_claims
        and emp_claims.get("type") == "employee_match"
        and emp_claims.get("employee_id")
    ):
        target_emp_id = emp_claims["employee_id"]

    if not target_emp_id:
        raise HTTPException(
            401, "Verified employee credentials required to view My Tickets"
        )

    clean_ident = target_emp_id.strip()
    check_time = now()
    if clean_ident.isdigit():
        emp = await db.scalar(
            select(Employee).where(
                Employee.employee_id == clean_ident,
                Employee.is_active.is_(True),
            )
        )
        if not emp:
            return []
        linked_req = await db.scalar(
            select(Requester).where(Requester.employee_record_id == emp.id)
        )
        delegation_target = (
            or_(
                TicketDelegation.delegate_employee_id == emp.id,
                TicketDelegation.delegate_requester_id == linked_req.id,
            )
            if linked_req
            else TicketDelegation.delegate_employee_id == emp.id
        )
        delegated_ticket_ids = select(TicketDelegation.ticket_id).where(
            delegation_target,
            TicketDelegation.revoked_at.is_(None),
            or_(
                TicketDelegation.expires_at.is_(None),
                TicketDelegation.expires_at > check_time,
            ),
        )
        owner_filters = [
            Ticket.employee_id == emp.id,
            Ticket.reporter_employee_id == emp.id,
            Ticket.id.in_(delegated_ticket_ids),
        ]
        if linked_req:
            owner_filters.append(Ticket.requester_id == linked_req.id)
        where_clause = or_(*owner_filters)
    else:
        nonemp_req = await db.scalar(
            select(Requester).where(
                Requester.requester_type == "nonemployee",
                Requester.external_ref.is_not(None),
                func.upper(Requester.external_ref) == clean_ident.upper(),
                Requester.is_active.is_(True),
            )
        )
        if not nonemp_req:
            return []
        delegated_ticket_ids = select(TicketDelegation.ticket_id).where(
            TicketDelegation.delegate_requester_id == nonemp_req.id,
            TicketDelegation.revoked_at.is_(None),
            or_(
                TicketDelegation.expires_at.is_(None),
                TicketDelegation.expires_at > check_time,
            ),
        )
        where_clause = or_(
            Ticket.requester_id == nonemp_req.id,
            Ticket.id.in_(delegated_ticket_ids),
        )

    ticket_rows = (
        await db.scalars(
            select(Ticket)
            .where(where_clause)
            .order_by(Ticket.created_at.desc(), Ticket.id.desc())
            .limit(100)
        )
    ).all()

    tech_ids = {t.assigned_tech_id for t in ticket_rows if t.assigned_tech_id}
    emp_ids = {t.employee_id for t in ticket_rows if t.employee_id}

    tech_map: dict[UUID, str] = {}
    emp_map: dict[UUID, str] = {}

    if tech_ids:
        users = (await db.scalars(select(User).where(User.id.in_(tech_ids)))).all()
        tech_map = {u.id: u.full_name for u in users}

    if emp_ids:
        emps = (
            await db.scalars(select(Employee).where(Employee.id.in_(emp_ids)))
        ).all()
        emp_map = {e.id: e.employee_id for e in emps}

    rows = []

    for t in ticket_rows:
        emp_num = emp_map.get(t.employee_id) if t.employee_id else None
        v = ticket_view(t, employee_id_number=emp_num)

        if t.assigned_tech_id and t.assigned_tech_id in tech_map:
            v["technician_name"] = tech_map[t.assigned_tech_id]

        rows.append(v)

    return await enrich_ticket_views(db, rows)


@router.post("/verify-access", response_model=TicketVerifyAccessOut)
@router.post("/{code_or_id}/verify-access", response_model=TicketVerifyAccessOut)
async def verify_access(
    request: Request,
    db: DB,
    body: TicketVerifyAccessInput,
    code_or_id: str | None = None,
):

    client_ip = request.client.host if request.client else "unknown"

    await rate_limit("verify_access:" + digest(client_ip), 60, 60)

    target_code_or_id = code_or_id or body.ticket_code

    if not target_code_or_id:
        raise HTTPException(400, "Ticket code or ID is required")

    target_code_or_id = target_code_or_id.strip()

    ticket = None

    try:
        ticket_uuid = UUID(target_code_or_id)

        ticket = await db.get(Ticket, ticket_uuid)

    except ValueError:
        pass

    if not ticket:
        clean_code = target_code_or_id.upper()

        ticket = await db.scalar(
            select(Ticket).where(func.upper(Ticket.ticket_code) == clean_code)
        )

    if not ticket:
        raise HTTPException(404, "Ticket not found")

    linked_emp = None
    linked_req = None

    if ticket.employee_id:
        linked_emp = await db.get(Employee, ticket.employee_id)
    if ticket.requester_id:
        linked_req = await db.get(Requester, ticket.requester_id)

    linked_emp_num = (
        linked_emp.employee_id
        if linked_emp
        else (
            linked_req.external_ref
            if linked_req and linked_req.requester_type == "nonemployee"
            else None
        )
    )

    staff_user, emp_claims = await get_requester_identity(request, db)

    is_authorized = False

    can_close = False

    can_reopen = ticket.status in ("RESL", "CLSD")

    verified_closure_hash = None
    delegation_id_str = None
    token_emp_num = linked_emp_num or ""
    token_scope = "ticket_conversation"

    if staff_user:
        if staff_user.role == "intern" and ticket.assigned_tech_id != staff_user.id:
            raise HTTPException(403, "Interns may only access their assigned tickets")

        is_authorized = True
        can_close = False

    if not is_authorized and body.token:
        if ticket.status == "CLSD" and ticket.user_confirmed_at:
            raise HTTPException(410, "Ticket has already been verified and closed")

        if (
            ticket.closure_token_expires_at and now() > ticket.closure_token_expires_at
        ) or (
            not ticket.closure_token_expires_at
            and ticket.resolved_at
            and (now() - ticket.resolved_at > timedelta(hours=1))
        ):
            raise HTTPException(
                410, "Closure verification token has expired (1-hour window)"
            )

        if not ticket.closure_token_hash or not secrets.compare_digest(
            ticket.closure_token_hash, digest(body.token)
        ):
            raise HTTPException(400, "Invalid or expired closure verification token")

        if body.employee_id:
            clean_body_id = body.employee_id.strip().upper()
            matches_emp = bool(linked_emp and linked_emp.employee_id == clean_body_id)
            matches_req = bool(
                linked_req
                and linked_req.requester_type == "nonemployee"
                and linked_req.external_ref
                and linked_req.external_ref.upper() == clean_body_id
            )
            if not (matches_emp or matches_req):
                raise HTTPException(
                    403,
                    "Registered Email & Employee ID does not match the ticket requester",
                )

        if body.email:
            expected_email = (
                linked_emp.email
                if linked_emp and linked_emp.email
                else (linked_req.email if linked_req and linked_req.email else None)
            )
            if not expected_email and ticket.requester_contact_enc:
                try:
                    expected_email = decrypt(ticket.requester_contact_enc)
                except Exception:
                    pass
            if (
                not expected_email
                or expected_email.strip().lower() != body.email.strip().lower()
            ):
                raise HTTPException(
                    403,
                    "Registered Email & Employee ID does not match the ticket requester",
                )

        is_authorized = True
        can_close = ticket.status == "RESL"
        verified_closure_hash = ticket.closure_token_hash
        token_scope = "ticket_closure" if can_close else "ticket_conversation"

    matched_emp_num = None
    if not is_authorized and body.match_token:
        session_id = (
            request.headers.get("X-Kiosk-Session-ID")
            or request.headers.get("x-kiosk-session-id")
            or ""
        )
        try:
            matched_emp_num = verify_match_token(
                body.match_token, session_id if session_id else None
            )
        except jwt.InvalidTokenError:
            raise HTTPException(401, "Invalid or expired match token")
    elif (
        not is_authorized and emp_claims and emp_claims.get("type") == "employee_match"
    ):
        matched_emp_num = emp_claims.get("employee_id")

    if not is_authorized and matched_emp_num:
        matched_emp, delegation = await resolve_match_access(
            db, ticket, matched_emp_num, action="track"
        )
        is_authorized = True
        token_emp_num = (
            matched_emp.employee_id if matched_emp else matched_emp_num.strip().upper()
        )
        if delegation:
            delegation_id_str = str(delegation.id)
            can_close = bool(delegation.can_confirm and ticket.status == "RESL")
            can_reopen = bool(
                delegation.can_confirm and ticket.status in ("RESL", "CLSD")
            )
            verified_closure_hash = ticket.closure_token_hash if can_close else None
            token_scope = (
                "delegated_ticket_access" if delegation.can_track else "ticket_closure"
            )
        else:
            can_close = False
            if (
                matched_emp
                and ticket.reporter_employee_id
                and matched_emp.id == ticket.reporter_employee_id
                and ticket.employee_id != matched_emp.id
            ):
                can_reopen = False
            token_scope = "ticket_conversation"

    if not is_authorized:
        if body.employee_id:
            raise HTTPException(
                401,
                "Verified credential required. Ticket code and Employee ID alone "
                "do not grant access without a valid verification token or verified "
                "kiosk session.",
            )

        raise HTTPException(
            401, "Valid verification token or authenticated employee session required"
        )

    tech_name = None

    if ticket.assigned_tech_id:
        tech = await db.get(User, ticket.assigned_tech_id)

        if tech:
            tech_name = tech.full_name

    v = ticket_view(ticket, employee_id_number=linked_emp_num)

    if tech_name:
        v["technician_name"] = tech_name

    session_id = (
        request.headers.get("X-Kiosk-Session-ID")
        or request.headers.get("x-kiosk-session-id")
        or ""
    )

    access_token = issue_employee_ticket_token(
        ticket_id=str(ticket.id),
        ticket_code=ticket.ticket_code,
        employee_id=token_emp_num,
        session_id=session_id,
        can_close=can_close,
        can_reopen=can_reopen,
        closure_hash=verified_closure_hash,
        scope=token_scope,
        delegation_id=delegation_id_str,
    )

    await enrich_ticket_views(db, [v])
    return TicketVerifyAccessOut(
        authorized=True,
        access_token=access_token,
        ticket=TicketOut.model_validate(v),
        can_close=can_close,
        can_reopen=can_reopen,
    )


@router.get("", response_model=list[TicketOut])
async def queue(
    db: DB,
    user: CurrentUser,
    status: Literal["OPEN", "PROG", "RESL", "CLSD", "ALL"] | None = None,
    technician_id: UUID | None = None,
    location_id: UUID | None = None,
    task_code: str | None = None,
    risk: Literal["Low", "Medium", "High", "Critical"] | None = None,
    q: str | None = None,
    unlinked_only: bool = False,
    order: Literal["asc", "desc"] = "desc",
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=2500),
):

    from app.core.permissions import user_has_permission

    if not user_has_permission(user, "tickets:view"):
        technician_id = user.id

    clean_search = q.strip().lower() if q and q.strip() else None
    key: str | None = None
    if not clean_search:
        try:
            version = await cache.get("queue:version") or "0"
            status_key = status or "DEFAULT"
            tech_key = str(technician_id) if technician_id else "NONE"
            loc_key = str(location_id) if location_id else "NONE"
            task_key = task_code.strip().upper() if task_code else "NONE"
            risk_key = risk or "NONE"
            unlinked_key = "1" if unlinked_only else "0"
            key = f"queue:{version}:{status_key}:{tech_key}:{loc_key}:{task_key}:{risk_key}:{unlinked_key}:{order}:{offset}:{limit}"
            cached = await cache.get(key)
            if cached:
                return Response(decrypt(cached), media_type="application/json")
        except RedisError as exc:
            logger.warning(
                "Redis read failed in queue cache; falling back to DB: %s", exc
            )
            key = None
    query = select(Ticket)

    if status == "ALL":
        pass

    elif status in ("OPEN", "PROG", "RESL", "CLSD"):
        query = query.where(Ticket.status == status)

    else:
        query = query.where(Ticket.status.in_(["OPEN", "PROG", "RESL"]))

    if technician_id:
        query = query.where(
            or_(
                Ticket.assigned_tech_id == technician_id,
                Ticket.id.in_(
                    select(TicketTechnician.ticket_id).where(
                        TicketTechnician.technician_id == technician_id
                    )
                ),
            )
        )

    if location_id:
        query = query.where(Ticket.location_id == location_id)

    if task_code:
        filter_codes = await expand_category_filter_codes(db, task_code)
        query = query.where(Ticket.task_code.in_(filter_codes))

    if risk:
        query = query.where(Ticket.resolved_risk == risk)

    if unlinked_only:
        query = query.where(Ticket.requester_id.is_(None))

    if clean_search:
        like_q = f"%{clean_search}%"
        query = query.where(
            or_(
                func.lower(Ticket.ticket_code).like(like_q),
                func.lower(Ticket.requester_name).like(like_q),
            )
        )

    priority_rank = case(
        (Ticket.task_code.in_(["SRV-ASSESS"]), 1),
        (Ticket.task_code.in_(["NET-CFG", "PRN-TS", "PC-HW-REP"]), 2),
        (
            Ticket.task_code.in_(
                ["PC-TS", "SW-ASST", "PRN-NET", "PC-SETUP", "PRN-SETUP"]
            ),
            3,
        ),
        else_=4,
    )

    if order == "desc":
        query = query.order_by(Ticket.created_at.desc(), Ticket.id.desc())
    else:
        query = query.order_by(
            priority_rank.asc(), Ticket.created_at.asc(), Ticket.id.asc()
        )

    query = query.offset(offset).limit(limit)

    ticket_rows = (await db.scalars(query)).all()

    tech_ids = {t.assigned_tech_id for t in ticket_rows if t.assigned_tech_id}

    tech_map: dict[UUID, str] = {}

    if tech_ids:
        users = (await db.scalars(select(User).where(User.id.in_(tech_ids)))).all()

        tech_map = {u.id: u.full_name for u in users}

    emp_ids = {t.employee_id for t in ticket_rows if t.employee_id}

    emp_map: dict[UUID, str] = {}

    if emp_ids:
        employees = (
            await db.scalars(select(Employee).where(Employee.id.in_(emp_ids)))
        ).all()

        emp_map = {e.id: e.employee_id for e in employees}

    rows = []

    for t in ticket_rows:
        v = ticket_view(t, employee_id_number=emp_map.get(t.employee_id))

        if t.assigned_tech_id and t.assigned_tech_id in tech_map:
            v["technician_name"] = tech_map[t.assigned_tech_id]

        rows.append(v)

    await enrich_ticket_views(db, rows)
    payload = queue_adapter.dump_json(queue_adapter.validate_python(rows)).decode()

    if key is not None:
        try:
            await cache.set(key, encrypt(payload), ex=60)
        except RedisError as exc:
            logger.warning("Redis write failed in queue cache: %s", exc)

    return Response(payload, media_type="application/json")


@router.get("/history", response_model=list[TicketOut])
async def ticket_history(
    db: DB,
    user: CurrentUser,
    status: Literal["ALL", "OPEN", "PROG", "RESL", "CLSD"] = "ALL",
    order: Literal["asc", "desc"] = "desc",
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=2500),
    location_id: UUID | None = None,
    technician_id: UUID | None = None,
    task_code: str | None = None,
    risk: Literal["Low", "Medium", "High", "Critical"] | None = None,
    q: str | None = None,
    unlinked_only: bool = False,
    date_from: date | None = None,
    date_to: date | None = None,
):
    """

    Bounded ticket history separate from the operational queue.

    IT/Intern scope is locked to their own assignment UUID (requesting

    another tech is 403).

    Admin and Supervisor have fleet read access with optional location

    and technician filters.

    """

    effective_tech_id = technician_id

    if user.role in ("intern", "it"):
        if technician_id is not None and technician_id != user.id:
            raise HTTPException(
                403, "Staff in this role can only access their own job history"
            )

        if user.role == "it" and unlinked_only and technician_id is None:
            effective_tech_id = None
        else:
            effective_tech_id = user.id

    if date_from and date_to and date_from > date_to:
        raise HTTPException(422, "Start date must not be after end date")

    clean_search = q.strip().lower() if q and q.strip() else None
    cache_key: str | None = None
    if not clean_search:
        try:
            version = await cache.get("queue:version") or "0"
            tech_key = str(effective_tech_id) if effective_tech_id else "ALL"
            loc_key = str(location_id) if location_id else "NONE"
            task_key = task_code.strip().upper() if task_code else "NONE"
            risk_key = risk or "NONE"
            unlinked_key = "1" if unlinked_only else "0"
            from_key = date_from.isoformat() if date_from else "NONE"
            to_key = date_to.isoformat() if date_to else "NONE"
            cache_key = (
                f"history:{version}:{tech_key}:{status}:{order}:{offset}:{limit}:"
                f"{loc_key}:{task_key}:{risk_key}:{unlinked_key}:{from_key}:{to_key}"
            )
            cached = await cache.get(cache_key)
            if cached:
                return Response(decrypt(cached), media_type="application/json")
        except RedisError as exc:
            logger.warning(
                "Redis read failed in history cache; falling back to DB: %s", exc
            )
            cache_key = None

    query = select(Ticket)

    if status != "ALL":
        query = query.where(Ticket.status == status)

    if effective_tech_id:
        query = query.where(
            or_(
                Ticket.assigned_tech_id == effective_tech_id,
                Ticket.id.in_(
                    select(TicketTechnician.ticket_id).where(
                        TicketTechnician.technician_id == effective_tech_id
                    )
                ),
            )
        )

    if location_id:
        query = query.where(Ticket.location_id == location_id)

    if task_code:
        filter_codes = await expand_category_filter_codes(db, task_code)
        query = query.where(Ticket.task_code.in_(filter_codes))

    if risk:
        query = query.where(Ticket.resolved_risk == risk)

    if date_from:
        query = query.where(Ticket.date_started >= date_from)

    if date_to:
        query = query.where(Ticket.date_started <= date_to)
    if unlinked_only:
        query = query.where(Ticket.requester_id.is_(None))
    if q and q.strip():
        like_q = f"%{q.strip().lower()}%"
        query = query.where(
            or_(
                func.lower(Ticket.ticket_code).like(like_q),
                func.lower(Ticket.requester_name).like(like_q),
            )
        )
    if order == "desc":
        query = query.order_by(
            Ticket.date_started.desc(),
            Ticket.date_finished.desc().nulls_last(),
            Ticket.started_at.desc().nulls_last(),
            Ticket.resolved_at.desc().nulls_last(),
            Ticket.id.desc(),
        )
    else:
        query = query.order_by(
            Ticket.date_started.asc(),
            Ticket.date_finished.asc().nulls_last(),
            Ticket.started_at.asc().nulls_last(),
            Ticket.resolved_at.asc().nulls_last(),
            Ticket.id.asc(),
        )

    query = query.offset(offset).limit(limit)

    ticket_rows = (await db.scalars(query)).all()

    emp_ids = {t.employee_id for t in ticket_rows if t.employee_id}

    tech_ids = {t.assigned_tech_id for t in ticket_rows if t.assigned_tech_id}

    emp_map = {}

    if emp_ids:
        emps = (
            await db.scalars(select(Employee).where(Employee.id.in_(emp_ids)))
        ).all()

        emp_map = {e.id: e.employee_id for e in emps}

    tech_map = {}

    if tech_ids:
        techs = (await db.scalars(select(User).where(User.id.in_(tech_ids)))).all()

        tech_map = {u.id: u.full_name for u in techs}

    rows = []

    for t in ticket_rows:
        v = ticket_view(t, employee_id_number=emp_map.get(t.employee_id))

        if t.assigned_tech_id and t.assigned_tech_id in tech_map:
            v["technician_name"] = tech_map[t.assigned_tech_id]

        rows.append(v)

    await enrich_ticket_views(db, rows)
    payload = queue_adapter.dump_json(queue_adapter.validate_python(rows)).decode()
    if cache_key is not None:
        try:
            await cache.set(cache_key, encrypt(payload), ex=60)
        except RedisError as exc:
            logger.warning("Redis write failed in history cache: %s", exc)
    return Response(payload, media_type="application/json")


@router.get("/job-logs/export")
async def export_job_logs_xlsx(
    db: DB,
    user: CurrentUser,
    date_from: date | None = None,
    date_to: date | None = None,
    limit: int = Query(5000, ge=1, le=20000),
):
    if date_from and date_to and date_from > date_to:
        raise HTTPException(422, "Start date must not be after end date")

    query = select(Ticket).order_by(
        Ticket.date_started.desc(),
        Ticket.date_finished.desc().nulls_last(),
        Ticket.started_at.desc().nulls_last(),
        Ticket.resolved_at.desc().nulls_last(),
        Ticket.id.desc(),
    )
    if date_from:
        query = query.where(Ticket.date_started >= date_from)
    if date_to:
        query = query.where(Ticket.date_started <= date_to)
    if user.role in ("intern", "it"):
        query = query.where(
            or_(
                Ticket.assigned_tech_id == user.id,
                Ticket.id.in_(
                    select(TicketTechnician.ticket_id).where(
                        TicketTechnician.technician_id == user.id
                    )
                ),
            )
        )

    ticket_rows = (await db.scalars(query.limit(limit))).all()

    company_ids = {t.company_id for t in ticket_rows}
    dept_ids = {t.department_id for t in ticket_rows}
    loc_ids = {t.location_id for t in ticket_rows}
    tech_ids = {t.assigned_tech_id for t in ticket_rows if t.assigned_tech_id}

    companies = (
        {
            c.id: f"{c.name} ({c.code})"
            for c in (
                await db.scalars(select(Company).where(Company.id.in_(company_ids)))
            ).all()
        }
        if company_ids
        else {}
    )
    depts = (
        {
            d.id: d.name
            for d in (
                await db.scalars(select(Department).where(Department.id.in_(dept_ids)))
            ).all()
        }
        if dept_ids
        else {}
    )
    locs = (
        {
            loc.id: f"{loc.name} ({loc.code})"
            for loc in (
                await db.scalars(select(Location).where(Location.id.in_(loc_ids)))
            ).all()
        }
        if loc_ids
        else {}
    )
    techs = (
        {
            u.id: u.full_name
            for u in (await db.scalars(select(User).where(User.id.in_(tech_ids)))).all()
        }
        if tech_ids
        else {}
    )
    ticket_ids = [t.id for t in ticket_rows]
    collab_names_map: dict[UUID, list[str]] = {}
    if ticket_ids:
        collab_rows = (
            await db.execute(
                select(TicketTechnician.ticket_id, User.full_name)
                .join(User, User.id == TicketTechnician.technician_id)
                .where(TicketTechnician.ticket_id.in_(ticket_ids))
                .order_by(
                    TicketTechnician.ticket_id,
                    TicketTechnician.is_primary.desc(),
                    TicketTechnician.assigned_at.asc(),
                )
            )
        ).all()
        for tid, uname in collab_rows:
            if uname:
                collab_names_map.setdefault(tid, []).append(uname)

    headers = [
        "Company",
        "Mode",
        "Department",
        "Requestor",
        "Task",
        "Description",
        "Month",
        "Date_Started",
        "Time_Started",
        "Time_Finished",
        "Duration_Hrs",
        "Date_Finished",
        "Status",
        "Location",
        "Worked_By",
    ]

    def _format_duration_hms(active_seconds: int | None, duration_hrs) -> str:
        if active_seconds is not None:
            total = max(0, int(active_seconds))
        elif duration_hrs is not None:
            total = max(0, int(round(float(duration_hrs) * 3600)))
        else:
            return ""
        hours, rem = divmod(total, 3600)
        minutes, seconds = divmod(rem, 60)
        return f"{hours:02d}:{minutes:02d}:{seconds:02d}"

    rows_data = []
    for t in ticket_rows:
        view = ticket_view(t)
        names = list(dict.fromkeys(collab_names_map.get(t.id, [])))
        worked_by_str = (
            " / ".join(names) if names else techs.get(t.assigned_tech_id, "Unassigned")
        )
        rows_data.append(
            [
                companies.get(t.company_id, ""),
                t.mode or "",
                depts.get(t.department_id, ""),
                t.requester_name or "",
                t.task_code or "",
                view.get("description", ""),
                t.month or "",
                str(t.date_started) if t.date_started else "",
                local(t.started_at).strftime("%I:%M:%S %p") if t.started_at else "",
                local(t.resolved_at).strftime("%I:%M:%S %p") if t.resolved_at else "",
                _format_duration_hms(t.active_labor_seconds, t.duration),
                str(t.date_finished) if t.date_finished else "",
                t.status or "",
                locs.get(t.location_id, ""),
                worked_by_str,
            ]
        )

    xlsx_bytes = await run_in_threadpool(
        build_styled_xlsx, "Job Logs", headers, rows_data, auto_fit_width=True
    )

    return Response(
        content=xlsx_bytes,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="job_logs.xlsx"'},
    )


@router.get("/{ticket_id}", response_model=TicketOut)
async def detail(ticket_id: UUID, db: DB, user: CurrentUser):

    row = await get_ticket(db, ticket_id)

    enforce_ticket_read_scope(row, user)

    emp_num = None

    if row.employee_id:
        emp = await db.get(Employee, row.employee_id)

        if emp:
            emp_num = emp.employee_id

    tech_name = None

    if row.assigned_tech_id:
        tech = await db.get(User, row.assigned_tech_id)

        if tech:
            tech_name = tech.full_name

    v = ticket_view(row, employee_id_number=emp_num)

    if tech_name:
        v["technician_name"] = tech_name

    return (await enrich_ticket_views(db, [v]))[0]


@router.get("/{ticket_id}/activity", response_model=TicketActivityPage)
async def get_ticket_activity(
    ticket_id: UUID,
    db: DB,
    user: CurrentUser,
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
):
    row = await get_ticket(db, ticket_id)
    enforce_ticket_read_scope(row, user)

    total = (
        await db.scalar(
            select(func.count())
            .select_from(TicketEvent)
            .where(TicketEvent.ticket_id == ticket_id)
        )
        or 0
    )
    items = (
        await db.scalars(
            select(TicketEvent)
            .where(TicketEvent.ticket_id == ticket_id)
            .order_by(TicketEvent.created_at.desc(), TicketEvent.id.desc())
            .offset(offset)
            .limit(limit)
        )
    ).all()
    return TicketActivityPage(
        total=total,
        offset=offset,
        limit=limit,
        items=items,
    )


@router.patch("/{ticket_id}/claim", response_model=TicketOut)
async def claim_ticket(ticket_id: UUID, db: DB, user: CurrentUser):

    if user.role == "intern":
        raise HTTPException(
            403, f"Role '{user.role}' cannot claim tickets directly from the queue"
        )

    row = await get_ticket(db, ticket_id, lock=True)

    await claim(db, row, user)

    await db.commit()

    await invalidate_queue_version()

    notify_status = await _notify_assigned(row, user.full_name)

    res = ticket_view(row)

    res["technician_name"] = user.full_name
    res["notification_status"] = notify_status

    return (await enrich_ticket_views(db, [res]))[0]


@router.post("/{ticket_id}/start-repair", response_model=TicketOut)
async def start_repair_ticket(
    ticket_id: UUID,
    db: DB,
    user: CurrentUser,
):
    row = await get_ticket(db, ticket_id, lock=True)
    enforce_ticket_mutation_scope(row, user)
    if row.status != "PROG":
        raise HTTPException(
            409, "Only in-progress (PROG) tickets can start a repair timer"
        )

    if row.repair_started_at is not None:
        return (await enrich_ticket_views(db, [ticket_view(row)]))[0]

    start_time = now()
    await db.execute(
        delete(TicketWorkInterval).where(TicketWorkInterval.ticket_id == row.id)
    )
    local_start_date = local(start_time).date()
    row.repair_started_at = start_time
    row.started_at = start_time
    row.date_started = local_start_date
    row.month = local_start_date.strftime("%B %Y")
    row.is_paused = False
    row.paused_at = None
    reset_pause_reminders(row)
    row.active_labor_seconds = 0
    row.updated_at = start_time

    await open_work_interval(db, row.id, row.assigned_tech_id or user.id, start_time)
    record_ticket_event(
        db,
        ticket_id=row.id,
        event_type="repair_started",
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=user.role,
        changes={"repair_started_at": {"from": None, "to": start_time.isoformat()}},
        at=start_time,
    )
    await db.flush()
    await sync_technician_availability(db, row.assigned_tech_id, start_time)
    await db.commit()
    await invalidate_queue_version()
    return (await enrich_ticket_views(db, [ticket_view(row)]))[0]


@router.post("/{ticket_id}/pause", response_model=TicketOut)
async def pause_ticket(
    ticket_id: UUID,
    db: DB,
    user: CurrentUser,
    body: PauseInput | None = None,
):
    row = await get_ticket(db, ticket_id, lock=True)
    enforce_ticket_mutation_scope(row, user)
    if row.status != "PROG":
        raise HTTPException(409, "Only in-progress (PROG) tickets can be paused")

    if row.is_paused:
        return (await enrich_ticket_views(db, [ticket_view(row)]))[0]

    pause_time = now()
    reason = body.reason.strip() if body and body.reason else None
    await close_open_work_interval(db, row.id, pause_time, reason=reason)
    row.is_paused = True
    row.paused_at = pause_time
    reset_pause_reminders(row)
    row.active_labor_seconds = await compute_active_labor_seconds(db, row)
    row.updated_at = pause_time
    record_ticket_event(
        db,
        ticket_id=row.id,
        event_type="paused",
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=user.role,
        changes={"is_paused": {"from": False, "to": True}},
        at=pause_time,
    )
    await db.commit()
    await invalidate_queue_version()
    return (await enrich_ticket_views(db, [ticket_view(row)]))[0]


@router.post("/{ticket_id}/resume", response_model=TicketOut)
async def resume_ticket(
    ticket_id: UUID,
    db: DB,
    user: CurrentUser,
):
    row = await get_ticket(db, ticket_id, lock=True)
    enforce_ticket_mutation_scope(row, user)
    if row.status != "PROG":
        raise HTTPException(409, "Only in-progress (PROG) tickets can be resumed")

    if not row.is_paused:
        await open_work_interval(
            db, row.id, row.assigned_tech_id, row.started_at or now()
        )
        await db.commit()
        return (await enrich_ticket_views(db, [ticket_view(row)]))[0]

    resume_time = now()
    await open_work_interval(db, row.id, row.assigned_tech_id or user.id, resume_time)
    row.is_paused = False
    row.paused_at = None
    reset_pause_reminders(row)
    row.updated_at = resume_time
    record_ticket_event(
        db,
        ticket_id=row.id,
        event_type="resumed",
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=user.role,
        changes={"is_paused": {"from": True, "to": False}},
        at=resume_time,
    )
    await db.flush()
    await sync_technician_availability(db, row.assigned_tech_id, resume_time)
    await db.commit()
    await invalidate_queue_version()
    return (await enrich_ticket_views(db, [ticket_view(row)]))[0]


@router.patch("/{ticket_id}/service-record", response_model=TicketOut)
async def update_service_record(
    ticket_id: UUID,
    body: ServiceRecordUpdate,
    db: DB,
    user: CurrentUser,
):

    row = await get_ticket(db, ticket_id, lock=True)

    is_lead = user.role in ("admin", "supervisor")

    if row.status == "CLSD" and not is_lead:
        raise HTTPException(
            403,
            "Only supervisors or administrators may edit closed job logs",
        )

    if not is_lead and (
        (row.assigned_tech_id and row.assigned_tech_id != user.id)
        or (user.role == "intern" and row.assigned_tech_id != user.id)
    ):
        raise HTTPException(
            403,
            "Only the assigned technician, supervisor, or administrator may update the service record",
        )
    if not is_lead and any(
        field in body.model_fields_set
        for field in (
            "date_started",
            "time_started",
            "date_finished",
            "time_finished",
            "active_labor_seconds",
        )
    ):
        raise HTTPException(
            403,
            "Only supervisors or administrators may edit timestamps or active labor duration",
        )
    if "resolved_risk" in body.model_fields_set and user.role == "intern":
        raise HTTPException(403, "Intern role cannot override ticket risk")

    changes: dict = {}

    if (
        "task_code" in body.model_fields_set
        or "subcategory_code" in body.model_fields_set
    ):
        base_code = (
            body.task_code
            if "task_code" in body.model_fields_set and body.task_code
            else row.task_code
        )
        sub_code = (
            body.subcategory_code
            if "subcategory_code" in body.model_fields_set
            else None
        )
        selected_cat, parent_cat = await validate_ticket_classification(
            db,
            task_code=base_code,
            subcategory_code=sub_code,
            is_public=False,
        )
        if row.task_code != selected_cat.code:
            changes["task_code"] = {"from": row.task_code, "to": selected_cat.code}
        row.task_code = selected_cat.code
        if (
            "resolved_risk" not in body.model_fields_set
            and row.risk_source != "override"
        ):
            new_risk, new_src = resolve_category_risk(selected_cat, parent_cat)
            if row.resolved_risk != new_risk or row.risk_source != new_src:
                changes["resolved_risk"] = {"from": row.resolved_risk, "to": new_risk}
                changes["risk_source"] = {"from": row.risk_source, "to": new_src}
            row.resolved_risk = new_risk
            row.risk_source = new_src

    if "diagnosis" in body.model_fields_set:
        row.diagnosis_enc = encrypt(body.diagnosis) if body.diagnosis else None
        changes["diagnosis"] = {"updated": True}

    if "resolution_notes" in body.model_fields_set:
        row.resolution_notes_enc = (
            encrypt(body.resolution_notes) if body.resolution_notes else None
        )
        changes["resolution_notes"] = {"updated": True}

    if "company_id" in body.model_fields_set and body.company_id:
        comp = await db.get(Company, body.company_id)
        if not comp:
            raise HTTPException(422, "Invalid company ID")
        if row.company_id != body.company_id:
            changes["company_id"] = {
                "from": str(row.company_id),
                "to": str(body.company_id),
            }
        row.company_id = body.company_id

    if "location_id" in body.model_fields_set and body.location_id:
        loc = await db.get(Location, body.location_id)
        if not loc:
            raise HTTPException(422, "Invalid location ID")
        if row.location_id != body.location_id:
            changes["location_id"] = {
                "from": str(row.location_id),
                "to": str(body.location_id),
            }
        row.location_id = body.location_id

    if "department_id" in body.model_fields_set and body.department_id:
        dept = await db.get(Department, body.department_id)
        if not dept:
            raise HTTPException(422, "Invalid department ID")
        if row.department_id != body.department_id:
            changes["department_id"] = {
                "from": str(row.department_id),
                "to": str(body.department_id),
            }
        row.department_id = body.department_id

    if (
        "location_id" in body.model_fields_set
        or "department_id" in body.model_fields_set
    ):
        loc_dept = await db.get(
            LocationDepartment, (row.location_id, row.department_id)
        )
        if not loc_dept:
            await db.execute(
                insert(LocationDepartment)
                .values(
                    location_id=row.location_id,
                    department_id=row.department_id,
                    is_active=True,
                )
                .on_conflict_do_nothing()
            )

    if "requester_name" in body.model_fields_set and body.requester_name is not None:
        raw_req_name = body.requester_name.strip()
        new_req_name = (
            format_person_name_last_first(raw_req_name)
            if raw_req_name
            else "Unspecified"
        )
        if row.requester_name != new_req_name:
            changes["requester_name"] = {"from": row.requester_name, "to": new_req_name}
        row.requester_name = new_req_name

    if "site_location" in body.model_fields_set:
        new_site = (body.site_location or "").strip() or None
        if row.site_location != new_site:
            changes["site_location"] = {"from": row.site_location, "to": new_site}
        row.site_location = new_site

    if "asset_id" in body.model_fields_set:
        if body.asset_id is not None:
            await validate_ticket_asset(db, body.asset_id, company_id=row.company_id)
        if row.asset_id != body.asset_id:
            changes["asset_id"] = {
                "from": str(row.asset_id) if row.asset_id else None,
                "to": str(body.asset_id) if body.asset_id else None,
            }
        row.asset_id = body.asset_id
    elif "company_id" in body.model_fields_set and row.asset_id is not None:
        await validate_ticket_asset(db, row.asset_id, company_id=row.company_id)

    if "service_cost" in body.model_fields_set:
        if row.service_cost != body.service_cost:
            changes["service_cost"] = {
                "from": str(row.service_cost) if row.service_cost is not None else None,
                "to": str(body.service_cost) if body.service_cost is not None else None,
            }
        row.service_cost = body.service_cost

    if "mode" in body.model_fields_set and body.mode:
        if row.mode != body.mode:
            changes["mode"] = {"from": row.mode, "to": body.mode}
        row.mode = body.mode

    if "description" in body.model_fields_set and body.description is not None:
        clean_desc = body.description.strip()
        row.description_enc = encrypt(clean_desc)
        changes["description"] = {"updated": True}

    if "assigned_tech_id" in body.model_fields_set and body.assigned_tech_id:
        if user.role in ("intern", "it") and body.assigned_tech_id != user.id:
            raise HTTPException(
                403,
                "Technicians may only assign service records to themselves",
            )
        target_tech = await db.get(User, body.assigned_tech_id)
        if (
            not target_tech
            or not target_tech.is_active
            or target_tech.role not in ("intern", "it", "admin")
        ):
            raise HTTPException(422, "Assigned technician not found or inactive")
        if row.assigned_tech_id != target_tech.id:
            changes["assigned_tech_id"] = {
                "from": str(row.assigned_tech_id) if row.assigned_tech_id else None,
                "to": str(target_tech.id),
            }
            row.assigned_tech_id = target_tech.id
            await db.execute(
                delete(TicketTechnician).where(
                    TicketTechnician.ticket_id == row.id,
                    TicketTechnician.is_primary.is_(True),
                )
            )
            db.add(
                TicketTechnician(
                    ticket_id=row.id,
                    technician_id=target_tech.id,
                    assigned_at=now(),
                    is_primary=True,
                )
            )

    if (
        "collaborator_ids" in body.model_fields_set
        and body.collaborator_ids is not None
    ):
        desired_ids = list(dict.fromkeys(body.collaborator_ids))
        if desired_ids:
            valid_users = (
                await db.scalars(
                    select(User).where(
                        User.id.in_(desired_ids),
                        User.is_active.is_(True),
                        User.role.in_(("intern", "it", "admin")),
                    )
                )
            ).all()
            if len(valid_users) != len(desired_ids):
                raise HTTPException(
                    422,
                    "All co-workers must be active IT, intern, or admin staff",
                )
        primary_id = row.assigned_tech_id
        desired_secondary = [uid for uid in desired_ids if uid != primary_id]
        existing_assocs = (
            await db.scalars(
                select(TicketTechnician).where(TicketTechnician.ticket_id == row.id)
            )
        ).all()
        existing_secondary = {
            a.technician_id
            for a in existing_assocs
            if not a.is_primary and a.technician_id != primary_id
        }
        removed_ids = existing_secondary - set(desired_secondary)
        if removed_ids and not is_lead:
            raise HTTPException(
                403, "Only supervisors or administrators may remove co-workers"
            )
        if removed_ids:
            await db.execute(
                delete(TicketTechnician).where(
                    TicketTechnician.ticket_id == row.id,
                    TicketTechnician.is_primary.is_(False),
                    TicketTechnician.technician_id.in_(removed_ids),
                )
            )
        added_ids = [uid for uid in desired_secondary if uid not in existing_secondary]
        added_at = now()
        for uid in added_ids:
            db.add(
                TicketTechnician(
                    ticket_id=row.id,
                    technician_id=uid,
                    assigned_at=added_at,
                    is_primary=False,
                )
            )
        if removed_ids or added_ids:
            changes["collaborator_ids"] = {
                "from": [str(u) for u in sorted(existing_secondary, key=str)],
                "to": [str(u) for u in desired_secondary],
            }

    has_active_override = (
        "active_labor_seconds" in body.model_fields_set
        and body.active_labor_seconds is not None
    )
    active_applied = False
    current_utc = now()
    current_local = local(current_utc)

    if any(
        field in body.model_fields_set
        for field in ("date_started", "time_started", "date_finished", "time_finished")
    ):
        tz = ZoneInfo(settings.BUSINESS_TIMEZONE)
        default_start_time = (
            min(time(9, 0, 0), current_local.time().replace(microsecond=0))
            if row.date_started >= current_local.date()
            else time(9, 0, 0)
        )
        cur_start_local = (
            local(row.started_at)
            if row.started_at
            else datetime.combine(row.date_started, default_start_time, tzinfo=tz)
        )
        eff_date_start = (
            body.date_started
            if "date_started" in body.model_fields_set and body.date_started
            else row.date_started
        )
        eff_time_start = (
            body.time_started
            if "time_started" in body.model_fields_set and body.time_started
            else cur_start_local.time()
        )
        started_local = datetime.combine(eff_date_start, eff_time_start, tzinfo=tz)
        started_utc = started_local.astimezone(UTC)
        if (
            "date_started" in body.model_fields_set
            or "time_started" in body.model_fields_set
        ) and started_utc > current_utc:
            raise HTTPException(422, "Start date and time cannot be in the future")

        has_finish_input = (
            "date_finished" in body.model_fields_set
            or "time_finished" in body.model_fields_set
        )
        if (
            row.resolved_at is not None
            or has_finish_input
            or row.status in ("RESL", "CLSD")
        ):
            cur_finish_local = (
                local(row.resolved_at)
                if row.resolved_at
                else datetime.combine(
                    row.date_finished or eff_date_start, eff_time_start, tzinfo=tz
                )
            )
            eff_date_finish = (
                body.date_finished
                if "date_finished" in body.model_fields_set and body.date_finished
                else (row.date_finished or eff_date_start)
            )
            eff_time_finish = (
                body.time_finished
                if "time_finished" in body.model_fields_set and body.time_finished
                else cur_finish_local.time()
            )
            finished_local = datetime.combine(
                eff_date_finish, eff_time_finish, tzinfo=tz
            )
            if finished_local < started_local:
                raise HTTPException(
                    422, "Finish date and time must not be before start date and time"
                )
            finished_utc = finished_local.astimezone(UTC)
            if has_finish_input and finished_utc > current_utc:
                raise HTTPException(422, "Finish date and time cannot be in the future")
            elapsed_sec = int((finished_utc - started_utc).total_seconds())
            if has_active_override and body.active_labor_seconds > elapsed_sec:
                raise HTTPException(
                    422, "Active labor duration cannot exceed total elapsed time"
                )
            active_sec = (
                body.active_labor_seconds if has_active_override else elapsed_sec
            )
            if has_active_override and row.active_labor_seconds != active_sec:
                changes["active_labor_seconds"] = {
                    "from": row.active_labor_seconds,
                    "to": active_sec,
                }
            row.date_finished = eff_date_finish
            row.resolved_at = finished_utc
            if row.status == "CLSD":
                row.closed_at = finished_utc
            row.active_labor_seconds = active_sec
            row.elapsed_seconds = elapsed_sec
            row.duration = Decimal(str(active_sec / 3600)).quantize(Decimal("0.0001"))
            active_applied = True
        row.date_started = eff_date_start
        row.month = eff_date_start.strftime("%B %Y")
        row.started_at = started_utc
        row.repair_started_at = started_utc
        changes["schedule_times"] = {"updated": True}

    if has_active_override and not active_applied:
        eff_elapsed = (
            row.elapsed_seconds
            if row.elapsed_seconds is not None
            else (
                int((row.resolved_at - row.started_at).total_seconds())
                if row.resolved_at and row.started_at
                else None
            )
        )
        if eff_elapsed is not None and body.active_labor_seconds > max(0, eff_elapsed):
            raise HTTPException(
                422, "Active labor duration cannot exceed total elapsed time"
            )
        if row.active_labor_seconds != body.active_labor_seconds:
            changes["active_labor_seconds"] = {
                "from": row.active_labor_seconds,
                "to": body.active_labor_seconds,
            }
        row.active_labor_seconds = body.active_labor_seconds
        if (
            row.duration is not None
            or row.resolved_at is not None
            or row.status in ("RESL", "CLSD")
        ):
            row.duration = Decimal(str(body.active_labor_seconds / 3600)).quantize(
                Decimal("0.0001")
            )

    event_time = now()
    if "resolved_risk" in body.model_fields_set:
        if body.resolved_risk is not None:
            if row.resolved_risk != body.resolved_risk or row.risk_source != "override":
                changes["resolved_risk"] = {
                    "from": row.resolved_risk,
                    "to": body.resolved_risk,
                }
                changes["risk_source"] = {"from": row.risk_source, "to": "override"}
            row.resolved_risk = body.resolved_risk
            row.risk_source = "override"
            row.risk_overridden_by_id = user.id
            row.risk_overridden_at = event_time
        else:
            cur_cat = await db.get(TaskCategory, row.task_code)
            cur_parent = (
                await db.get(TaskCategory, cur_cat.parent_code)
                if cur_cat and cur_cat.parent_code
                else None
            )
            default_risk, default_src = (
                resolve_category_risk(cur_cat, cur_parent)
                if cur_cat
                else (None, "missing")
            )
            if row.resolved_risk != default_risk or row.risk_source != default_src:
                changes["resolved_risk"] = {
                    "from": row.resolved_risk,
                    "to": default_risk,
                }
                changes["risk_source"] = {"from": row.risk_source, "to": default_src}
            row.resolved_risk = default_risk
            row.risk_source = default_src
            row.risk_overridden_by_id = None
            row.risk_overridden_at = None
    row.updated_at = event_time
    if changes:
        record_ticket_event(
            db,
            ticket_id=row.id,
            event_type="service_record_updated",
            actor_id=user.id,
            actor_name=user.full_name,
            actor_role=user.role,
            changes=changes,
            at=event_time,
        )

    await db.commit()

    await invalidate_queue_version()

    return (await enrich_ticket_views(db, [ticket_view(row)]))[0]


@router.patch("/{ticket_id}/assign", response_model=TicketOut)
async def assign_ticket(
    ticket_id: UUID,
    body: AssignInput,
    db: DB,
    user: SupervisorOrAdmin,
):

    row = await get_ticket(db, ticket_id, lock=True)

    if row.status in ("RESL", "CLSD"):
        raise HTTPException(
            409, f"Cannot reassign ticket in {row.status} status; reopen ticket first"
        )

    target_tech = await db.get(User, body.technician_id)

    if (
        not target_tech
        or target_tech.role not in ("it", "intern", "admin")
        or not target_tech.is_active
    ):
        raise HTTPException(
            422,
            "Target technician must be an active technician with IT, intern, or admin role",
        )

    if body.scheduled_date is not None:
        if body.scheduled_date < local(now()).date():
            raise HTTPException(422, "Scheduled visit date cannot be in the past")

    # Idempotent no-op if already assigned to this technician (unless also setting scheduled_date)

    if row.assigned_tech_id == target_tech.id:
        if (
            body.scheduled_date is not None
            and row.scheduled_date != body.scheduled_date
        ):
            prev_sched = row.scheduled_date
            row.scheduled_date = body.scheduled_date
            row.updated_at = now()
            record_ticket_event(
                db,
                ticket_id=row.id,
                event_type="visit_scheduled" if prev_sched is None else "rescheduled",
                actor_id=user.id,
                actor_name=user.full_name,
                actor_role=user.role,
                changes={
                    "scheduled_date": {
                        "from": str(prev_sched) if prev_sched else None,
                        "to": str(body.scheduled_date),
                    }
                },
                at=row.updated_at,
            )
            await db.commit()
            await invalidate_queue_version()

        res = ticket_view(row)

        res["technician_name"] = target_tech.full_name

        return (await enrich_ticket_views(db, [res]))[0]

    # Demote existing primary technician assignments

    tech_assignments = (
        await db.scalars(
            select(TicketTechnician).where(TicketTechnician.ticket_id == row.id)
        )
    ).all()

    target_assoc = None

    for assoc in tech_assignments:
        assoc.is_primary = False

        if assoc.technician_id == target_tech.id:
            target_assoc = assoc

    current_time = now()

    if target_assoc:
        target_assoc.is_primary = True

        target_assoc.assigned_at = current_time

    else:
        db.add(
            TicketTechnician(
                ticket_id=row.id,
                technician_id=target_tech.id,
                assigned_at=current_time,
                is_primary=True,
            )
        )

    prev_status = row.status
    prev_tech = row.assigned_tech_id
    prev_sched = row.scheduled_date
    if row.status == "OPEN":
        row.status = "PROG"

        row.started_at = current_time

    if body.scheduled_date is not None:
        row.scheduled_date = body.scheduled_date

    row.assigned_tech_id = target_tech.id
    if prev_status == "OPEN":
        await open_work_interval(db, row.id, target_tech.id, current_time)
    elif not row.is_paused:
        await close_open_work_interval(db, row.id, current_time)
        await open_work_interval(db, row.id, target_tech.id, current_time)

    row.updated_at = current_time

    assign_changes: dict = {
        "assigned_tech_id": {
            "from": str(prev_tech) if prev_tech else None,
            "to": str(target_tech.id),
        }
    }
    if prev_status != row.status:
        assign_changes["status"] = {"from": prev_status, "to": row.status}
    if body.scheduled_date is not None and prev_sched != body.scheduled_date:
        assign_changes["scheduled_date"] = {
            "from": str(prev_sched) if prev_sched else None,
            "to": str(body.scheduled_date),
        }

    record_ticket_event(
        db,
        ticket_id=row.id,
        event_type="assigned",
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=user.role,
        changes=assign_changes,
        at=current_time,
    )

    await db.flush()
    if prev_tech and prev_tech != target_tech.id:
        await sync_technician_availability(db, prev_tech, current_time)
    await sync_technician_availability(db, target_tech.id, current_time)
    await db.commit()

    await invalidate_queue_version()

    notify_status = await _notify_assigned(row, target_tech.full_name)

    res = ticket_view(row)

    res["technician_name"] = target_tech.full_name
    res["notification_status"] = notify_status

    return (await enrich_ticket_views(db, [res]))[0]


@router.patch("/{ticket_id}/status", response_model=TicketOut)
async def status_ticket(ticket_id: UUID, body: StatusInput, db: DB, user: CurrentUser):

    row = await get_ticket(db, ticket_id, lock=True)
    prev_status = row.status
    prev_mode = row.mode
    prev_task = row.task_code
    prev_risk = row.resolved_risk
    prev_risk_source = row.risk_source

    closure_url: str | None = None
    closure_token_to_send: str | None = None
    notify_status: Literal["sent", "skipped_no_email", "delivery_failed"] | None = None

    if row.status == "OPEN" and body.status == "PROG":
        if user.role == "intern":
            raise HTTPException(
                403, f"Role '{user.role}' cannot claim tickets directly from the queue"
            )

        await claim(db, row, user)

        row.mode = body.mode or row.mode

    elif row.status == "PROG" and body.status == "PROG":
        enforce_ticket_mutation_scope(row, user)

        if body.mode:
            row.mode = body.mode

    elif (row.status == "PROG" or row.status == "RESL") and body.status == "RESL":
        enforce_ticket_mutation_scope(row, user)

        if not (body.mode or row.mode):
            raise HTTPException(422, "Support mode is required at resolution")

        row.mode = body.mode or row.mode

        token = secrets.token_urlsafe(32)
        row.closure_token_hash = digest(token)
        row.closure_token_expires_at = now() + timedelta(hours=1)

        if row.status == "PROG":
            row.resolved_at = now()
            row.date_finished = local(row.resolved_at).date()
            row.auto_close_at = row.resolved_at + timedelta(hours=1)
            row.closure_reason = None
            if not row.is_paused:
                await close_open_work_interval(db, row.id, row.resolved_at)
            elapsed_sec = max(
                0, int(round((row.resolved_at - row.started_at).total_seconds()))
            )
            active_sec = await compute_active_labor_seconds(db, row)
            row.is_paused = False
            row.paused_at = None
            reset_pause_reminders(row)
            row.elapsed_seconds = elapsed_sec
            row.active_labor_seconds = active_sec
            row.duration = Decimal(str(active_sec / 3600)).quantize(Decimal("0.0001"))

        closure_token_to_send = token
        row.status = "RESL"

        if settings.ENVIRONMENT != "production" and row.requester_contact_enc:
            closure_url = mail.build_closure_url(row.ticket_code, str(row.id), token)
    elif row.status == "RESL" and body.status == "CLSD":
        if user.role not in ("admin", "supervisor"):
            raise HTTPException(
                403,
                "Requester confirmation, supervisor, or administrator override required",
            )

        if now() - row.updated_at < timedelta(hours=1):
            raise HTTPException(
                409, "Administrator override requires 1 hour of inactivity"
            )

        row.status = "CLSD"

        row.closure_token_hash = None

        row.closure_token_expires_at = None

        row.auto_close_at = None

        override_time = now()

        row.closure_reason = "admin_override"

        row.user_confirmed_at = override_time

        row.closed_at = override_time

        row.updated_at = override_time

    elif row.status in ("RESL", "CLSD") and body.status == "PROG":
        if user.role not in ("admin", "supervisor") and row.assigned_tech_id != user.id:
            raise HTTPException(
                403,
                "Only the assigned technician, supervisor, or administrator can reopen this ticket",
            )
        closed_ref = row.closed_at or row.user_confirmed_at or row.updated_at
        if row.status == "CLSD" and (now() - closed_ref > timedelta(hours=1)):
            raise HTTPException(
                409,
                "Tickets closed over 1 hour ago cannot be reopened; create a new linked ticket",
            )

        reopen_at = now()
        apply_reopen_reset(row, reopen_at)
        await open_work_interval(db, row.id, row.assigned_tech_id, reopen_at)
    else:
        raise HTTPException(409, "Invalid status transition")

    if body.task_code or body.subcategory_code:
        if user.role not in ("admin", "supervisor") and (
            (row.assigned_tech_id and row.assigned_tech_id != user.id)
            or (user.role == "intern" and row.assigned_tech_id != user.id)
        ):
            raise HTTPException(
                403,
                "Only the assigned technician, supervisor, or administrator may modify task classification",
            )

        selected_cat, parent_cat = await validate_ticket_classification(
            db,
            task_code=body.task_code or row.task_code,
            subcategory_code=body.subcategory_code,
            is_public=False,
        )
        row.task_code = selected_cat.code
        if row.risk_source != "override":
            row.resolved_risk, row.risk_source = resolve_category_risk(
                selected_cat, parent_cat
            )

    if not (prev_status == "OPEN" and row.status == "PROG"):
        status_changes: dict = {}
        if prev_status != row.status:
            status_changes["status"] = {"from": prev_status, "to": row.status}
        if prev_mode != row.mode:
            status_changes["mode"] = {"from": prev_mode, "to": row.mode}
        if prev_task != row.task_code:
            status_changes["task_code"] = {"from": prev_task, "to": row.task_code}
        if prev_risk != row.resolved_risk:
            status_changes["resolved_risk"] = {
                "from": prev_risk,
                "to": row.resolved_risk,
            }
        if prev_risk_source != row.risk_source:
            status_changes["risk_source"] = {
                "from": prev_risk_source,
                "to": row.risk_source,
            }
        if status_changes:
            record_ticket_event(
                db,
                ticket_id=row.id,
                event_type="status_changed",
                actor_id=user.id,
                actor_name=user.full_name,
                actor_role=user.role,
                changes=status_changes,
            )

    await db.flush()
    if prev_status != row.status:
        await sync_technician_availability(db, row.assigned_tech_id)
    await db.commit()

    await invalidate_queue_version()

    if prev_status == "OPEN" and row.status == "PROG":
        notify_status = await _notify_assigned(row, user.full_name)
    elif closure_token_to_send is not None:
        notify_status = await _deliver_closure_mail(row, closure_token_to_send)

    response_data = (await enrich_ticket_views(db, [ticket_view(row)]))[0]

    if closure_url is not None:
        response_data["closure_url"] = closure_url
    if notify_status is not None:
        response_data["notification_status"] = notify_status

    return response_data


@router.post("/{ticket_id}/reissue-verification")
async def reissue_verification(ticket_id: UUID, db: DB, user: CurrentUser):

    if user.role == "supervisor":
        raise HTTPException(
            403, "Supervisor role does not have operational verification permissions"
        )

    row = await get_ticket(db, ticket_id, lock=True)

    if (
        user.role != "admin"
        and row.assigned_tech_id
        and row.assigned_tech_id != user.id
    ):
        raise HTTPException(
            403,
            "Only the assigned technician or administrator may reissue verification",
        )

    if row.status != "RESL":
        raise HTTPException(
            400, "Verification link can only be generated for resolved tickets"
        )

    token = secrets.token_urlsafe(32)

    row.closure_token_hash = digest(token)

    row.closure_token_expires_at = now() + timedelta(hours=1)

    row.updated_at = now()

    # Return closure_url to the authorized assigned tech / admin so Viber/chat
    # validation links work in production and when requester email is unset.
    closure_url = mail.build_closure_url(row.ticket_code, str(row.id), token)

    record_ticket_event(
        db,
        ticket_id=row.id,
        event_type="verification_reissued",
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=user.role,
        changes={
            "has_email": {
                "from": bool(row.requester_contact_enc),
                "to": bool(row.requester_contact_enc),
            },
        },
    )

    await db.commit()

    await invalidate_queue_version()

    notify_status = await _deliver_closure_mail(row, token)

    return {
        "ticket_code": row.ticket_code,
        "status": row.status,
        "closure_url": closure_url,
        "notification_status": notify_status,
    }


@router.post("/{ticket_id}/confirm-closure", response_model=TicketOut)
async def confirm(ticket_id: UUID, body: ClosureInput, request: Request, db: DB):

    await rate_limit("closure:" + digest(client_ip(request)), 10, 60)

    row = await get_ticket(db, ticket_id, lock=True)

    if row.status == "CLSD":
        raise HTTPException(400, "Ticket is already closed")

    if row.status != "RESL":
        raise HTTPException(400, f"Ticket cannot be confirmed in status {row.status}")

    if (row.closure_token_expires_at and now() > row.closure_token_expires_at) or (
        not row.closure_token_expires_at
        and row.resolved_at
        and (now() - row.resolved_at > timedelta(hours=1))
    ):
        raise HTTPException(
            410, "Closure verification token has expired (1-hour window)"
        )

    staff_user, emp_claims = await get_requester_identity(request, db)

    # Issue 1: Preserve employee sign-off semantics.

    # Assigned staff cannot close tickets merely because they are authenticated.

    # Administrative override is strictly separate (via PATCH /tickets/{id}/status by Admin after 1h).

    # confirm-closure is strictly for employee sign-off requiring verified employee closure credentials.

    if staff_user:
        raise HTTPException(
            403,
            "Staff cannot perform employee sign-off; administrative override requires administrator role after 1 hour via status update",
        )

    token_valid = False
    confirm_emp = None
    delegation = None

    if body.token:
        if row.closure_token_hash and secrets.compare_digest(
            row.closure_token_hash, digest(body.token)
        ):
            token_valid = True
            if row.employee_id:
                confirm_emp = await db.get(Employee, row.employee_id)
    elif emp_claims:
        confirm_emp, delegation = await resolve_ticket_access_claims(
            db, row, emp_claims, action="confirm"
        )
        token_valid = True

    if not token_valid:
        raise HTTPException(400, "Invalid or consumed closure token")

    prev_status = row.status
    confirm_time = now()
    confirming_name = await resolve_delegation_actor_name(
        db, delegation, confirm_emp, row.requester_name
    )

    row.status = "CLSD"
    row.closure_token_hash = None
    row.closure_token_expires_at = None
    row.auto_close_at = None
    row.closure_reason = "requester_confirmed"
    row.user_confirmed_at = confirm_time
    row.closed_at = confirm_time
    row.confirmed_by_employee_id = confirm_emp.id if confirm_emp else None
    row.confirmed_by_name = confirming_name
    row.confirmed_via_delegation_id = delegation.id if delegation else None
    row.updated_at = confirm_time

    event_changes: dict = {
        "status": {"from": prev_status, "to": "CLSD"},
        "confirmed_by": confirming_name,
        "represented_requester": row.requester_name,
    }
    if delegation:
        event_changes["delegation_id"] = str(delegation.id)

    record_ticket_event(
        db,
        ticket_id=row.id,
        event_type="closure_confirmed",
        actor_id=None,
        actor_name=confirming_name,
        actor_role="delegate" if delegation else "employee",
        changes=event_changes,
        at=confirm_time,
    )

    if body.remarks and body.remarks.strip():
        sender_name = (
            f"{confirming_name} (on behalf of {row.requester_name})"
            if delegation
            else confirming_name
        )
        sender_role = "delegate" if delegation else "employee"

        remarks_comment = TicketComment(
            ticket_id=ticket_id,
            user_id=None,
            author_name=sender_name,
            author_role=sender_role,
            body_enc=encrypt(
                f"✅ Closure Sign-Off Verified:\nRemarks: {body.remarks.strip()}"
            ),
            is_internal=False,
        )

        db.add(remarks_comment)

    await db.commit()

    await invalidate_queue_version()

    tech_name = None

    if row.assigned_tech_id:
        tech = await db.get(User, row.assigned_tech_id)

        if tech:
            tech_name = tech.full_name

    emp_num = None

    if row.employee_id:
        emp = await db.get(Employee, row.employee_id)

        if emp:
            emp_num = emp.employee_id

    res = ticket_view(row, employee_id_number=emp_num)

    if tech_name:
        res["technician_name"] = tech_name

    return (await enrich_ticket_views(db, [res]))[0]


@router.post("/{ticket_id}/reopen", response_model=TicketOut)
async def reopen(ticket_id: UUID, body: ReopenInput, request: Request, db: DB):

    await rate_limit("reopen:" + digest(client_ip(request)), 10, 60)

    row = await get_ticket(db, ticket_id, lock=True)

    if row.status not in ("RESL", "CLSD"):
        raise HTTPException(409, f"Ticket in status {row.status} cannot be reopened")

    closed_ref = row.closed_at or row.user_confirmed_at or row.updated_at
    if row.status == "CLSD" and (now() - closed_ref > timedelta(hours=1)):
        raise HTTPException(
            409,
            "Tickets closed over 1 hour ago cannot be reopened; create a new linked ticket",
        )

    staff_user, emp_claims = await get_requester_identity(request, db)

    authorized = False
    reopen_emp = None
    delegation = None

    if staff_user:
        if (
            staff_user.role not in ("admin", "supervisor")
            and row.assigned_tech_id != staff_user.id
        ):
            raise HTTPException(
                403,
                "Only the assigned technician, supervisor, or administrator can reopen this ticket",
            )

        authorized = True

    elif body.token:
        # Check expiry

        if (row.closure_token_expires_at and now() > row.closure_token_expires_at) or (
            not row.closure_token_expires_at
            and row.resolved_at
            and (now() - row.resolved_at > timedelta(hours=1))
        ):
            raise HTTPException(
                410, "Closure verification token has expired (1-hour window)"
            )

        # Check valid/rotated

        if not row.closure_token_hash or not secrets.compare_digest(
            row.closure_token_hash, digest(body.token)
        ):
            raise HTTPException(400, "Invalid or rotated verification token")

        authorized = True

    elif emp_claims:
        reopen_emp, delegation = await resolve_ticket_access_claims(
            db, row, emp_claims, action="reopen"
        )
        authorized = True

    if not authorized:
        raise HTTPException(403, "Not authorized to reopen this ticket")

    if staff_user:
        sender_name = staff_user.full_name
        sender_role = "it"
        event_actor_role = staff_user.role
    elif delegation:
        delegate_name = await resolve_delegation_actor_name(
            db, delegation, reopen_emp, row.requester_name
        )
        sender_name = f"{delegate_name} (on behalf of {row.requester_name})"
        sender_role = "delegate"
        event_actor_role = "delegate"
    else:
        sender_name = row.requester_name
        sender_role = "employee"
        event_actor_role = "employee"

    comment_item = TicketComment(
        ticket_id=ticket_id,
        user_id=staff_user.id if staff_user else None,
        author_name=sender_name,
        author_role=sender_role,
        body_enc=encrypt(
            f"⚠️ TICKET REOPENED: Issue persists after resolution attempt.\nReason: {body.reason.strip()}"
        ),
        is_internal=False,
    )

    db.add(comment_item)

    prev_status = row.status
    reopen_time = now()
    apply_reopen_reset(row, reopen_time)

    await open_work_interval(db, row.id, row.assigned_tech_id, reopen_time)

    reopen_changes: dict = {"status": {"from": prev_status, "to": "PROG"}}
    if delegation:
        reopen_changes["represented_requester"] = row.requester_name
        reopen_changes["delegation_id"] = str(delegation.id)

    record_ticket_event(
        db,
        ticket_id=row.id,
        event_type="reopened",
        actor_id=staff_user.id if staff_user else None,
        actor_name=sender_name,
        actor_role=event_actor_role,
        changes=reopen_changes,
        at=reopen_time,
    )

    await db.flush()
    await sync_technician_availability(db, row.assigned_tech_id, reopen_time)
    await db.commit()

    await invalidate_queue_version()

    tech_name = None

    if row.assigned_tech_id:
        tech = await db.get(User, row.assigned_tech_id)

        if tech:
            tech_name = tech.full_name

    emp_num = None

    if row.employee_id:
        emp = await db.get(Employee, row.employee_id)

        if emp:
            emp_num = emp.employee_id

    res = ticket_view(row, employee_id_number=emp_num)

    if tech_name:
        res["technician_name"] = tech_name

    return (await enrich_ticket_views(db, [res]))[0]


@router.post("/{ticket_id}/comments", status_code=201, response_model=CommentOut)
async def comment(
    ticket_id: UUID,
    body: CommentInput,
    request: Request,
    db: DB,
):

    row = await get_ticket(db, ticket_id, lock=True)

    staff_user, emp_claims = await get_requester_identity(request, db)

    if not staff_user and not emp_claims:
        raise HTTPException(401, "Authentication required to post comments")

    if staff_user:
        if row.assigned_tech_id and row.assigned_tech_id != staff_user.id:
            raise HTTPException(
                403,
                "Only the assigned technician may comment on this ticket",
            )

        user_id = staff_user.id

        author_name = staff_user.full_name

        author_role = staff_user.role

        is_internal = body.is_internal

    else:
        comment_emp, delegation = await resolve_ticket_access_claims(
            db, row, emp_claims, action="comment"
        )

        user_id = None
        if delegation:
            delegate_name = await resolve_delegation_actor_name(
                db, delegation, comment_emp, row.requester_name
            )
            author_name = f"{delegate_name} (on behalf of {row.requester_name})"
        else:
            author_name = row.requester_name
        author_role = "delegate" if delegation else "employee"
        is_internal = False

    row.updated_at = now()

    item = TicketComment(
        ticket_id=ticket_id,
        user_id=user_id,
        author_name=author_name,
        author_role=author_role,
        body_enc=encrypt(body.body),
        is_internal=is_internal,
    )

    db.add(item)

    await db.commit()

    await invalidate_queue_version()

    return CommentOut(
        id=item.id,
        body=body.body,
        is_internal=is_internal,
        user_id=user_id,
        author_name=author_name,
        author_role=author_role,
        created_at=item.created_at,
    )


@router.get("/{ticket_id}/comments", response_model=list[CommentOut])
async def comments(
    ticket_id: UUID,
    request: Request,
    db: DB,
    order: Literal["asc", "desc"] = Query("asc"),
    offset: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=200),
):

    ticket = await get_ticket(db, ticket_id)

    staff_user, emp_claims = await get_requester_identity(request, db)

    if not staff_user and not emp_claims:
        raise HTTPException(401, "Authentication required to view comments")

    if staff_user:
        enforce_ticket_read_scope(ticket, staff_user)

    # Base filters

    filters = [TicketComment.ticket_id == ticket_id]

    if not staff_user:
        await resolve_ticket_access_claims(db, ticket, emp_claims, action="comment")

        # Exclude internal notes before sorting and paging
        filters.append(TicketComment.is_internal.is_(False))

    query = select(TicketComment).where(*filters)

    # Stable tie-breaking order on (created_at, id)

    if order == "desc":
        query = query.order_by(TicketComment.created_at.desc(), TicketComment.id.desc())

    else:
        query = query.order_by(TicketComment.created_at.asc(), TicketComment.id.asc())

    # Bounded paging applied after scope filtering

    query = query.offset(offset).limit(limit)

    rows = (await db.scalars(query)).all()

    user_ids = {r.user_id for r in rows if r.user_id}

    user_map = {}

    if user_ids:
        users = (await db.scalars(select(User).where(User.id.in_(user_ids)))).all()

        user_map = {u.id: u.full_name for u in users}

    result = []

    for row in rows:
        author = row.author_name or (
            user_map.get(row.user_id) if row.user_id else "IT Support"
        )

        result.append(
            CommentOut(
                id=row.id,
                body=decrypt(row.body_enc),
                is_internal=row.is_internal,
                user_id=row.user_id,
                author_name=author,
                author_role=row.author_role,
                created_at=row.created_at,
            )
        )

    return result


@router.post("/{ticket_id}/attachments", status_code=201)
async def upload(ticket_id: UUID, file: UploadFile, db: DB, user: CurrentUser):

    row = await get_ticket(db, ticket_id, lock=True)

    enforce_ticket_mutation_scope(row, user)

    content = await file.read(settings.MAX_ATTACHMENT_BYTES + 1)

    if not content or len(content) > settings.MAX_ATTACHMENT_BYTES:
        raise HTTPException(413, "Attachment must contain 1 byte to 5 MiB")

    if file.content_type not in (
        "image/png",
        "image/jpeg",
        "application/pdf",
        "text/plain",
    ):
        raise HTTPException(
            415, "Only PNG, JPEG, PDF and plain text attachments are supported"
        )

    name = (file.filename or "attachment").replace("\\", "/").split("/")[-1]

    if len(name) > 150 or any(ord(ch) < 32 for ch in name):
        raise HTTPException(422, "Invalid file name")

    item = TicketAttachment(
        ticket_id=ticket_id,
        user_id=user.id,
        file_name=name,
        mime_type=file.content_type,
        file_size=len(content),
        content_enc=encrypt_bytes(content),
    )

    db.add(item)

    row.updated_at = now()

    await db.commit()

    await invalidate_queue_version()

    return {"id": item.id, "file_name": name, "file_size": item.file_size}


@router.get("/{ticket_id}/attachments")
async def attachments(ticket_id: UUID, db: DB, user: CurrentUser):

    ticket = await get_ticket(db, ticket_id)

    enforce_ticket_read_scope(ticket, user)

    rows = (
        (
            await db.execute(
                select(
                    TicketAttachment.id,
                    TicketAttachment.file_name,
                    TicketAttachment.mime_type,
                    TicketAttachment.file_size,
                ).where(TicketAttachment.ticket_id == ticket_id)
            )
        )
        .mappings()
        .all()
    )

    return rows


@router.get("/{ticket_id}/attachments/{attachment_id}")
async def download(ticket_id: UUID, attachment_id: UUID, db: DB, user: CurrentUser):

    item = await db.get(TicketAttachment, attachment_id)

    if not item or item.ticket_id != ticket_id:
        raise HTTPException(404, "Attachment not found")

    ticket = await get_ticket(db, ticket_id)

    enforce_ticket_read_scope(ticket, user)

    return Response(
        content=decrypt_bytes(item.content_enc),
        media_type="application/octet-stream",
        headers={
            "Content-Disposition": "attachment; filename*=UTF-8''"
            + quote(item.file_name),
            "X-Content-Type-Options": "nosniff",
        },
    )


@router.get("/{ticket_id}/delegations", response_model=list[DelegationOut])
async def list_delegations(ticket_id: UUID, request: Request, db: DB):
    ticket = await get_ticket(db, ticket_id)
    staff_user, emp_claims = await get_requester_identity(request, db)
    if staff_user:
        enforce_ticket_read_scope(ticket, staff_user)
    else:
        await require_delegation_manager(db, ticket, None, emp_claims)

    rows = (
        await db.scalars(
            select(TicketDelegation)
            .where(TicketDelegation.ticket_id == ticket_id)
            .order_by(TicketDelegation.created_at.desc(), TicketDelegation.id.desc())
        )
    ).all()
    emp_ids = {r.delegate_employee_id for r in rows if r.delegate_employee_id}
    req_ids = {r.delegate_requester_id for r in rows if r.delegate_requester_id}
    emp_map: dict[UUID, Employee] = {}
    req_map: dict[UUID, Requester] = {}
    if emp_ids:
        emps = (
            await db.scalars(select(Employee).where(Employee.id.in_(emp_ids)))
        ).all()
        emp_map = {e.id: e for e in emps}
    if req_ids:
        reqs = (
            await db.scalars(select(Requester).where(Requester.id.in_(req_ids)))
        ).all()
        req_map = {req.id: req for req in reqs}
    return [
        build_delegation_out(
            r,
            emp_map.get(r.delegate_employee_id) if r.delegate_employee_id else None,
            req_map.get(r.delegate_requester_id) if r.delegate_requester_id else None,
        )
        for r in rows
    ]


@router.post("/{ticket_id}/delegations", status_code=201, response_model=DelegationOut)
async def grant_delegation(
    ticket_id: UUID, body: DelegationCreate, request: Request, db: DB
):
    ticket = await get_ticket(db, ticket_id, lock=True)
    staff_user, emp_claims = await get_requester_identity(request, db)
    owner_emp = await require_delegation_manager(db, ticket, staff_user, emp_claims)

    grant_time = now()
    if body.expires_at and body.expires_at <= grant_time:
        raise HTTPException(422, "Delegation expires_at must be in the future")

    delegate_emp: Employee | None = None
    delegate_req: Requester | None = None
    raw_emp_num = (body.delegate_employee_number or "").strip()
    raw_ext_ref = (body.delegate_external_ref or "").strip()

    if (
        body.delegate_requester_id
        or raw_ext_ref
        or (raw_emp_num and not raw_emp_num.isdigit())
    ):
        target_ref = (raw_ext_ref or raw_emp_num).upper()
        if body.delegate_requester_id:
            delegate_req = await db.scalar(
                select(Requester).where(
                    Requester.id == body.delegate_requester_id,
                    Requester.requester_type == "nonemployee",
                    Requester.is_active.is_(True),
                )
            )
        else:
            delegate_req = await db.scalar(
                select(Requester).where(
                    Requester.requester_type == "nonemployee",
                    Requester.external_ref.is_not(None),
                    func.upper(Requester.external_ref) == target_ref,
                    Requester.is_active.is_(True),
                )
            )
        if not delegate_req:
            raise HTTPException(404, "Delegate non-employee not found or inactive")
    else:
        if body.delegate_employee_id:
            delegate_emp = await db.scalar(
                select(Employee).where(
                    Employee.id == body.delegate_employee_id,
                    Employee.is_active.is_(True),
                )
            )
        else:
            delegate_emp = await db.scalar(
                select(Employee).where(
                    Employee.employee_id == raw_emp_num,
                    Employee.is_active.is_(True),
                )
            )
        if not delegate_emp:
            raise HTTPException(404, "Delegate employee not found or inactive")

    dup_filter = (
        TicketDelegation.delegate_employee_id == delegate_emp.id
        if delegate_emp
        else TicketDelegation.delegate_requester_id == delegate_req.id
    )
    existing = (
        await db.scalars(
            select(TicketDelegation).where(
                TicketDelegation.ticket_id == ticket.id,
                dup_filter,
                TicketDelegation.revoked_at.is_(None),
            )
        )
    ).all()
    if any(delegation_is_active(d, grant_time) for d in existing):
        raise HTTPException(409, "Active delegation already exists for this delegate")

    delegation = TicketDelegation(
        ticket_id=ticket.id,
        requester_id=ticket.requester_id,
        delegate_employee_id=delegate_emp.id if delegate_emp else None,
        delegate_requester_id=delegate_req.id if delegate_req else None,
        can_track=body.can_track,
        can_confirm=body.can_confirm,
        expires_at=body.expires_at,
        granted_by_user_id=staff_user.id if staff_user else None,
        granted_by_employee_id=owner_emp.id if owner_emp else None,
        created_at=grant_time,
    )
    db.add(delegation)
    await db.flush()

    record_ticket_event(
        db,
        ticket_id=ticket.id,
        event_type="delegation_granted",
        actor_id=staff_user.id if staff_user else None,
        actor_name=staff_user.full_name if staff_user else owner_emp.full_name,
        actor_role=staff_user.role if staff_user else "employee",
        changes={
            "delegation_id": str(delegation.id),
            "delegate_employee_id": delegate_emp.employee_id if delegate_emp else None,
            "delegate_external_ref": delegate_req.external_ref
            if delegate_req
            else None,
            "delegate_name": (
                delegate_emp.full_name if delegate_emp else delegate_req.full_name
            ),
            "can_track": body.can_track,
            "can_confirm": body.can_confirm,
            "represented_requester": ticket.requester_name,
        },
        at=grant_time,
    )
    await db.commit()
    await db.refresh(delegation)
    return build_delegation_out(delegation, delegate_emp, delegate_req)


@router.delete("/{ticket_id}/delegations/{delegation_id}", response_model=DelegationOut)
async def revoke_delegation(
    ticket_id: UUID, delegation_id: UUID, request: Request, db: DB
):
    ticket = await get_ticket(db, ticket_id, lock=True)
    staff_user, emp_claims = await get_requester_identity(request, db)
    owner_emp = await require_delegation_manager(db, ticket, staff_user, emp_claims)

    delegation = await db.get(TicketDelegation, delegation_id)
    if not delegation or delegation.ticket_id != ticket.id:
        raise HTTPException(404, "Delegation not found")
    if delegation.revoked_at is not None:
        raise HTTPException(409, "Delegation has already been revoked")

    revoke_time = now()
    delegation.revoked_at = revoke_time
    delegate_emp = (
        await db.get(Employee, delegation.delegate_employee_id)
        if delegation.delegate_employee_id
        else None
    )
    delegate_req = (
        await db.get(Requester, delegation.delegate_requester_id)
        if delegation.delegate_requester_id
        else None
    )
    delegate_name = (
        delegate_emp.full_name
        if delegate_emp
        else (delegate_req.full_name if delegate_req else None)
    )

    record_ticket_event(
        db,
        ticket_id=ticket.id,
        event_type="delegation_revoked",
        actor_id=staff_user.id if staff_user else None,
        actor_name=staff_user.full_name if staff_user else owner_emp.full_name,
        actor_role=staff_user.role if staff_user else "employee",
        changes={
            "delegation_id": str(delegation.id),
            "delegate_name": delegate_name,
            "represented_requester": ticket.requester_name,
        },
        at=revoke_time,
    )
    await db.commit()
    await db.refresh(delegation)
    return build_delegation_out(delegation, delegate_emp, delegate_req)


@router.post("/link-requester", response_model=LinkTicketRequesterOut)
async def link_ticket_requester(
    body: LinkTicketRequesterInput,
    db: DB,
    user: Annotated[User, Depends(require_roles("it", "supervisor", "admin"))],
):
    anchor = await get_ticket(db, body.ticket_id, lock=True)
    if anchor.requester_id is not None:
        raise HTTPException(409, "Ticket is already linked to a requester")

    target_emp: Employee | None = None
    target_req: Requester | None = None
    if body.target_kind == "employee":
        target_emp = await db.get(Employee, body.target_id)
        if not target_emp:
            raise HTTPException(404, "Employee not found")
        if not target_emp.is_active:
            raise HTTPException(409, "Cannot link tickets to an inactive employee")
        target_req = await ensure_employee_requester(db, target_emp)
    else:
        target_req = await db.get(Requester, body.target_id)
        if not target_req:
            raise HTTPException(404, "Requester not found")
        if not target_req.is_active:
            raise HTTPException(409, "Cannot link tickets to an inactive requester")
        if target_req.employee_record_id:
            target_emp = await db.get(Employee, target_req.employee_record_id)

    if body.batch_matching_scope:
        targets = list(
            (
                await db.scalars(
                    select(Ticket)
                    .where(
                        Ticket.requester_id.is_(None),
                        func.lower(Ticket.requester_name)
                        == anchor.requester_name.strip().lower(),
                        Ticket.company_id == anchor.company_id,
                        Ticket.location_id == anchor.location_id,
                        Ticket.department_id == anchor.department_id,
                    )
                    .with_for_update()
                )
            ).all()
        )
    else:
        targets = [anchor]

    contact_email = (
        target_emp.email
        if target_emp and target_emp.email
        else (target_req.email if target_req and target_req.email else None)
    )
    event_time = now()
    for t in targets:
        prev_name = t.requester_name
        t.requester_id = target_req.id
        t.employee_id = target_emp.id if target_emp else None
        t.requester_name = target_req.full_name
        if contact_email:
            t.requester_contact_enc = encrypt(contact_email)
        record_ticket_event(
            db,
            ticket_id=t.id,
            event_type="requester_linked",
            actor_id=user.id,
            actor_name=user.full_name,
            actor_role=user.role,
            changes={
                "requester_id": {"from": None, "to": str(target_req.id)},
                "requester_name": {"from": prev_name, "to": target_req.full_name},
            },
            at=event_time,
        )

    await db.commit()
    await invalidate_queue_version()
    return LinkTicketRequesterOut(
        linked_count=len(targets),
        ticket_ids=[t.id for t in targets],
        requester_id=target_req.id,
        employee_id=target_emp.id if target_emp else None,
        requester_name=target_req.full_name,
    )


@router.patch("/{ticket_id}/requester", response_model=TicketOut)
async def reassign_ticket_requester(
    ticket_id: UUID,
    body: ReassignTicketRequesterInput,
    db: DB,
    user: Annotated[User, Depends(require_roles("it", "supervisor", "admin"))],
):
    row = await get_ticket(db, ticket_id, lock=True)
    if row.status == "CLSD" and user.role not in ("supervisor", "admin"):
        raise HTTPException(
            403, "Only supervisors or administrators may reassign closed tickets"
        )
    enforce_ticket_mutation_scope(row, user)

    target_emp: Employee | None = None
    target_req: Requester | None = None
    if body.target_kind == "employee":
        target_emp = await db.get(Employee, body.target_id)
        if not target_emp:
            raise HTTPException(404, "Employee not found")
        if not target_emp.is_active:
            raise HTTPException(409, "Cannot reassign ticket to an inactive employee")
        target_req = await ensure_employee_requester(db, target_emp)
    else:
        target_req = await db.get(Requester, body.target_id)
        if not target_req:
            raise HTTPException(404, "Requester not found")
        if not target_req.is_active:
            raise HTTPException(409, "Cannot reassign ticket to an inactive requester")
        if target_req.employee_record_id:
            target_emp = await db.get(Employee, target_req.employee_record_id)

    if row.requester_id == target_req.id:
        raise HTTPException(409, "Ticket is already assigned to this requester")

    new_company_id = target_emp.company_id if target_emp else target_req.company_id
    new_location_id = target_emp.location_id if target_emp else target_req.location_id
    new_department_id = (
        target_emp.department_id if target_emp else target_req.department_id
    )
    loc_dept_ok = await db.scalar(
        select(LocationDepartment).where(
            LocationDepartment.location_id == new_location_id,
            LocationDepartment.department_id == new_department_id,
        )
    )
    if not loc_dept_ok:
        raise HTTPException(
            422,
            "Target requester's location and department pair is not configured",
        )

    prev_emp_id = row.employee_id
    prev_req_id = row.requester_id
    prev_req_name = row.requester_name
    prev_reporter_emp_id = row.reporter_employee_id
    prev_reporter_name = row.reporter_name
    prev_company_id = row.company_id
    prev_location_id = row.location_id
    prev_department_id = row.department_id
    prev_had_contact = bool(row.requester_contact_enc)

    event_time = now()

    # Keep existing Reported By unless empty or explicitly replaced.
    if (
        row.reporter_employee_id is None and not row.reporter_name
    ) or body.replace_reporter:
        row.reporter_employee_id = prev_emp_id
        row.reporter_name = prev_req_name

    # Avoid listing the newly assigned requester as reporting on behalf of themselves.
    if target_emp and row.reporter_employee_id == target_emp.id:
        row.reporter_employee_id = None
        row.reporter_name = None

    new_email = (
        target_emp.email
        if target_emp and target_emp.email
        else (target_req.email if target_req.email else None)
    )

    row.requester_id = target_req.id
    row.employee_id = target_emp.id if target_emp else None
    row.requester_name = target_req.full_name
    row.company_id = new_company_id
    row.location_id = new_location_id
    row.department_id = new_department_id
    row.requester_contact_enc = encrypt(new_email) if new_email else None
    row.updated_at = event_time

    closure_token_rotated = False
    if row.status == "RESL":
        new_token = secrets.token_urlsafe(32)
        row.closure_token_hash = digest(new_token)
        row.closure_token_expires_at = event_time + timedelta(hours=1)
        closure_token_rotated = True

    created_delegation_id: str | None = None
    if body.grant_reporter_confirm and (prev_emp_id or prev_req_id):
        del_emp: Employee | None = None
        del_req: Requester | None = None
        if prev_emp_id and prev_emp_id != row.employee_id:
            cand = await db.get(Employee, prev_emp_id)
            if cand and cand.is_active:
                del_emp = cand
        elif prev_req_id and prev_req_id != row.requester_id:
            cand_req = await db.get(Requester, prev_req_id)
            if cand_req and cand_req.is_active:
                if cand_req.employee_record_id:
                    cand_emp = await db.get(Employee, cand_req.employee_record_id)
                    if (
                        cand_emp
                        and cand_emp.is_active
                        and cand_emp.id != row.employee_id
                    ):
                        del_emp = cand_emp
                else:
                    del_req = cand_req

        if del_emp or del_req:
            target_filter = (
                TicketDelegation.delegate_employee_id == del_emp.id
                if del_emp
                else TicketDelegation.delegate_requester_id == del_req.id
            )
            existing = (
                await db.scalars(
                    select(TicketDelegation).where(
                        TicketDelegation.ticket_id == row.id,
                        target_filter,
                        TicketDelegation.revoked_at.is_(None),
                    )
                )
            ).all()
            active_existing = next(
                (d for d in existing if delegation_is_active(d, event_time)), None
            )
            if active_existing:
                if not active_existing.can_confirm:
                    active_existing.can_track = True
                    active_existing.can_confirm = True
                created_delegation_id = str(active_existing.id)
            else:
                new_del = TicketDelegation(
                    ticket_id=row.id,
                    requester_id=row.requester_id,
                    delegate_employee_id=del_emp.id if del_emp else None,
                    delegate_requester_id=del_req.id if del_req else None,
                    can_track=True,
                    can_confirm=True,
                    granted_by_user_id=user.id,
                    created_at=event_time,
                )
                db.add(new_del)
                await db.flush()
                created_delegation_id = str(new_del.id)

    changes: dict = {
        "requester_id": {
            "from": str(prev_req_id) if prev_req_id else None,
            "to": str(target_req.id),
        },
        "requester_name": {"from": prev_req_name, "to": target_req.full_name},
        "reporter_name": {"from": prev_reporter_name, "to": row.reporter_name},
        "company_id": {"from": str(prev_company_id), "to": str(new_company_id)},
        "location_id": {"from": str(prev_location_id), "to": str(new_location_id)},
        "department_id": {
            "from": str(prev_department_id),
            "to": str(new_department_id),
        },
        "has_contact_email": {"from": prev_had_contact, "to": bool(new_email)},
        "closure_token_rotated": closure_token_rotated,
    }
    if created_delegation_id:
        changes["confirm_delegation_id"] = created_delegation_id
    if prev_reporter_emp_id != row.reporter_employee_id:
        changes["reporter_employee_id"] = {
            "from": str(prev_reporter_emp_id) if prev_reporter_emp_id else None,
            "to": str(row.reporter_employee_id) if row.reporter_employee_id else None,
        }

    record_ticket_event(
        db,
        ticket_id=row.id,
        event_type="requester_reassigned",
        actor_id=user.id,
        actor_name=user.full_name,
        actor_role=user.role,
        changes=changes,
        at=event_time,
    )

    await db.commit()
    await invalidate_queue_version()
    await db.refresh(row)

    emp_num = target_emp.employee_id if target_emp else None
    v = ticket_view(row, employee_id_number=emp_num)
    if row.assigned_tech_id:
        tech = await db.get(User, row.assigned_tech_id)
        if tech:
            v["technician_name"] = tech.full_name
    await enrich_ticket_views(db, [v])
    return TicketOut.model_validate(v)
