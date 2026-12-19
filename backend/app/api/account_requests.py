import re
import secrets
import unicodedata
from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from starlette.concurrency import run_in_threadpool

from app.api.deps import DB, CurrentUser, SupervisorOrAdmin
from app.core.names import format_person_name_last_first
from app.core.security import hash_password
from app.models import AccountRequest, Location, User
from app.schemas import (
    AccountRequestApprovalOut,
    AccountRequestCreate,
    AccountRequestOut,
    AccountRequestRejectInput,
    UserOut,
)

router = APIRouter(prefix="/account-requests", tags=["Account Requests"])


def normalize_username_base(full_name: str) -> str:
    ascii_name = (
        unicodedata.normalize("NFKD", full_name)
        .encode("ascii", "ignore")
        .decode("ascii")
        .lower()
    )
    base = re.sub(r"[^a-z0-9]+", ".", ascii_name).strip(".")[:40].strip(".")
    if not base:
        base = "user"
    while len(base) < 3:
        base += "0"
    return base


async def generate_unique_username(db: DB, full_name: str) -> str:
    base = normalize_username_base(full_name)
    taken_users = set(
        (
            await db.scalars(
                select(func.lower(User.username)).where(
                    func.lower(User.username).like(f"{base}%")
                )
            )
        ).all()
    )
    taken_pending = set(
        (
            await db.scalars(
                select(func.lower(AccountRequest.username)).where(
                    AccountRequest.status == "pending",
                    AccountRequest.request_type == "create",
                    func.lower(AccountRequest.username).like(f"{base}%"),
                )
            )
        ).all()
    )
    taken = taken_users | taken_pending
    if base not in taken:
        return base
    suffix = 2
    while f"{base}{suffix}" in taken:
        suffix += 1
    return f"{base}{suffix}"


async def _ensure_not_last_active_lead(db: DB, target: User, action: str) -> None:
    if target.role not in ("admin", "supervisor"):
        return
    lead_count = await db.scalar(
        select(func.count())
        .select_from(User)
        .where(User.role == target.role, User.is_active.is_(True))
    )
    if (lead_count or 0) <= 1:
        label = "administrator" if target.role == "admin" else "supervisor"
        raise HTTPException(409, f"Cannot {action} the last active {label}")


async def _apply_create_request(
    db: DB, req: AccountRequest, reviewer_id: UUID
) -> tuple[User, str]:
    temp_password = secrets.token_urlsafe(12)
    pwd_hash = await run_in_threadpool(hash_password, temp_password)

    candidate_username = req.username
    new_user: User | None = None
    for attempt in range(5):
        new_user = User(
            username=candidate_username,
            email=req.email,
            full_name=format_person_name_last_first(req.full_name),
            role=req.role,
            staff_title=req.staff_title,
            department=req.department,
            location_id=req.location_id,
            password_hash=pwd_hash,
            is_active=True,
        )
        db.add(new_user)
        req.username = candidate_username
        req.status = "approved"
        req.reviewed_by_id = reviewer_id
        req.reviewed_at = datetime.now(UTC)
        try:
            await db.commit()
            await db.refresh(new_user)
            break
        except IntegrityError:
            await db.rollback()
            req = await db.scalar(
                select(AccountRequest)
                .where(AccountRequest.id == req.id)
                .with_for_update()
            )
            if attempt == 4 or not req:
                raise HTTPException(
                    409, "Username or email collision during approval"
                ) from None
            candidate_username = await generate_unique_username(db, req.full_name)

    assert new_user is not None
    return new_user, temp_password


async def _apply_target_request(db: DB, req: AccountRequest, reviewer_id: UUID) -> User:
    target = await db.get(User, req.target_user_id, with_for_update=True)
    if not target:
        raise HTTPException(404, "Target user not found")

    if req.request_type == "deactivate":
        await _ensure_not_last_active_lead(db, target, "deactivate")
        target.is_active = False
        target.token_version += 1
    elif req.request_type == "role_change":
        if target.role != req.role:
            await _ensure_not_last_active_lead(db, target, "change role of")
        target.role = req.role  # type: ignore
        target.token_version += 1

    req.status = "approved"
    req.reviewed_by_id = reviewer_id
    req.reviewed_at = datetime.now(UTC)
    await db.commit()
    await db.refresh(target)
    return target


@router.post("", status_code=201, response_model=AccountRequestOut)
async def submit_account_request(
    body: AccountRequestCreate, db: DB, actor: SupervisorOrAdmin
):
    """Admin proposes create/deactivate/role_change for Supervisor approval; Supervisor applies immediately."""
    actor_id = actor.id
    actor_full_name = actor.full_name
    auto_approve = actor.role == "supervisor"
    if body.request_type == "create":
        clean_email = str(body.email).strip().lower()
        existing_email_user = await db.scalar(
            select(User.id).where(func.lower(User.email) == clean_email)
        )
        if existing_email_user:
            raise HTTPException(
                409, "A user with this username or email already exists"
            )
        pending_email_req = await db.scalar(
            select(AccountRequest.id).where(
                AccountRequest.status == "pending",
                AccountRequest.request_type == "create",
                func.lower(AccountRequest.email) == clean_email,
            )
        )
        if pending_email_req:
            raise HTTPException(
                409,
                "A pending creation request with this username or email already exists",
            )

        loc = None
        if body.location_id:
            loc = await db.get(Location, body.location_id)

        # Capture scalars before retry loop: db.rollback() expires ORM instances on AsyncSession
        loc_name = loc.name if loc else None

        max_attempts = 1 if body.username else 5
        req: AccountRequest | None = None
        for attempt in range(max_attempts):
            clean_username = (
                body.username.strip().lower()
                if body.username
                else await generate_unique_username(db, body.full_name or "")
            )
            if body.username:
                if await db.scalar(
                    select(User.id).where(func.lower(User.username) == clean_username)
                ):
                    raise HTTPException(
                        409, "A user with this username or email already exists"
                    )
                if await db.scalar(
                    select(AccountRequest.id).where(
                        AccountRequest.status == "pending",
                        AccountRequest.request_type == "create",
                        func.lower(AccountRequest.username) == clean_username,
                    )
                ):
                    raise HTTPException(
                        409,
                        "A pending creation request with this username or email already exists",
                    )

            req = AccountRequest(
                request_type="create",
                username=clean_username,
                email=clean_email,
                full_name=format_person_name_last_first(body.full_name),  # type: ignore
                role=body.role,  # type: ignore
                staff_title=body.staff_title.strip() if body.staff_title else None,
                location_id=body.location_id,
                department=body.department,
                requested_by_id=actor_id,
                status="pending",
            )
            db.add(req)
            try:
                await db.commit()
                await db.refresh(req)
                break
            except IntegrityError:
                await db.rollback()
                if attempt == max_attempts - 1:
                    raise HTTPException(
                        409,
                        "A pending creation request with this username or email already exists",
                    ) from None

        assert req is not None
        temp_password = None
        if auto_approve:
            _, temp_password = await _apply_create_request(db, req, actor_id)
            await db.refresh(req)

        return AccountRequestOut(
            id=req.id,
            request_type="create",
            target_user_id=None,
            username=req.username,
            email=req.email,
            full_name=format_person_name_last_first(req.full_name),
            role=req.role,
            staff_title=req.staff_title,
            department=req.department,
            location_id=req.location_id,
            location_name=loc_name,
            status=req.status,  # type: ignore
            requested_by_id=actor_id,
            requester_name=actor_full_name,
            reviewed_by_id=req.reviewed_by_id,
            reviewer_name=actor_full_name if auto_approve else None,
            reviewed_at=req.reviewed_at,
            created_at=req.created_at,
            temporary_password=temp_password,
        )

    else:
        # request_type in ('deactivate', 'role_change')
        target = await db.get(User, body.target_user_id)
        if not target:
            raise HTTPException(404, "Target user not found")
        if not target.is_active:
            raise HTTPException(
                409,
                "User is already deactivated"
                if body.request_type == "deactivate"
                else "Cannot change role of an inactive user",
            )

        if body.request_type == "deactivate":
            await _ensure_not_last_active_lead(db, target, "deactivate")
        else:
            if target.role == body.role:
                raise HTTPException(422, f"User already has role '{body.role}'")
            await _ensure_not_last_active_lead(db, target, "change role of")

        pending_same = await db.scalar(
            select(AccountRequest).where(
                AccountRequest.status == "pending",
                AccountRequest.request_type == body.request_type,
                AccountRequest.target_user_id == target.id,
            )
        )
        if pending_same:
            raise HTTPException(
                409,
                f"A pending {body.request_type.replace('_', ' ')} request for this user already exists",
            )

        loc = await db.get(Location, target.location_id) if target.location_id else None
        loc_name = loc.name if loc else None

        req = AccountRequest(
            request_type=body.request_type,
            target_user_id=target.id,
            username=target.username,
            email=target.email,
            full_name=target.full_name,
            role=body.role if body.request_type == "role_change" else target.role,
            location_id=target.location_id,
            requested_by_id=actor_id,
            status="pending",
        )
        db.add(req)
        await db.commit()
        await db.refresh(req)

        if auto_approve:
            await _apply_target_request(db, req, actor_id)
            await db.refresh(req)

        return AccountRequestOut(
            id=req.id,
            request_type=req.request_type,  # type: ignore
            target_user_id=target.id,
            username=req.username,
            email=req.email,
            full_name=format_person_name_last_first(req.full_name),
            role=req.role,
            department=None,
            location_id=req.location_id,
            location_name=loc_name,
            status=req.status,  # type: ignore
            requested_by_id=actor_id,
            requester_name=actor_full_name,
            reviewed_by_id=req.reviewed_by_id,
            reviewer_name=actor_full_name if auto_approve else None,
            reviewed_at=req.reviewed_at,
            created_at=req.created_at,
        )


@router.get("", response_model=list[AccountRequestOut])
async def list_account_requests(
    db: DB,
    user: CurrentUser,
    status: str | None = None,
    offset: int = Query(0, ge=0),
    limit: int = Query(50, ge=1, le=100),
):
    if user.role not in ("admin", "supervisor"):
        raise HTTPException(
            403, "Insufficient role permissions to view account requests"
        )

    query = select(AccountRequest).order_by(AccountRequest.created_at.desc())
    if status and status in ("pending", "approved", "rejected"):
        query = query.where(AccountRequest.status == status)

    query = query.offset(offset).limit(limit)
    rows = (await db.scalars(query)).all()

    req_ids = {r.requested_by_id for r in rows if r.requested_by_id}
    rev_ids = {r.reviewed_by_id for r in rows if r.reviewed_by_id}
    loc_ids = {r.location_id for r in rows if r.location_id}

    users_map = {}
    if req_ids | rev_ids:
        u_list = (
            await db.scalars(select(User).where(User.id.in_(req_ids | rev_ids)))
        ).all()
        users_map = {u.id: u.full_name for u in u_list}

    locs_map = {}
    if loc_ids:
        l_list = (
            await db.scalars(select(Location).where(Location.id.in_(loc_ids)))
        ).all()
        locs_map = {loc.id: loc.name for loc in l_list}

    return [
        AccountRequestOut(
            id=r.id,
            request_type=r.request_type,  # type: ignore
            target_user_id=r.target_user_id,
            username=r.username,
            email=r.email,
            full_name=r.full_name,
            role=r.role,
            staff_title=r.staff_title,
            department=r.department,
            location_id=r.location_id,
            location_name=locs_map.get(r.location_id),
            status=r.status,  # type: ignore
            rejection_reason=r.rejection_reason,
            requested_by_id=r.requested_by_id,
            requester_name=users_map.get(r.requested_by_id),
            reviewed_by_id=r.reviewed_by_id,
            reviewer_name=users_map.get(r.reviewed_by_id),
            reviewed_at=r.reviewed_at,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.post("/{request_id}/approve", response_model=AccountRequestApprovalOut)
async def approve_account_request(request_id: UUID, db: DB, user: CurrentUser):
    if user.role != "supervisor":
        raise HTTPException(403, "Only supervisors can approve account requests")

    # Lock row to prevent concurrency race
    req = await db.scalar(
        select(AccountRequest).where(AccountRequest.id == request_id).with_for_update()
    )
    if not req:
        raise HTTPException(404, "Account request not found")
    if req.status != "pending":
        raise HTTPException(409, f"Cannot approve request with status '{req.status}'")

    if req.request_type == "create":
        new_user, temp_password = await _apply_create_request(db, req, user.id)
        return AccountRequestApprovalOut(
            request_type="create",
            user=UserOut(
                id=new_user.id,
                username=new_user.username,
                email=new_user.email,
                full_name=new_user.full_name,
                role=new_user.role,  # type: ignore
                staff_title=new_user.staff_title,
                department=new_user.department,
                location_id=new_user.location_id,
                is_active=new_user.is_active,
                custom_permissions=list(new_user.custom_permissions or []),
                effective_permissions=new_user.effective_permissions,
            ),
            temporary_password=temp_password,
        )

    else:
        target = await _apply_target_request(db, req, user.id)
        return AccountRequestApprovalOut(
            request_type=req.request_type,  # type: ignore
            user=UserOut(
                id=target.id,
                username=target.username,
                email=target.email,
                full_name=target.full_name,
                role=target.role,  # type: ignore
                staff_title=target.staff_title,
                department=target.department,
                location_id=target.location_id,
                is_active=target.is_active,
                custom_permissions=list(target.custom_permissions or []),
                effective_permissions=target.effective_permissions,
            ),
            temporary_password=None,
        )


@router.post("/{request_id}/reject", response_model=AccountRequestOut)
async def reject_account_request(
    request_id: UUID,
    body: AccountRequestRejectInput,
    db: DB,
    user: CurrentUser,
):
    if user.role != "supervisor":
        raise HTTPException(403, "Only supervisors can reject account requests")

    req = await db.scalar(
        select(AccountRequest).where(AccountRequest.id == request_id).with_for_update()
    )
    if not req:
        raise HTTPException(404, "Account request not found")
    if req.status != "pending":
        raise HTTPException(409, f"Cannot reject request with status '{req.status}'")

    req.status = "rejected"
    req.rejection_reason = body.rejection_reason
    req.reviewed_by_id = user.id
    req.reviewed_at = datetime.now(UTC)

    await db.commit()
    await db.refresh(req)

    req_user = await db.get(User, req.requested_by_id)
    return AccountRequestOut(
        id=req.id,
        request_type=req.request_type,  # type: ignore
        target_user_id=req.target_user_id,
        username=req.username,
        email=req.email,
        full_name=req.full_name,
        role=req.role,
        department=req.department,
        location_id=req.location_id,
        status="rejected",
        rejection_reason=req.rejection_reason,
        requested_by_id=req.requested_by_id,
        requester_name=req_user.full_name if req_user else None,
        reviewed_by_id=user.id,
        reviewer_name=user.full_name,
        reviewed_at=req.reviewed_at,
        created_at=req.created_at,
    )
