import json
import logging
from collections import Counter
from datetime import timedelta
from typing import Annotated, Literal
from uuid import UUID

import jwt
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.encoders import jsonable_encoder
from pydantic import TypeAdapter
from redis.exceptions import RedisError
from sqlalchemy import Integer, and_, cast, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError

from app.api.deps import (
    DB,
    CurrentUser,
    SupervisorOrAdmin,
    require_permission,
    require_roles,
)
from app.core.cache import (
    cache,
    check_session_cooldown,
    invalidate_dictionaries_version,
    invalidate_duplicates_version,
    invalidate_queue_version,
    rate_limit,
    record_matching_attempt,
)
from app.core.config import settings
from app.core.names import (
    classify_duplicate_candidate,
    classify_duplicate_features,
    format_person_name_last_first,
    is_generic_placeholder_name,
    normalize_person_name_key,
    precompute_name_features,
)
from app.core.permissions import DEFAULT_STAFF_TITLES, user_has_permission
from app.core.security import (
    decrypt,
    digest,
    encrypt,
    hash_password,
    issue_match_token,
    verify_match_token,
    verify_password,
)
from app.models import (
    Asset,
    Company,
    Department,
    Employee,
    EmployeeProfileRequest,
    Location,
    LocationDepartment,
    MaintenancePlan,
    PastJobRequest,
    Requester,
    RequesterMergeLog,
    TaskCategory,
    Ticket,
    TicketCounter,
    TicketDelegation,
    TicketTechnician,
    User,
    UserProfilePhoto,
)
from app.schemas import (
    AdminResetPasswordRequest,
    AdminUsernameUpdateRequest,
    AutoCreateUnlinkedOut,
    AvailabilityUpdate,
    CompanyCreate,
    CompanyOut,
    CompanyUpdate,
    CompleteEmailInput,
    CoworkerPreviewInput,
    CoworkerPreviewOut,
    DepartmentCreate,
    DepartmentOut,
    DepartmentUpdate,
    DuplicateCandidateParty,
    DuplicateMatchItem,
    DuplicatePairOut,
    EmployeeInput,
    EmployeeMatchInput,
    EmployeeMatchOut,
    EmployeeProfileRequestCreate,
    EmployeeProfileRequestOut,
    EmployeeProfileRequestRejectInput,
    EmployeeScopeOut,
    IncompleteEmailRecordOut,
    IncompleteSummaryOut,
    LocationDepartmentOut,
    LocationDepartmentUpdate,
    MergeRequestersInput,
    MergeRequestersOut,
    NonEmployeeRequesterCreate,
    PlanInput,
    PromoteRequesterInput,
    PromoteRequesterOut,
    RequesterMergeLogOut,
    RequesterOut,
    ScopeInput,
    StaffAvailabilityOut,
    StaffRole,
    UserCreate,
    UserOut,
    UserUpdate,
)
from app.services.categories import build_category_views
from app.services.directory import (
    employee_view,
    employee_views,
    find_employee,
    validate_scope,
)
from app.services.tickets import (
    ensure_employee_requester,
    now,
    record_ticket_event,
)

router = APIRouter(tags=["Directory"])


@router.post("/employees/match", response_model=EmployeeMatchOut)
async def match_employee(
    body: EmployeeMatchInput,
    request: Request,
    db: DB,
):
    session_id = request.headers.get("X-Kiosk-Session-ID") or request.headers.get(
        "x-kiosk-session-id"
    )
    if not session_id or len(session_id.strip()) < 8:
        raise HTTPException(400, "X-Kiosk-Session-ID header is required")
    session_id = session_id.strip()

    client_ip = request.client.host if request.client else "unknown"
    clean_id = body.employee_id.strip()
    clean_email = str(body.email).strip().lower()
    ip_hash = digest(client_ip)
    extra_buckets: tuple[tuple[str, int], ...] = (
        (f"ip:{ip_hash}:id:{digest(clean_id)}", 3),
    )
    # Behind Tailscale Funnel in production, all callers share 127.0.0.1.
    if not (
        settings.ENVIRONMENT == "production"
        and client_ip in ("127.0.0.1", "::1", "unknown")
    ):
        extra_buckets = (*extra_buckets, (f"ip:{ip_hash}:spray", 9))

    await rate_limit("match_ip:" + ip_hash, 60, 60)
    await check_session_cooldown(session_id, extra_buckets=extra_buckets)

    norm_id = clean_id.upper()
    matched_subject: str | None = None
    matched_record: Employee | Requester | None = None

    if norm_id.isdigit():
        emp = await db.scalar(
            select(Employee).where(
                Employee.employee_id == norm_id,
                Employee.email.is_not(None),
                func.lower(Employee.email) == clean_email,
                Employee.is_active.is_(True),
            )
        )
        if emp:
            matched_record = emp
            matched_subject = emp.employee_id
    else:
        req = await db.scalar(
            select(Requester).where(
                Requester.requester_type == "nonemployee",
                Requester.external_ref.is_not(None),
                func.upper(Requester.external_ref) == norm_id,
                Requester.email.is_not(None),
                func.lower(Requester.email) == clean_email,
                Requester.is_active.is_(True),
            )
        )
        if req and req.external_ref:
            matched_record = req
            matched_subject = req.external_ref.upper()

    if not matched_record or not matched_subject:
        await record_matching_attempt(
            session_id, is_mismatch=True, extra_buckets=extra_buckets
        )
        raise HTTPException(
            404, "Employee ID and email do not match an active employee record."
        )

    await record_matching_attempt(
        session_id, is_mismatch=False, extra_buckets=extra_buckets
    )

    company = await db.get(Company, matched_record.company_id)
    location = await db.get(Location, matched_record.location_id)
    department = await db.get(Department, matched_record.department_id)

    token = issue_match_token(matched_subject, session_id)

    return EmployeeMatchOut(
        matched=True,
        match_token=token,
        employee=EmployeeScopeOut(
            full_name=matched_record.full_name,
            company_name=company.name if company else "",
            location_name=location.name if location else "",
            department_name=department.name if department else "",
        ),
    )


@router.post("/employees/preview-coworker", response_model=CoworkerPreviewOut)
async def preview_coworker(
    body: CoworkerPreviewInput,
    request: Request,
    db: DB,
):
    session_id = request.headers.get("X-Kiosk-Session-ID") or request.headers.get(
        "x-kiosk-session-id"
    )
    if not session_id or len(session_id.strip()) < 8:
        raise HTTPException(400, "X-Kiosk-Session-ID header is required")
    session_id = session_id.strip()

    client_ip = request.client.host if request.client else "unknown"
    await rate_limit("coworker_preview_ip:" + digest(client_ip), 30, 60)
    await rate_limit("coworker_preview:" + digest(session_id), 20, 60)

    try:
        verify_match_token(body.match_token, session_id)
    except jwt.InvalidTokenError:
        raise HTTPException(
            403, "Invalid or expired match token. Please re-verify your Employee ID."
        )

    clean_id = body.employee_id.strip()
    coworker = await db.scalar(
        select(Employee).where(
            Employee.employee_id == clean_id,
            Employee.is_active.is_(True),
        )
    )
    if not coworker:
        raise HTTPException(404, "Coworker Employee ID was not found or is inactive.")

    company = await db.get(Company, coworker.company_id)
    location = await db.get(Location, coworker.location_id)
    department = await db.get(Department, coworker.department_id)

    return CoworkerPreviewOut(
        found=True,
        employee_id=coworker.employee_id,
        employee=EmployeeScopeOut(
            full_name=coworker.full_name,
            company_name=company.name if company else "",
            location_name=location.name if location else "",
            department_name=department.name if department else "",
        ),
    )


@router.get("/employees/lookup")
async def lookup(
    request: Request,
    db: DB,
    user: CurrentUser,
    q: Annotated[str, Query(min_length=1, max_length=150)],
):
    await rate_limit("lookup:" + digest(request.client.host), 60, 60)
    query_str = q.strip()
    if "@" not in query_str and not query_str.isdigit():
        raise HTTPException(422, "Employee ID query must consist only of ASCII digits")
    return await employee_view(db, await find_employee(db, query_str))


@router.get("/dictionaries")
async def dictionaries(
    db: DB,
    user: CurrentUser,
    include_inactive: bool = Query(False),
):
    if include_inactive and user.role not in ("admin", "supervisor"):
        raise HTTPException(
            403,
            "Only administrators or supervisors can view inactive dictionary records",
        )

    cache_key: str | None = None
    try:
        version = await cache.get("dict:version") or "0"
        cache_key = f"dict:{version}:{1 if include_inactive else 0}"
        cached = await cache.get(cache_key)
        if cached:
            return Response(cached, media_type="application/json")
    except RedisError as exc:
        logging.getLogger(__name__).warning(
            "Redis read failed in dictionaries cache; falling back to DB: %s", exc
        )
        cache_key = None

    result = {}
    for key, model in (
        ("companies", Company),
        ("locations", Location),
        ("departments", Department),
    ):
        stmt = select(model).order_by(model.code)
        if hasattr(model, "is_active") and not include_inactive:
            stmt = stmt.where(model.is_active.is_(True))

        rows = (await db.scalars(stmt)).all()
        result[key] = [
            {
                "id": getattr(row, "id", None),
                "code": row.code,
                "name": row.name,
                **({"is_active": row.is_active} if hasattr(row, "is_active") else {}),
            }
            for row in rows
        ]

    task_stmt = select(TaskCategory).order_by(TaskCategory.code)
    if not include_inactive:
        task_stmt = task_stmt.where(TaskCategory.is_active.is_(True))
    task_views = await build_category_views(
        db, list((await db.scalars(task_stmt)).all())
    )
    result["tasks"] = [{"id": None, **v} for v in task_views]

    ld_stmt = select(LocationDepartment)
    if not include_inactive:
        ld_stmt = ld_stmt.where(LocationDepartment.is_active.is_(True))
    ld_rows = (await db.scalars(ld_stmt)).all()
    result["location_departments"] = [
        {
            "location_id": row.location_id,
            "department_id": row.department_id,
            "is_default": row.is_default,
            "is_active": row.is_active,
        }
        for row in ld_rows
    ]
    payload = json.dumps(jsonable_encoder(result))
    if cache_key is not None:
        try:
            await cache.set(cache_key, payload, ex=300)
        except RedisError as exc:
            logging.getLogger(__name__).warning(
                "Redis write failed in dictionaries cache: %s", exc
            )
    return Response(payload, media_type="application/json")


@router.get("/admin/users", response_model=list[UserOut])
async def users(
    db: DB,
    user: Annotated[User, Depends(require_permission("team:manage"))],
    offset: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=200),
    q: str | None = None,
    role: StaffRole | None = None,
    location_id: UUID | None = None,
    is_active: bool | None = None,
):
    query = select(User)
    if q:
        clean_q = f"%{q.strip().lower()}%"
        query = query.where(
            or_(
                func.lower(User.username).like(clean_q),
                func.lower(User.full_name).like(clean_q),
                func.lower(User.email).like(clean_q),
            )
        )
    if role:
        query = query.where(User.role == role)
    if location_id:
        query = query.where(User.location_id == location_id)
    if is_active is not None:
        query = query.where(User.is_active == is_active)

    users_list = (
        await db.scalars(query.order_by(User.username).offset(offset).limit(limit))
    ).all()
    if not users_list:
        return []

    user_ids = [u.id for u in users_list]
    tech_tickets = (
        select(
            Ticket.id.label("ticket_id"),
            Ticket.assigned_tech_id.label("tech_id"),
        )
        .where(Ticket.assigned_tech_id.in_(user_ids))
        .union(
            select(
                TicketTechnician.ticket_id,
                TicketTechnician.technician_id.label("tech_id"),
            ).where(TicketTechnician.technician_id.in_(user_ids))
        )
        .subquery()
    )
    stats_query = (
        select(
            tech_tickets.c.tech_id,
            func.count().filter(Ticket.status == "PROG").label("active_bench"),
            func.count()
            .filter(Ticket.status.in_(["CLSD", "RESL"]))
            .label("closed_repairs"),
        )
        .join(Ticket, Ticket.id == tech_tickets.c.ticket_id)
        .group_by(tech_tickets.c.tech_id)
    )
    stats_rows = (await db.execute(stats_query)).all()
    stats_map = {
        row.tech_id: (row.active_bench, row.closed_repairs) for row in stats_rows
    }

    photo_rows = (
        await db.execute(
            select(UserProfilePhoto.user_id, UserProfilePhoto.updated_at).where(
                UserProfilePhoto.user_id.in_(user_ids)
            )
        )
    ).all()
    photo_map = {
        row.user_id: (
            f"/api/v1/users/{row.user_id}/photo?v={int(row.updated_at.timestamp())}",
            row.updated_at,
        )
        for row in photo_rows
    }

    avail_ids = {
        u.availability_updated_by_id for u in users_list if u.availability_updated_by_id
    }
    avail_names: dict[UUID, str] = {}
    if avail_ids:
        actors = (await db.scalars(select(User).where(User.id.in_(avail_ids)))).all()
        avail_names = {a.id: a.full_name for a in actors}

    return [
        UserOut(
            id=u.id,
            username=u.username,
            email=u.email,
            full_name=u.full_name,
            role=u.role,
            staff_title=u.staff_title,
            department=u.department,
            location_id=u.location_id,
            is_active=u.is_active,
            custom_permissions=list(u.custom_permissions or []),
            effective_permissions=u.effective_permissions,
            active_bench=stats_map.get(u.id, (0, 0))[0],
            closed_repairs=stats_map.get(u.id, (0, 0))[1],
            avatar_url=photo_map.get(u.id, (None, None))[0],
            avatar_updated_at=photo_map.get(u.id, (None, None))[1],
            availability_status=u.availability_status,  # type: ignore
            availability_note=u.availability_note,
            availability_updated_at=u.availability_updated_at,
            availability_updated_by_id=u.availability_updated_by_id,
            availability_updated_by_name=avail_names.get(u.availability_updated_by_id)
            if u.availability_updated_by_id
            else None,
        )
        for u in users_list
    ]


@router.get("/users/availability", response_model=list[StaffAvailabilityOut])
async def list_staff_availability(db: DB, user: CurrentUser):
    staff = (
        await db.scalars(
            select(User).where(User.is_active.is_(True)).order_by(User.full_name)
        )
    ).all()
    actor_ids = {
        u.availability_updated_by_id for u in staff if u.availability_updated_by_id
    }
    actor_map: dict[UUID, str] = {}
    if actor_ids:
        actors = (await db.scalars(select(User).where(User.id.in_(actor_ids)))).all()
        actor_map = {a.id: a.full_name for a in actors}
    return [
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
            availability_updated_by_name=actor_map.get(u.availability_updated_by_id)
            if u.availability_updated_by_id
            else None,
        )
        for u in staff
    ]


@router.patch("/users/{user_id}/availability", response_model=UserOut)
async def update_staff_availability(
    user_id: UUID,
    body: AvailabilityUpdate,
    db: DB,
    actor: CurrentUser,
):
    target = await db.get(User, user_id, with_for_update=True)
    if not target:
        raise HTTPException(404, "User not found")
    if target.id != actor.id and not user_has_permission(actor, "team:manage"):
        raise HTTPException(
            403, "You do not have permission to update another user's availability"
        )
    if not target.is_active:
        raise HTTPException(409, "Cannot update availability for an inactive account")
    if body.expected_updated_at is not None and (
        target.availability_updated_at is None
        or target.availability_updated_at != body.expected_updated_at
    ):
        raise HTTPException(
            409, "Availability was modified concurrently; reload and retry"
        )

    target.availability_status = body.availability_status
    target.availability_note = (
        body.availability_note.strip() if body.availability_note else None
    )
    target.availability_updated_at = now()
    target.availability_updated_by_id = actor.id
    await db.commit()
    await db.refresh(target)
    return UserOut(
        id=target.id,
        username=target.username,
        email=target.email,
        full_name=target.full_name,
        role=target.role,
        staff_title=target.staff_title,
        department=target.department,
        location_id=target.location_id,
        is_active=target.is_active,
        custom_permissions=list(target.custom_permissions or []),
        effective_permissions=target.effective_permissions,
        availability_status=target.availability_status,  # type: ignore
        availability_note=target.availability_note,
        availability_updated_at=target.availability_updated_at,
        availability_updated_by_id=target.availability_updated_by_id,
        availability_updated_by_name=actor.full_name,
    )


@router.post("/admin/users", status_code=201, response_model=UserOut)
async def create_user(body: UserCreate, db: DB, actor: SupervisorOrAdmin):
    if actor.role != "supervisor":
        raise HTTPException(
            403,
            "Direct user creation is disabled. Propose account creation via /account-requests for Supervisor approval.",
        )

    clean_username = body.username.strip().lower()
    clean_email = str(body.email).strip().lower()
    if await db.scalar(
        select(User.id).where(
            (func.lower(User.username) == clean_username)
            | (func.lower(User.email) == clean_email)
        )
    ):
        raise HTTPException(409, "A user with this username or email already exists")

    if body.location_id is not None:
        loc = await db.get(Location, body.location_id)
        if not loc:
            raise HTTPException(422, "Invalid location_id")

    user = User(
        username=clean_username,
        email=clean_email,
        full_name=format_person_name_last_first(body.full_name),
        role=body.role,
        staff_title=body.staff_title.strip() if body.staff_title else None,
        department=body.department.strip() if body.department else None,
        location_id=body.location_id,
        password_hash=await run_in_threadpool(hash_password, body.password),
        is_active=True,
    )
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return user


@router.patch("/admin/users/{user_id}", response_model=UserOut)
async def update_user(
    user_id: UUID, body: UserUpdate, db: DB, actor: SupervisorOrAdmin
):
    user = await db.get(User, user_id, with_for_update=True)
    if not user:
        raise HTTPException(404, "User not found")

    is_supervisor = actor.role == "supervisor"
    is_peer_lead_edit = user.role in ("admin", "supervisor") and actor.id != user.id
    if is_peer_lead_edit:
        personal_changes = (
            (
                "full_name" in body.model_fields_set
                and body.full_name is not None
                and format_person_name_last_first(body.full_name) != user.full_name
            )
            or (
                "email" in body.model_fields_set
                and body.email is not None
                and str(body.email).strip().lower()
                != (user.email or "").strip().lower()
            )
            or (
                "staff_title" in body.model_fields_set
                and (body.staff_title.strip() if body.staff_title else None)
                != user.staff_title
            )
            or (
                "department" in body.model_fields_set
                and (body.department.strip() if body.department else None)
                != user.department
            )
            or (
                "location_id" in body.model_fields_set
                and body.location_id != user.location_id
            )
        )
        if personal_changes:
            raise HTTPException(
                403,
                "Personal details of another administrator or supervisor cannot be edited",
            )

    # Audit Finding 15 & B-03 Governance (Supervisors act directly without separate approval)
    if not is_supervisor and body.role is not None and body.role != user.role:
        raise HTTPException(
            403,
            "Direct role changes are disabled. Role changes require governed account proposals.",
        )
    if not is_supervisor and body.is_active is False:
        raise HTTPException(
            403,
            "Direct deactivation is disabled. Submit a deactivation request via /account-requests.",
        )

    if is_supervisor and (
        (body.role is not None and body.role != user.role)
        or (body.is_active is False and user.is_active)
    ):
        if user.role in ("admin", "supervisor"):
            lead_count = await db.scalar(
                select(func.count())
                .select_from(User)
                .where(User.role == user.role, User.is_active.is_(True))
            )
            if (lead_count or 0) <= 1:
                label = "administrator" if user.role == "admin" else "supervisor"
                raise HTTPException(409, f"Cannot modify the last active {label}")

    security_changed = (
        (is_supervisor and body.role is not None and body.role != user.role)
        or (
            is_supervisor
            and body.is_active is not None
            and body.is_active != user.is_active
        )
        or (not is_supervisor and body.is_active is True and not user.is_active)
    )

    if body.email is not None:
        clean_email = str(body.email).strip().lower()
        current_email = (user.email or "").strip().lower()
        if clean_email != current_email:
            if current_email:
                raise HTTPException(
                    403,
                    "Existing account email can only be changed by the account owner via My Profile verification.",
                )
            if await db.scalar(
                select(User.id).where(
                    func.lower(User.email) == clean_email, User.id != user.id
                )
            ):
                raise HTTPException(409, "A user with this email already exists")
            security_changed = True

    if "location_id" in body.model_fields_set:
        if body.location_id is not None:
            loc = await db.get(Location, body.location_id)
            if not loc:
                raise HTTPException(422, "Invalid location_id")
        user.location_id = body.location_id

    if "staff_title" in body.model_fields_set:
        clean_title = body.staff_title.strip() if body.staff_title else None
        user.staff_title = clean_title or None

    if "department" in body.model_fields_set:
        clean_dept = body.department.strip() if body.department else None
        user.department = clean_dept or None

    if body.custom_permissions is not None:
        from app.core.permissions import ALL_PERMISSIONS

        invalid = set(body.custom_permissions) - set(ALL_PERMISSIONS)
        if invalid:
            raise HTTPException(422, f"Invalid permissions: {sorted(invalid)}")
        next_perms = sorted(set(body.custom_permissions))
        if next_perms != sorted(set(user.custom_permissions or [])):
            security_changed = True
        user.custom_permissions = next_perms

    if "full_name" in body.model_fields_set and body.full_name is not None:
        user.full_name = format_person_name_last_first(body.full_name)

    exclude_fields = {
        "password",
        "custom_permissions",
        "location_id",
        "staff_title",
        "department",
        "full_name",
    }
    if not is_supervisor:
        exclude_fields.update({"role", "is_active"})

    for key, value in body.model_dump(
        exclude_none=True,
        exclude=exclude_fields,
    ).items():
        setattr(user, key, value)
    if security_changed:
        user.token_version += 1
    await db.commit()
    return user


@router.post("/admin/users/{user_id}/unlock-login")
async def admin_unlock_user_login(
    user_id: UUID,
    db: DB,
    acting_lead: SupervisorOrAdmin,
):
    target = await db.get(User, user_id)
    if not target:
        raise HTTPException(404, "Target user not found")

    from app.core.cache import cache

    patterns = [f"login:ip:*:{digest(target.username.lower())}"]
    if target.email:
        patterns.append(f"login:ip:*:{digest(target.email.lower())}")
    keys_to_clear: list[str] = []
    for pat in patterns:
        keys_to_clear.extend(await cache.keys(pat))
    keys_to_clear = list(dict.fromkeys(keys_to_clear))
    if keys_to_clear:
        await cache.delete(*keys_to_clear)
    return {"cleared": len(keys_to_clear), "username": target.username}


@router.post("/admin/users/{user_id}/reset-password")
async def admin_reset_password(
    user_id: UUID,
    body: AdminResetPasswordRequest,
    db: DB,
    acting_admin: SupervisorOrAdmin,
):
    raise HTTPException(
        403,
        "Administrator-selected password resets are disabled. Users must change or recover their own password.",
    )


@router.patch("/admin/users/{user_id}/username")
async def admin_update_username(
    user_id: UUID,
    body: AdminUsernameUpdateRequest,
    db: DB,
    acting_admin: SupervisorOrAdmin,
):
    if body.acting_admin_password is not None:
        valid_pw = await run_in_threadpool(
            verify_password, body.acting_admin_password, acting_admin.password_hash
        )
        if not valid_pw:
            raise HTTPException(403, "Invalid administrator or supervisor password")

    target = await db.get(User, user_id)
    if not target:
        raise HTTPException(404, "Target user not found")

    if target.role in ("admin", "supervisor") and acting_admin.id != target.id:
        raise HTTPException(
            403,
            "Username of another administrator or supervisor cannot be changed",
        )

    clean_username = body.username.strip().lower()
    if clean_username == target.username.lower():
        return {"username": target.username, "next_eligible_at": None}

    # Enforce atomic 168-hour cooldown
    if target.last_username_changed_at:
        cooldown_elapsed = now() - target.last_username_changed_at
        if cooldown_elapsed < timedelta(hours=168):
            next_eligible = target.last_username_changed_at + timedelta(hours=168)
            raise HTTPException(
                409,
                f"Username changes are on cooldown until {next_eligible.isoformat()}",
            )

    # Enforce uniqueness
    existing = await db.scalar(
        select(User).where(func.lower(User.username) == clean_username)
    )
    if existing and existing.id != target.id:
        raise HTTPException(409, "A user with this username already exists")

    target.username = clean_username
    target.last_username_changed_at = now()
    target.token_version += 1
    await db.commit()
    next_eligible = target.last_username_changed_at + timedelta(hours=168)
    return {"username": target.username, "next_eligible_at": next_eligible.isoformat()}


def _build_directory_search_filter(q: str, name_col, *other_cols):
    """Match person names across both 'First Last' and 'Last, First' token orders."""
    stripped = q.strip().lower()
    clean_q = f"%{stripped}%"
    tokens = [tok.strip(",") for tok in stripped.split() if tok.strip(",")]
    name_expr = (
        and_(*(func.lower(name_col).like(f"%{tok}%") for tok in tokens))
        if tokens
        else func.lower(name_col).like(clean_q)
    )
    return or_(name_expr, *(func.lower(col).like(clean_q) for col in other_cols))


async def _list_employees_filtered(
    db: DB,
    *,
    offset: int,
    limit: int,
    q: str | None,
    company_id: UUID | None,
    location_id: UUID | None,
    department_id: UUID | None,
    is_active: bool | None,
    missing_email: bool | None,
):
    query = select(Employee)
    if q and q.strip():
        query = query.where(
            _build_directory_search_filter(
                q, Employee.full_name, Employee.employee_id, Employee.email
            )
        )
    if company_id:
        query = query.where(Employee.company_id == company_id)
    if location_id:
        query = query.where(Employee.location_id == location_id)
    if department_id:
        query = query.where(Employee.department_id == department_id)
    if is_active is not None:
        query = query.where(Employee.is_active == is_active)
    if missing_email is True:
        query = query.where(Employee.email.is_(None))
    elif missing_email is False:
        query = query.where(Employee.email.is_not(None))

    records = list(
        (
            await db.scalars(
                query.order_by(Employee.employee_id).offset(offset).limit(limit)
            )
        ).all()
    )
    return await employee_views(db, records)


@router.get("/employees")
async def staff_directory_employees(
    db: DB,
    user: CurrentUser,
    offset: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=200),
    q: str | None = None,
    company_id: UUID | None = None,
    location_id: UUID | None = None,
    department_id: UUID | None = None,
    is_active: bool | None = None,
    missing_email: bool | None = None,
):
    return await _list_employees_filtered(
        db,
        offset=offset,
        limit=limit,
        q=q,
        company_id=company_id,
        location_id=location_id,
        department_id=department_id,
        is_active=is_active,
        missing_email=missing_email,
    )


@router.get("/admin/employees")
async def employees(
    db: DB,
    user: Annotated[User, Depends(require_permission("team:manage"))],
    offset: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=200),
    q: str | None = None,
    company_id: UUID | None = None,
    location_id: UUID | None = None,
    department_id: UUID | None = None,
    is_active: bool | None = None,
    missing_email: bool | None = None,
):
    return await _list_employees_filtered(
        db,
        offset=offset,
        limit=limit,
        q=q,
        company_id=company_id,
        location_id=location_id,
        department_id=department_id,
        is_active=is_active,
        missing_email=missing_email,
    )


@router.post("/admin/employees", status_code=201)
async def create_employee(body: EmployeeInput, db: DB, admin: SupervisorOrAdmin):
    await validate_scope(db, body.location_id, body.department_id, body.company_id)
    row = Employee(**body.model_dump())
    row.full_name = format_person_name_last_first(row.full_name)
    row.email = str(row.email).strip().lower() if row.email else None
    db.add(row)
    await db.flush()
    await ensure_employee_requester(db, row)
    await db.commit()
    await invalidate_duplicates_version()
    return await employee_view(db, row)


@router.put("/admin/employees/{employee_id}")
async def update_employee(
    employee_id: UUID, body: EmployeeInput, db: DB, admin: SupervisorOrAdmin
):
    row = await db.get(Employee, employee_id, with_for_update=True)
    if not row:
        raise HTTPException(404, "Employee not found")
    await validate_scope(db, body.location_id, body.department_id, body.company_id)
    for key, value in body.model_dump().items():
        setattr(row, key, value)
    row.full_name = format_person_name_last_first(row.full_name)
    row.email = str(row.email).strip().lower() if row.email else None
    linked_req = await db.scalar(
        select(Requester).where(Requester.employee_record_id == row.id)
    )
    if linked_req:
        linked_req.full_name = row.full_name
        linked_req.email = row.email
        linked_req.company_id = row.company_id
        linked_req.location_id = row.location_id
        linked_req.department_id = row.department_id
        linked_req.is_active = row.is_active
    elif row.is_active:
        await ensure_employee_requester(db, row)
    await db.commit()
    await invalidate_duplicates_version()
    return await employee_view(db, row)


@router.post("/admin/location-departments", status_code=201)
async def create_scope(body: ScopeInput, db: DB, admin: SupervisorOrAdmin):
    for model, value in (
        (Location, body.location_id),
        (Department, body.department_id),
    ):
        row = await db.get(model, value)
        if not row or not row.is_active:
            raise HTTPException(422, "Unknown or inactive location/department")

    loc_dept = await db.get(LocationDepartment, (body.location_id, body.department_id))
    if not loc_dept:
        loc_dept = LocationDepartment(**body.model_dump(), is_active=True)
        db.add(loc_dept)
    else:
        loc_dept.is_active = True
    await db.commit()
    await invalidate_dictionaries_version()
    return body


@router.post("/admin/maintenance-plans", status_code=201)
async def create_plan(body: PlanInput, db: DB, admin: SupervisorOrAdmin):
    await validate_scope(db, body.location_id, body.department_id)
    plan = MaintenancePlan(**body.model_dump())
    db.add(plan)
    await db.commit()
    await invalidate_queue_version()
    return {"id": plan.id, **body.model_dump()}


@router.put("/admin/maintenance-plans/{plan_id}")
async def update_plan(plan_id: UUID, body: PlanInput, db: DB, admin: SupervisorOrAdmin):
    plan = await db.get(MaintenancePlan, plan_id)
    if not plan:
        raise HTTPException(404, "Maintenance plan not found")
    await validate_scope(db, body.location_id, body.department_id)
    for key, value in body.model_dump().items():
        setattr(plan, key, value)
    await db.commit()
    await invalidate_queue_version()
    return {"id": plan.id, **body.model_dump()}


@router.post("/departments", status_code=201, response_model=DepartmentOut)
async def create_department(body: DepartmentCreate, db: DB, admin: SupervisorOrAdmin):
    clean_code = body.code.strip().upper()
    clean_name = body.name.strip()

    conflict = await db.scalar(
        select(Department).where(
            (func.upper(Department.code) == clean_code)
            | (func.lower(Department.name) == clean_name.lower())
        )
    )
    if conflict:
        raise HTTPException(409, "A department with this code or name already exists")

    dept = Department(
        code=clean_code,
        name=clean_name,
        is_active=body.is_active,
    )
    db.add(dept)
    await db.commit()
    await db.refresh(dept)
    await invalidate_dictionaries_version()
    return dept


@router.patch("/departments/{department_id}", response_model=DepartmentOut)
async def update_department(
    department_id: UUID, body: DepartmentUpdate, db: DB, admin: SupervisorOrAdmin
):
    dept = await db.get(Department, department_id, with_for_update=True)
    if not dept:
        raise HTTPException(404, "Department not found")

    if body.code is not None:
        clean_code = body.code.strip().upper()
        conflict = await db.scalar(
            select(Department).where(
                func.upper(Department.code) == clean_code,
                Department.id != department_id,
            )
        )
        if conflict:
            raise HTTPException(409, "A department with this code already exists")
        dept.code = clean_code

    if body.name is not None:
        clean_name = body.name.strip()
        conflict = await db.scalar(
            select(Department).where(
                func.lower(Department.name) == clean_name.lower(),
                Department.id != department_id,
            )
        )
        if conflict:
            raise HTTPException(409, "A department with this name already exists")
        dept.name = clean_name

    if body.is_active is False and dept.is_active is True:
        emp_count = await db.scalar(
            select(func.count())
            .select_from(Employee)
            .where(
                Employee.department_id == department_id, Employee.is_active.is_(True)
            )
        )
        if (emp_count or 0) > 0:
            raise HTTPException(
                409, "Cannot deactivate department with active assigned employees"
            )

        ticket_count = await db.scalar(
            select(func.count())
            .select_from(Ticket)
            .where(
                Ticket.department_id == department_id,
                Ticket.status.in_(["OPEN", "PROG"]),
            )
        )
        if (ticket_count or 0) > 0:
            raise HTTPException(
                409, "Cannot deactivate department with active tickets in progress"
            )

        dept.is_active = False
    elif body.is_active is True:
        dept.is_active = True

    await db.commit()
    await db.refresh(dept)
    await invalidate_dictionaries_version()
    return dept


@router.patch(
    "/admin/location-departments/{location_id}/{department_id}",
    response_model=LocationDepartmentOut,
)
async def update_location_department(
    location_id: UUID,
    department_id: UUID,
    body: LocationDepartmentUpdate,
    db: DB,
    admin: SupervisorOrAdmin,
):
    loc_dept = await db.get(
        LocationDepartment, (location_id, department_id), with_for_update=True
    )
    if not loc_dept:
        raise HTTPException(404, "Location-department link not found")

    if body.is_active is False and loc_dept.is_active is True:
        emp_count = await db.scalar(
            select(func.count())
            .select_from(Employee)
            .where(
                Employee.location_id == location_id,
                Employee.department_id == department_id,
                Employee.is_active.is_(True),
            )
        )
        if (emp_count or 0) > 0:
            raise HTTPException(
                409, "Cannot deactivate link with active assigned employees"
            )

        ticket_count = await db.scalar(
            select(func.count())
            .select_from(Ticket)
            .where(
                Ticket.location_id == location_id,
                Ticket.department_id == department_id,
                Ticket.status.in_(["OPEN", "PROG"]),
            )
        )
        if (ticket_count or 0) > 0:
            raise HTTPException(
                409, "Cannot deactivate link with active tickets in progress"
            )

        loc_dept.is_active = False
    elif body.is_active is True:
        loc_dept.is_active = True

    if body.is_default is not None:
        loc_dept.is_default = body.is_default

    await db.commit()
    await db.refresh(loc_dept)
    await invalidate_dictionaries_version()
    return loc_dept


@router.post("/companies", status_code=201, response_model=CompanyOut)
@router.post("/admin/companies", status_code=201, response_model=CompanyOut)
async def create_company(body: CompanyCreate, db: DB, admin: SupervisorOrAdmin):
    clean_code = body.code.strip().upper()
    clean_name = body.name.strip()

    conflict = await db.scalar(
        select(Company).where(
            (func.upper(Company.code) == clean_code)
            | (func.lower(Company.name) == clean_name.lower())
        )
    )
    if conflict:
        raise HTTPException(409, "A company with this code or name already exists")

    comp = Company(
        code=clean_code,
        name=clean_name,
        is_active=body.is_active,
    )
    db.add(comp)
    await db.commit()
    await db.refresh(comp)
    await invalidate_dictionaries_version()
    return comp


@router.patch("/companies/{company_id}", response_model=CompanyOut)
@router.patch("/admin/companies/{company_id}", response_model=CompanyOut)
async def update_company(
    company_id: UUID, body: CompanyUpdate, db: DB, admin: SupervisorOrAdmin
):
    comp = await db.get(Company, company_id, with_for_update=True)
    if not comp:
        raise HTTPException(404, "Company not found")

    if body.code is not None:
        clean_code = body.code.strip().upper()
        conflict = await db.scalar(
            select(Company).where(
                func.upper(Company.code) == clean_code,
                Company.id != company_id,
            )
        )
        if conflict:
            raise HTTPException(409, "A company with this code already exists")
        comp.code = clean_code

    if body.name is not None:
        clean_name = body.name.strip()
        conflict = await db.scalar(
            select(Company).where(
                func.lower(Company.name) == clean_name.lower(),
                Company.id != company_id,
            )
        )
        if conflict:
            raise HTTPException(409, "A company with this name already exists")
        comp.name = clean_name

    if body.is_active is False and comp.is_active is True:
        emp_count = await db.scalar(
            select(func.count())
            .select_from(Employee)
            .where(Employee.company_id == company_id, Employee.is_active.is_(True))
        )
        if (emp_count or 0) > 0:
            raise HTTPException(
                409, "Cannot deactivate company with active assigned employees"
            )

        ticket_count = await db.scalar(
            select(func.count())
            .select_from(Ticket)
            .where(
                Ticket.company_id == company_id,
                Ticket.status.in_(["OPEN", "PROG"]),
            )
        )
        if (ticket_count or 0) > 0:
            raise HTTPException(
                409, "Cannot deactivate company with active tickets in progress"
            )

        comp.is_active = False
    elif body.is_active is True:
        comp.is_active = True

    await db.commit()
    await db.refresh(comp)
    await invalidate_dictionaries_version()
    return comp


async def _next_nonemployee_ref(db: DB) -> str:
    await db.execute(
        insert(TicketCounter)
        .values(month="NE", value=0)
        .on_conflict_do_nothing(index_elements=[TicketCounter.month])
    )
    counter = await db.scalar(
        select(TicketCounter).where(TicketCounter.month == "NE").with_for_update()
    )
    highest = await db.scalar(
        select(
            func.max(cast(func.substring(Requester.external_ref, 4), Integer))
        ).where(Requester.external_ref.op("~")("^NE-[0-9]{4,}$"))
    )
    counter.value = max(counter.value, highest or 0) + 1
    await db.flush()
    return f"NE-{counter.value:04d}"


@router.post("/requesters/nonemployees", status_code=201, response_model=RequesterOut)
async def register_nonemployee_requester(
    body: NonEmployeeRequesterCreate,
    db: DB,
    user: Annotated[User, Depends(require_roles("it", "admin", "supervisor"))],
):
    await validate_scope(db, body.location_id, body.department_id, body.company_id)
    ext_ref = (
        body.external_ref.strip()
        if body.external_ref and body.external_ref.strip()
        else None
    )
    if ext_ref is None:
        ext_ref = await _next_nonemployee_ref(db)
    elif ext_ref.upper().startswith("NE-"):
        ext_ref = ext_ref.upper()
    req = Requester(
        requester_type="nonemployee",
        full_name=format_person_name_last_first(body.full_name),
        email=str(body.email).strip().lower() if body.email else None,
        external_ref=ext_ref,
        is_id_pending=body.is_id_pending,
        company_id=body.company_id,
        location_id=body.location_id,
        department_id=body.department_id,
        is_active=True,
        created_by_id=user.id,
    )
    db.add(req)
    await db.commit()
    await db.refresh(req)
    await invalidate_duplicates_version()
    return req


@router.get("/requesters", response_model=list[RequesterOut])
async def list_requesters(
    db: DB,
    user: CurrentUser,
    q: str | None = None,
    requester_type: Literal["employee", "nonemployee"] | None = None,
    missing_email: bool | None = None,
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
):
    query = select(Requester).where(Requester.is_active.is_(True))
    if requester_type:
        query = query.where(Requester.requester_type == requester_type)
    if missing_email is True:
        query = query.where(Requester.email.is_(None))
    elif missing_email is False:
        query = query.where(Requester.email.is_not(None))
    if q and q.strip():
        query = query.where(
            _build_directory_search_filter(
                q, Requester.full_name, Requester.email, Requester.external_ref
            )
        )
    return (
        await db.scalars(
            query.order_by(Requester.full_name.asc(), Requester.id.asc())
            .offset(offset)
            .limit(limit)
        )
    ).all()


@router.post(
    "/admin/requesters/{requester_id}/promote",
    response_model=PromoteRequesterOut,
)
async def promote_requester(
    requester_id: UUID,
    body: PromoteRequesterInput,
    db: DB,
    admin: SupervisorOrAdmin,
):
    req = await db.get(Requester, requester_id, with_for_update=True)
    if not req:
        raise HTTPException(404, "Requester not found")
    if not req.is_active:
        raise HTTPException(409, "Cannot promote an inactive requester")
    if req.requester_type != "nonemployee" or req.employee_record_id is not None:
        raise HTTPException(409, "Requester is already linked to an employee record")

    clean_emp_id = body.employee_id.strip()
    if await db.scalar(select(Employee.id).where(Employee.employee_id == clean_emp_id)):
        raise HTTPException(409, "Employee ID already exists")

    next_email = (
        str(body.email).strip().lower()
        if "email" in body.model_fields_set and body.email is not None
        else (req.email.strip().lower() if req.email else None)
    )
    if next_email and await db.scalar(
        select(Employee.id).where(func.lower(Employee.email) == next_email)
    ):
        raise HTTPException(409, "Email already belongs to another employee")

    company_id = body.company_id or req.company_id
    location_id = body.location_id or req.location_id
    department_id = body.department_id or req.department_id
    await validate_scope(db, location_id, department_id, company_id)

    full_name = format_person_name_last_first(body.full_name or req.full_name)
    new_emp = Employee(
        employee_id=clean_emp_id,
        full_name=full_name,
        email=next_email,
        company_id=company_id,
        location_id=location_id,
        department_id=department_id,
        is_active=True,
    )
    db.add(new_emp)
    await db.flush()

    req.requester_type = "employee"
    req.employee_record_id = new_emp.id
    req.is_id_pending = False
    req.full_name = full_name
    req.email = next_email
    req.company_id = company_id
    req.location_id = location_id
    req.department_id = department_id

    backfill_res = await db.execute(
        update(Ticket)
        .where(Ticket.requester_id == req.id, Ticket.employee_id.is_(None))
        .values(employee_id=new_emp.id)
    )
    if next_email:
        await db.execute(
            update(Ticket)
            .where(
                Ticket.requester_id == req.id,
                Ticket.status.in_(["OPEN", "PROG", "RESL"]),
                Ticket.requester_contact_enc.is_(None),
            )
            .values(requester_contact_enc=encrypt(next_email))
        )

    await db.commit()
    await db.refresh(req)
    await invalidate_duplicates_version()
    return PromoteRequesterOut(
        requester=RequesterOut.model_validate(req),
        employee_id_number=new_emp.employee_id,
        backfilled_tickets=backfill_res.rowcount or 0,
    )


@router.get("/directory/incomplete-summary", response_model=IncompleteSummaryOut)
async def incomplete_summary(
    db: DB,
    user: Annotated[User, Depends(require_roles("it", "supervisor", "admin"))],
):
    missing_emp = (
        await db.scalar(
            select(func.count())
            .select_from(Employee)
            .where(Employee.is_active.is_(True), Employee.email.is_(None))
        )
        or 0
    )
    missing_req = (
        await db.scalar(
            select(func.count())
            .select_from(Requester)
            .where(
                Requester.is_active.is_(True),
                Requester.requester_type == "nonemployee",
                Requester.email.is_(None),
            )
        )
        or 0
    )
    unlinked = (
        await db.scalar(
            select(func.count())
            .select_from(Ticket)
            .where(Ticket.requester_id.is_(None))
        )
        or 0
    )
    unpromoted = (
        await db.scalar(
            select(func.count())
            .select_from(Requester)
            .where(
                Requester.is_active.is_(True),
                Requester.requester_type == "nonemployee",
            )
        )
        or 0
    )
    return IncompleteSummaryOut(
        missing_email_employees=missing_emp,
        missing_email_requesters=missing_req,
        unlinked_tickets=unlinked,
        unpromoted_nonemployees=unpromoted,
    )


@router.get(
    "/directory/incomplete-emails",
    response_model=list[IncompleteEmailRecordOut],
)
async def list_incomplete_emails(
    db: DB,
    user: Annotated[User, Depends(require_roles("it", "supervisor", "admin"))],
    kind: Literal["all", "employee", "nonemployee"] = "all",
    q: str | None = None,
    offset: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=200),
):
    items: list[tuple[str, UUID, str | None, str, UUID, UUID, UUID]] = []
    clean_q = q.strip() if q and q.strip() else None

    if kind in ("all", "employee"):
        eq = select(Employee).where(
            Employee.is_active.is_(True), Employee.email.is_(None)
        )
        if clean_q:
            eq = eq.where(
                _build_directory_search_filter(
                    clean_q, Employee.full_name, Employee.employee_id
                )
            )
        for emp in (await db.scalars(eq.order_by(Employee.full_name))).all():
            items.append(
                (
                    "employee",
                    emp.id,
                    emp.employee_id,
                    emp.full_name,
                    emp.company_id,
                    emp.location_id,
                    emp.department_id,
                )
            )

    if kind in ("all", "nonemployee"):
        rq = select(Requester).where(
            Requester.is_active.is_(True),
            Requester.requester_type == "nonemployee",
            Requester.email.is_(None),
        )
        if clean_q:
            rq = rq.where(
                _build_directory_search_filter(
                    clean_q, Requester.full_name, Requester.external_ref
                )
            )
        for req in (await db.scalars(rq.order_by(Requester.full_name))).all():
            items.append(
                (
                    "nonemployee",
                    req.id,
                    req.external_ref,
                    req.full_name,
                    req.company_id,
                    req.location_id,
                    req.department_id,
                )
            )

    items.sort(key=lambda row: (row[3].casefold(), row[0], str(row[1])))
    page = items[offset : offset + limit]
    if not page:
        return []

    comp_map = {
        c.id: c.name
        for c in (
            await db.scalars(
                select(Company).where(Company.id.in_({r[4] for r in page}))
            )
        ).all()
    }
    loc_map = {
        loc.id: loc.name
        for loc in (
            await db.scalars(
                select(Location).where(Location.id.in_({r[5] for r in page}))
            )
        ).all()
    }
    dept_map = {
        d.id: d.name
        for d in (
            await db.scalars(
                select(Department).where(Department.id.in_({r[6] for r in page}))
            )
        ).all()
    }
    return [
        IncompleteEmailRecordOut(
            kind=row_kind,  # type: ignore[arg-type]
            record_id=rec_id,
            identifier=ident,
            full_name=full_name,
            company_name=comp_map.get(comp_id, ""),
            location_name=loc_map.get(loc_id, ""),
            department_name=dept_map.get(dept_id, ""),
        )
        for row_kind, rec_id, ident, full_name, comp_id, loc_id, dept_id in page
    ]


@router.patch("/directory/complete-email", response_model=IncompleteEmailRecordOut)
async def complete_missing_email(
    body: CompleteEmailInput,
    db: DB,
    user: Annotated[User, Depends(require_roles("it", "supervisor", "admin"))],
):
    clean_email = str(body.email).strip().lower()

    if body.kind == "employee":
        emp = await db.get(Employee, body.record_id, with_for_update=True)
        if not emp:
            raise HTTPException(404, "Employee not found")
        if not emp.is_active:
            raise HTTPException(409, "Cannot update email for an inactive employee")
        if emp.email is not None and user.role not in ("admin", "supervisor"):
            raise HTTPException(
                409,
                "Email is already set; only administrators or supervisors may modify an existing email",
            )
        conflict = await db.scalar(
            select(Employee.id).where(
                func.lower(Employee.email) == clean_email,
                Employee.id != emp.id,
            )
        )
        if conflict:
            raise HTTPException(409, "Email already belongs to another employee")
        emp.email = clean_email
        linked_req = await db.scalar(
            select(Requester).where(Requester.employee_record_id == emp.id)
        )
        if linked_req:
            linked_req.email = clean_email
        await db.execute(
            update(Ticket)
            .where(
                Ticket.employee_id == emp.id,
                Ticket.status.in_(["OPEN", "PROG", "RESL"]),
                Ticket.requester_contact_enc.is_(None),
            )
            .values(requester_contact_enc=encrypt(clean_email))
        )
        comp_id, loc_id, dept_id = emp.company_id, emp.location_id, emp.department_id
        ident, full_name = emp.employee_id, emp.full_name
    else:
        req = await db.get(Requester, body.record_id, with_for_update=True)
        if not req or req.requester_type != "nonemployee":
            raise HTTPException(404, "Non-employee requester not found")
        if not req.is_active:
            raise HTTPException(409, "Cannot update email for an inactive requester")
        if req.email is not None and user.role not in ("admin", "supervisor"):
            raise HTTPException(
                409,
                "Email is already set; only administrators or supervisors may modify an existing email",
            )
        conflict = await db.scalar(
            select(Requester.id).where(
                Requester.requester_type == "nonemployee",
                func.lower(Requester.email) == clean_email,
                Requester.id != req.id,
            )
        )
        if conflict:
            raise HTTPException(
                409, "Email already belongs to another non-employee requester"
            )
        req.email = clean_email
        await db.execute(
            update(Ticket)
            .where(
                Ticket.requester_id == req.id,
                Ticket.status.in_(["OPEN", "PROG", "RESL"]),
                Ticket.requester_contact_enc.is_(None),
            )
            .values(requester_contact_enc=encrypt(clean_email))
        )
        comp_id, loc_id, dept_id = req.company_id, req.location_id, req.department_id
        ident, full_name = req.external_ref, req.full_name

    await db.commit()
    comp = await db.get(Company, comp_id)
    loc = await db.get(Location, loc_id)
    dept = await db.get(Department, dept_id)
    return IncompleteEmailRecordOut(
        kind=body.kind,
        record_id=body.record_id,
        identifier=ident,
        full_name=full_name,
        company_name=comp.name if comp else "",
        location_name=loc.name if loc else "",
        department_name=dept.name if dept else "",
    )


async def _employee_request_views(
    db: DB, rows: list[EmployeeProfileRequest]
) -> list[EmployeeProfileRequestOut]:
    if not rows:
        return []
    user_ids = {r.requested_by_id for r in rows} | {
        r.reviewed_by_id for r in rows if r.reviewed_by_id
    }
    comp_ids = {r.company_id for r in rows}
    loc_ids = {r.location_id for r in rows}
    dept_ids = {r.department_id for r in rows}

    users_map = {
        u.id: u.full_name
        for u in (await db.scalars(select(User).where(User.id.in_(user_ids)))).all()
    }
    comp_map = {
        c.id: c.name
        for c in (
            await db.scalars(select(Company).where(Company.id.in_(comp_ids)))
        ).all()
    }
    loc_map = {
        loc.id: loc.name
        for loc in (
            await db.scalars(select(Location).where(Location.id.in_(loc_ids)))
        ).all()
    }
    dept_map = {
        d.id: d.name
        for d in (
            await db.scalars(select(Department).where(Department.id.in_(dept_ids)))
        ).all()
    }
    return [
        EmployeeProfileRequestOut(
            id=r.id,
            employee_id=r.employee_id,
            is_id_pending=r.is_id_pending,
            full_name=r.full_name,
            email=r.email,
            company_id=r.company_id,
            company_name=comp_map.get(r.company_id, ""),
            location_id=r.location_id,
            location_name=loc_map.get(r.location_id, ""),
            department_id=r.department_id,
            department_name=dept_map.get(r.department_id, ""),
            status=r.status,  # type: ignore
            rejection_reason=r.rejection_reason,
            requested_by_id=r.requested_by_id,
            requester_name=users_map.get(r.requested_by_id),
            reviewed_by_id=r.reviewed_by_id,
            reviewer_name=users_map.get(r.reviewed_by_id) if r.reviewed_by_id else None,
            reviewed_at=r.reviewed_at,
            approved_employee_id=r.approved_employee_id,
            approved_requester_id=r.approved_requester_id,
            created_at=r.created_at,
        )
        for r in rows
    ]


async def _apply_employee_profile_request(
    db: DB, req: EmployeeProfileRequest, reviewer_id: UUID
) -> Employee | Requester:
    await validate_scope(db, req.location_id, req.department_id, req.company_id)

    if req.is_id_pending:
        if req.email:
            existing_req_email = await db.scalar(
                select(Requester.id).where(
                    Requester.requester_type == "nonemployee",
                    Requester.email.is_not(None),
                    func.lower(Requester.email) == req.email.lower(),
                )
            )
            if existing_req_email:
                raise HTTPException(
                    409,
                    "A non-employee or provisional requester with this email already exists",
                )
        ext_ref = await _next_nonemployee_ref(db)
        provisional_req = Requester(
            requester_type="nonemployee",
            external_ref=ext_ref,
            is_id_pending=True,
            full_name=req.full_name,
            email=req.email,
            company_id=req.company_id,
            location_id=req.location_id,
            department_id=req.department_id,
            is_active=True,
            created_by_id=req.requested_by_id,
        )
        db.add(provisional_req)
        await db.flush()
        req.status = "approved"
        req.reviewed_by_id = reviewer_id
        req.reviewed_at = now()
        req.approved_requester_id = provisional_req.id
        await db.commit()
        await db.refresh(req)
        await invalidate_duplicates_version()
        return provisional_req

    if not req.employee_id:
        raise HTTPException(
            422, "Employee ID is required for regular employee approval"
        )

    existing_emp_id = await db.scalar(
        select(Employee.id).where(Employee.employee_id == req.employee_id)
    )
    if existing_emp_id:
        raise HTTPException(409, f"Employee ID {req.employee_id} is already registered")
    if req.email:
        existing_email = await db.scalar(
            select(Employee.id).where(func.lower(Employee.email) == req.email.lower())
        )
        if existing_email:
            raise HTTPException(409, "Employee email is already registered")

    emp = Employee(
        employee_id=req.employee_id,
        full_name=req.full_name,
        email=req.email,
        company_id=req.company_id,
        location_id=req.location_id,
        department_id=req.department_id,
        is_active=True,
    )
    db.add(emp)
    await db.flush()
    emp_req = await ensure_employee_requester(db, emp)
    req.status = "approved"
    req.reviewed_by_id = reviewer_id
    req.reviewed_at = now()
    req.approved_employee_id = emp.id
    req.approved_requester_id = emp_req.id
    await db.commit()
    await db.refresh(req)
    await invalidate_duplicates_version()
    return emp


@router.post(
    "/employee-requests", status_code=201, response_model=EmployeeProfileRequestOut
)
async def create_employee_profile_request(
    body: EmployeeProfileRequestCreate,
    db: DB,
    actor: CurrentUser,
):
    if actor.role not in ("intern", "it", "supervisor", "admin"):
        raise HTTPException(403, "Not authorized to submit employee profile requests")

    clean_emp_id = (
        None if body.is_id_pending else (body.employee_id or "").strip() or None
    )
    clean_name = format_person_name_last_first(body.full_name)
    clean_email = str(body.email).strip().lower() if body.email else None

    await validate_scope(db, body.location_id, body.department_id, body.company_id)

    if not body.is_id_pending and clean_emp_id is not None:
        if await db.scalar(
            select(Employee.id).where(Employee.employee_id == clean_emp_id)
        ):
            raise HTTPException(409, f"Employee ID {clean_emp_id} already exists")
        if await db.scalar(
            select(EmployeeProfileRequest.id).where(
                EmployeeProfileRequest.status == "pending",
                EmployeeProfileRequest.employee_id == clean_emp_id,
            )
        ):
            raise HTTPException(
                409,
                f"A pending employee profile request for ID {clean_emp_id} already exists",
            )
    if clean_email:
        if await db.scalar(
            select(Employee.id).where(func.lower(Employee.email) == clean_email)
        ):
            raise HTTPException(409, "An employee with this email already exists")
        if body.is_id_pending and await db.scalar(
            select(Requester.id).where(
                Requester.requester_type == "nonemployee",
                Requester.email.is_not(None),
                func.lower(Requester.email) == clean_email,
            )
        ):
            raise HTTPException(
                409,
                "A non-employee or provisional requester with this email already exists",
            )
        if await db.scalar(
            select(EmployeeProfileRequest.id).where(
                EmployeeProfileRequest.status == "pending",
                func.lower(EmployeeProfileRequest.email) == clean_email,
            )
        ):
            raise HTTPException(
                409, "A pending employee profile request with this email already exists"
            )

    req = EmployeeProfileRequest(
        employee_id=clean_emp_id,
        is_id_pending=body.is_id_pending,
        full_name=clean_name,
        email=clean_email,
        company_id=body.company_id,
        location_id=body.location_id,
        department_id=body.department_id,
        status="pending",
        requested_by_id=actor.id,
    )
    db.add(req)
    try:
        await db.commit()
        await db.refresh(req)
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            409, "A duplicate or pending employee profile request already exists"
        ) from None

    if actor.role in ("admin", "supervisor"):
        await _apply_employee_profile_request(db, req, actor.id)

    return (await _employee_request_views(db, [req]))[0]


@router.get("/employee-requests", response_model=list[EmployeeProfileRequestOut])
async def list_employee_profile_requests(
    db: DB,
    user: CurrentUser,
    status: str | None = None,
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
):
    if user.role not in ("intern", "it", "supervisor", "admin"):
        raise HTTPException(403, "Not authorized to view employee profile requests")
    query = select(EmployeeProfileRequest).order_by(
        EmployeeProfileRequest.created_at.desc()
    )
    if user.role not in ("admin", "supervisor"):
        query = query.where(EmployeeProfileRequest.requested_by_id == user.id)
    if status and status in ("pending", "approved", "rejected"):
        query = query.where(EmployeeProfileRequest.status == status)
    rows = list((await db.scalars(query.offset(offset).limit(limit))).all())
    return await _employee_request_views(db, rows)


@router.post(
    "/employee-requests/{request_id}/approve", response_model=EmployeeProfileRequestOut
)
async def approve_employee_profile_request(
    request_id: UUID,
    db: DB,
    user: SupervisorOrAdmin,
):
    req = await db.scalar(
        select(EmployeeProfileRequest)
        .where(EmployeeProfileRequest.id == request_id)
        .with_for_update()
    )
    if not req:
        raise HTTPException(404, "Employee profile request not found")
    if req.status != "pending":
        raise HTTPException(
            409, f"Cannot approve employee request with status '{req.status}'"
        )
    await _apply_employee_profile_request(db, req, user.id)
    return (await _employee_request_views(db, [req]))[0]


@router.post(
    "/employee-requests/{request_id}/reject", response_model=EmployeeProfileRequestOut
)
async def reject_employee_profile_request(
    request_id: UUID,
    body: EmployeeProfileRequestRejectInput,
    db: DB,
    user: SupervisorOrAdmin,
):
    req = await db.scalar(
        select(EmployeeProfileRequest)
        .where(EmployeeProfileRequest.id == request_id)
        .with_for_update()
    )
    if not req:
        raise HTTPException(404, "Employee profile request not found")
    if req.status != "pending":
        raise HTTPException(
            409, f"Cannot reject employee request with status '{req.status}'"
        )
    req.status = "rejected"
    req.rejection_reason = body.rejection_reason.strip()
    req.reviewed_by_id = user.id
    req.reviewed_at = now()
    await db.commit()
    await db.refresh(req)
    return (await _employee_request_views(db, [req]))[0]


async def _load_scope_maps(
    db: DB,
    company_ids: set[UUID],
    location_ids: set[UUID],
    department_ids: set[UUID],
) -> tuple[dict[UUID, str], dict[UUID, str], dict[UUID, str]]:
    comp_map = (
        {
            c.id: c.name
            for c in (
                await db.scalars(select(Company).where(Company.id.in_(company_ids)))
            ).all()
        }
        if company_ids
        else {}
    )
    loc_map = (
        {
            loc.id: loc.name
            for loc in (
                await db.scalars(select(Location).where(Location.id.in_(location_ids)))
            ).all()
        }
        if location_ids
        else {}
    )
    dept_map = (
        {
            d.id: d.name
            for d in (
                await db.scalars(
                    select(Department).where(Department.id.in_(department_ids))
                )
            ).all()
        }
        if department_ids
        else {}
    )
    return comp_map, loc_map, dept_map


def _compute_duplicate_pairs_sync(
    parties: list[DuplicateCandidateParty], *, limit: int
) -> list[DuplicatePairOut]:
    # Precompute normalized name features once per requester (O(n) instead of O(n^2)).
    features = [precompute_name_features(p.full_name) for p in parties]
    pairs: list[DuplicatePairOut] = []
    n = len(parties)
    for i in range(n):
        feat_a = features[i]
        if not feat_a[0] or feat_a[1]:
            continue
        party_a = parties[i]
        type_a = party_a.requester_type
        for j in range(i + 1, n):
            party_b = parties[j]
            # Never suggest merging two distinct official numeric HR Employee IDs
            if type_a == "employee" and party_b.requester_type == "employee":
                continue
            feat_b = features[j]
            if not feat_b[0] or feat_b[1]:
                continue
            match = classify_duplicate_features(
                feat_a,
                feat_b,
                location_id_a=party_a.location_id,
                location_id_b=party_b.location_id,
                department_id_a=party_a.department_id,
                department_id_b=party_b.department_id,
            )
            if not match:
                continue
            reason, score = match
            if type_a == "employee":
                source, target, can_swap = party_b, party_a, False
            elif party_b.requester_type == "employee":
                source, target, can_swap = party_a, party_b, False
            else:
                can_swap = True
                score_a = (len(party_a.full_name), party_a.ticket_count)
                score_b = (len(party_b.full_name), party_b.ticket_count)
                if score_a >= score_b:
                    source, target = party_b, party_a
                else:
                    source, target = party_a, party_b

            pairs.append(
                DuplicatePairOut(
                    source=source,
                    target=target,
                    reason=reason,
                    score=score,
                    can_swap=can_swap,
                )
            )

    pairs.sort(
        key=lambda p: (
            -p.score,
            -(p.source.ticket_count + p.target.ticket_count),
            p.target.full_name.casefold(),
        )
    )
    return pairs[:limit]


_dup_pairs_adapter = TypeAdapter(list[DuplicatePairOut])


async def _load_duplicate_pairs(db: DB, *, limit: int = 100) -> list[DuplicatePairOut]:
    active_reqs = list(
        (await db.scalars(select(Requester).where(Requester.is_active.is_(True)))).all()
    )
    if len(active_reqs) < 2:
        return []

    emp_ids = {r.employee_record_id for r in active_reqs if r.employee_record_id}
    emp_code_map = (
        {
            e.id: e.employee_id
            for e in (
                await db.scalars(select(Employee).where(Employee.id.in_(emp_ids)))
            ).all()
        }
        if emp_ids
        else {}
    )

    ticket_counts: dict[UUID, int] = dict(
        (
            await db.execute(
                select(Ticket.requester_id, func.count(Ticket.id))
                .where(Ticket.requester_id.is_not(None))
                .group_by(Ticket.requester_id)
            )
        ).all()
    )

    comp_map, loc_map, dept_map = await _load_scope_maps(
        db,
        {r.company_id for r in active_reqs},
        {r.location_id for r in active_reqs},
        {r.department_id for r in active_reqs},
    )

    parties = [
        DuplicateCandidateParty(
            requester_id=r.id,
            requester_type=r.requester_type,  # type: ignore[arg-type]
            identifier=(
                emp_code_map.get(r.employee_record_id)
                if r.employee_record_id
                else r.external_ref
            ),
            full_name=r.full_name,
            email=r.email,
            company_id=r.company_id,
            location_id=r.location_id,
            department_id=r.department_id,
            company_name=comp_map.get(r.company_id, ""),
            location_name=loc_map.get(r.location_id, ""),
            department_name=dept_map.get(r.department_id, ""),
            is_id_pending=r.is_id_pending,
            ticket_count=ticket_counts.get(r.id, 0),
        )
        for r in active_reqs
    ]
    return await run_in_threadpool(_compute_duplicate_pairs_sync, parties, limit=limit)


@router.get("/directory/duplicate-check", response_model=list[DuplicateMatchItem])
async def check_duplicate_names(
    full_name: Annotated[str, Query(min_length=2, max_length=150)],
    db: DB,
    user: Annotated[
        User, Depends(require_roles("intern", "it", "supervisor", "admin"))
    ],
    location_id: UUID | None = None,
    department_id: UUID | None = None,
):
    if is_generic_placeholder_name(full_name):
        return []

    active_emps = list(
        (await db.scalars(select(Employee).where(Employee.is_active.is_(True)))).all()
    )
    active_reqs = list(
        (await db.scalars(select(Requester).where(Requester.is_active.is_(True)))).all()
    )
    emp_req_map = {
        r.employee_record_id: r.id for r in active_reqs if r.employee_record_id
    }

    comp_ids = {e.company_id for e in active_emps} | {r.company_id for r in active_reqs}
    loc_ids = {e.location_id for e in active_emps} | {
        r.location_id for r in active_reqs
    }
    dept_ids = {e.department_id for e in active_emps} | {
        r.department_id for r in active_reqs
    }
    comp_map, loc_map, dept_map = await _load_scope_maps(
        db, comp_ids, loc_ids, dept_ids
    )

    matches: list[DuplicateMatchItem] = []
    for emp in active_emps:
        res = classify_duplicate_candidate(
            full_name,
            emp.full_name,
            location_id_a=location_id,
            location_id_b=emp.location_id,
            department_id_a=department_id,
            department_id_b=emp.department_id,
        )
        if res:
            reason, score = res
            matches.append(
                DuplicateMatchItem(
                    kind="employee",
                    record_id=emp.id,
                    requester_id=emp_req_map.get(emp.id),
                    identifier=emp.employee_id,
                    full_name=emp.full_name,
                    company_name=comp_map.get(emp.company_id, ""),
                    location_name=loc_map.get(emp.location_id, ""),
                    department_name=dept_map.get(emp.department_id, ""),
                    match_reason=reason,
                    score=score,
                    is_id_pending=False,
                )
            )

    for req in active_reqs:
        if req.requester_type != "nonemployee":
            continue
        res = classify_duplicate_candidate(
            full_name,
            req.full_name,
            location_id_a=location_id,
            location_id_b=req.location_id,
            department_id_a=department_id,
            department_id_b=req.department_id,
        )
        if res:
            reason, score = res
            matches.append(
                DuplicateMatchItem(
                    kind="nonemployee",
                    record_id=req.id,
                    requester_id=req.id,
                    identifier=req.external_ref,
                    full_name=req.full_name,
                    company_name=comp_map.get(req.company_id, ""),
                    location_name=loc_map.get(req.location_id, ""),
                    department_name=dept_map.get(req.department_id, ""),
                    match_reason=reason,
                    score=score,
                    is_id_pending=req.is_id_pending,
                )
            )

    matches.sort(key=lambda m: (-m.score, m.kind != "employee", m.full_name.casefold()))
    return matches[:8]


@router.post("/directory/auto-create-unlinked", response_model=AutoCreateUnlinkedOut)
async def auto_create_from_unlinked_logs(
    db: DB,
    user: SupervisorOrAdmin,
):
    unlinked_tickets = list(
        (
            await db.scalars(
                select(Ticket).where(Ticket.requester_id.is_(None)).with_for_update()
            )
        ).all()
    )

    tbd_loc_id = await db.scalar(select(Location.id).where(Location.code == "TBD"))

    # Build lookup of existing active requesters (ensure active employees have Requester rows)
    active_emps = list(
        (await db.scalars(select(Employee).where(Employee.is_active.is_(True)))).all()
    )
    active_reqs = list(
        (await db.scalars(select(Requester).where(Requester.is_active.is_(True)))).all()
    )
    linked_emp_ids = {r.employee_record_id for r in active_reqs if r.employee_record_id}
    for emp in active_emps:
        if emp.id not in linked_emp_ids:
            active_reqs.append(await ensure_employee_requester(db, emp))

    by_name: dict[str, list[Requester]] = {}
    for req in active_reqs:
        key = normalize_person_name_key(req.full_name)
        if key:
            by_name.setdefault(key, []).append(req)

    groups: dict[str, list[Ticket]] = {}
    skipped_placeholders = 0
    for ticket in unlinked_tickets:
        raw_name = (ticket.requester_name or "").strip()
        if is_generic_placeholder_name(raw_name):
            skipped_placeholders += 1
            continue
        key = normalize_person_name_key(raw_name)
        if not key:
            skipped_placeholders += 1
            continue
        groups.setdefault(key, []).append(ticket)

    created_requesters = 0
    linked_to_existing = 0
    linked_tickets = 0
    skipped_ambiguous = 0
    event_time = now()

    for key in sorted(groups.keys()):
        group_tickets = groups[key]
        existing_matches = by_name.get(key, [])
        if len(existing_matches) > 1:
            skipped_ambiguous += 1
            continue

        if len(existing_matches) == 1:
            target_req = existing_matches[0]
            linked_to_existing += 1
        else:
            # Prefer non-TBD terminal scopes when choosing the primary profile scope
            scoped_counts = Counter(
                (t.company_id, t.location_id, t.department_id)
                for t in group_tickets
                if not (tbd_loc_id and t.location_id == tbd_loc_id)
            )
            if not scoped_counts:
                scoped_counts = Counter(
                    (t.company_id, t.location_id, t.department_id)
                    for t in group_tickets
                )
            comp_id, loc_id, dept_id = scoped_counts.most_common(1)[0][0]
            formatted_name = format_person_name_last_first(
                group_tickets[0].requester_name
            )
            ext_ref = await _next_nonemployee_ref(db)
            target_req = Requester(
                requester_type="nonemployee",
                external_ref=ext_ref,
                is_id_pending=True,
                full_name=formatted_name,
                email=None,
                company_id=comp_id,
                location_id=loc_id,
                department_id=dept_id,
                is_active=True,
                created_by_id=user.id,
            )
            db.add(target_req)
            await db.flush()
            by_name.setdefault(key, []).append(target_req)
            created_requesters += 1

        for ticket in group_tickets:
            prev_name = ticket.requester_name
            ticket.requester_id = target_req.id
            ticket.employee_id = target_req.employee_record_id
            ticket.requester_name = target_req.full_name
            if ticket.requester_contact_enc is None and target_req.email:
                ticket.requester_contact_enc = encrypt(target_req.email)
            record_ticket_event(
                db,
                ticket_id=ticket.id,
                event_type="requester_linked",
                actor_id=user.id,
                actor_name=user.full_name,
                actor_role=user.role,
                at=event_time,
                changes={
                    "previous_requester_name": prev_name,
                    "linked_requester_id": str(target_req.id),
                    "linked_full_name": target_req.full_name,
                    "external_ref": target_req.external_ref,
                    "source": "auto_create_unlinked",
                },
            )
            linked_tickets += 1

    if linked_tickets > 0:
        await invalidate_queue_version()
    await db.commit()
    await invalidate_duplicates_version()

    duplicate_pairs = await _load_duplicate_pairs(db, limit=200)
    return AutoCreateUnlinkedOut(
        created_requesters=created_requesters,
        linked_to_existing=linked_to_existing,
        linked_tickets=linked_tickets,
        skipped_placeholders=skipped_placeholders,
        skipped_ambiguous=skipped_ambiguous,
        duplicate_candidates_found=len(duplicate_pairs),
    )


@router.get("/directory/duplicate-candidates", response_model=list[DuplicatePairOut])
async def list_duplicate_candidates(
    db: DB,
    user: SupervisorOrAdmin,
    limit: int = Query(100, ge=1, le=200),
):
    cache_key: str | None = None
    try:
        version = await cache.get("dup:version") or "0"
        cache_key = f"dup:{version}:{limit}"
        cached = await cache.get(cache_key)
        if cached:
            return Response(decrypt(cached), media_type="application/json")
    except RedisError as exc:
        logging.getLogger(__name__).warning(
            "Redis read failed in duplicate candidates cache; falling back to DB: %s",
            exc,
        )
        cache_key = None

    pairs = await _load_duplicate_pairs(db, limit=limit)
    payload = _dup_pairs_adapter.dump_json(pairs).decode()
    if cache_key is not None:
        try:
            await cache.set(cache_key, encrypt(payload), ex=300)
        except RedisError as exc:
            logging.getLogger(__name__).warning(
                "Redis write failed in duplicate candidates cache: %s", exc
            )
    return Response(payload, media_type="application/json")


@router.post("/directory/merge-requesters", response_model=MergeRequestersOut)
async def merge_requesters(
    body: MergeRequestersInput,
    db: DB,
    user: SupervisorOrAdmin,
):
    if body.source_requester_id == body.target_requester_id:
        raise HTTPException(
            422, "Source and target requester must be different records"
        )

    # Lock in consistent UUID order to prevent deadlocks
    ordered_ids = sorted([body.source_requester_id, body.target_requester_id], key=str)
    locked_rows = {
        r.id: r
        for r in (
            await db.scalars(
                select(Requester)
                .where(Requester.id.in_(ordered_ids))
                .order_by(Requester.id)
                .with_for_update()
            )
        ).all()
    }
    source = locked_rows.get(body.source_requester_id)
    target = locked_rows.get(body.target_requester_id)
    if not source or not target:
        raise HTTPException(404, "Source or target requester record not found")
    if not source.is_active:
        raise HTTPException(409, "Source requester is already inactive")
    if not target.is_active:
        raise HTTPException(409, "Cannot merge into an inactive requester record")
    if source.requester_type == "employee":
        raise HTTPException(
            409,
            "Verified numeric HR employees cannot be merged away; merge the NE-ID record into the Verified Employee instead",
        )

    event_time = now()
    transferred_tickets = list(
        (
            await db.scalars(
                select(Ticket).where(Ticket.requester_id == source.id).with_for_update()
            )
        ).all()
    )
    for t in transferred_tickets:
        prev_name = t.requester_name
        t.requester_id = target.id
        t.employee_id = target.employee_record_id
        t.requester_name = target.full_name
        if (
            t.status in ("OPEN", "PROG", "RESL")
            and t.requester_contact_enc is None
            and target.email
        ):
            t.requester_contact_enc = encrypt(target.email)
        record_ticket_event(
            db,
            ticket_id=t.id,
            event_type="requester_merged",
            actor_id=user.id,
            actor_name=user.full_name,
            actor_role=user.role,
            at=event_time,
            changes={
                "merged_from_requester_id": str(source.id),
                "merged_from_ref": source.external_ref,
                "previous_requester_name": prev_name,
                "target_requester_id": str(target.id),
                "target_full_name": target.full_name,
            },
        )

    asset_res = await db.execute(
        update(Asset)
        .where(Asset.assigned_requester_id == source.id)
        .values(assigned_requester_id=target.id)
    )
    del_req_res = await db.execute(
        update(TicketDelegation)
        .where(TicketDelegation.requester_id == source.id)
        .values(requester_id=target.id)
    )
    del_target_res = await db.execute(
        update(TicketDelegation)
        .where(TicketDelegation.delegate_requester_id == source.id)
        .values(
            delegate_requester_id=target.id,
            delegate_employee_id=target.employee_record_id,
        )
    )
    target_emp_num: str | None = None
    if target.employee_record_id:
        target_emp = await db.get(Employee, target.employee_record_id)
        if target_emp:
            target_emp_num = target_emp.employee_id
    else:
        target_emp = None

    pjr_values: dict[str, object] = {
        "requester_id": target.id,
        "requester_name": target.full_name,
    }
    if target_emp_num:
        pjr_values["employee_id"] = target_emp_num
    pjr_res = await db.execute(
        update(PastJobRequest)
        .where(PastJobRequest.requester_id == source.id)
        .values(**pjr_values)
    )

    email_recovered = False
    if target.email is None and source.email:
        recovered_email = source.email
        source.email = None
        await db.flush()
        target.email = recovered_email
        if target_emp and target_emp.email is None:
            target_emp.email = recovered_email
        email_recovered = True

    merged_tickets_cnt = len(transferred_tickets)
    merged_assets_cnt = asset_res.rowcount or 0
    merged_delegations_cnt = (del_req_res.rowcount or 0) + (
        del_target_res.rowcount or 0
    )
    merged_past_jobs_cnt = pjr_res.rowcount or 0

    merge_log = RequesterMergeLog(
        source_requester_id=source.id,
        source_identifier=source.external_ref,
        source_full_name=source.full_name,
        target_requester_id=target.id,
        target_identifier=target_emp_num or target.external_ref,
        target_full_name=target.full_name,
        merged_tickets=merged_tickets_cnt,
        merged_assets=merged_assets_cnt,
        merged_delegations=merged_delegations_cnt,
        merged_past_jobs=merged_past_jobs_cnt,
        email_recovered=email_recovered,
        merged_by_id=user.id,
        merged_by_name=user.full_name,
        created_at=event_time,
    )
    db.add(merge_log)

    source.is_active = False
    await invalidate_queue_version()
    await db.commit()
    await invalidate_duplicates_version()
    await db.refresh(target)

    return MergeRequestersOut(
        target=RequesterOut.model_validate(target),
        merged_tickets=merged_tickets_cnt,
        merged_assets=merged_assets_cnt,
        merged_delegations=merged_delegations_cnt,
        merged_past_jobs=merged_past_jobs_cnt,
    )


@router.get("/directory/merge-logs", response_model=list[RequesterMergeLogOut])
async def list_requester_merge_logs(
    db: DB,
    user: SupervisorOrAdmin,
    q: str | None = None,
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=200),
):
    stmt = select(RequesterMergeLog)
    if q and q.strip():
        clean_q = f"%{q.strip().lower()}%"
        stmt = stmt.where(
            or_(
                func.lower(RequesterMergeLog.source_full_name).like(clean_q),
                func.lower(RequesterMergeLog.target_full_name).like(clean_q),
                func.lower(func.coalesce(RequesterMergeLog.source_identifier, "")).like(
                    clean_q
                ),
                func.lower(func.coalesce(RequesterMergeLog.target_identifier, "")).like(
                    clean_q
                ),
                func.lower(RequesterMergeLog.merged_by_name).like(clean_q),
            )
        )
    rows = list(
        (
            await db.scalars(
                stmt.order_by(
                    RequesterMergeLog.created_at.desc(), RequesterMergeLog.id.desc()
                )
                .offset(offset)
                .limit(limit)
            )
        ).all()
    )
    return rows
