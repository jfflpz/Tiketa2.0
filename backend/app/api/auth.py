import json
import logging
import secrets
import smtplib
import time
from typing import Annotated
from urllib.parse import urlencode
from uuid import UUID, uuid4

from fastapi import APIRouter, Cookie, HTTPException, Request, Response
from sqlalchemy import func, or_, select
from starlette.concurrency import run_in_threadpool

from app.api.deps import DB, CurrentUser, validated_user
from app.core.cache import INCREMENT, cache, rate_limit
from app.core.config import settings
from app.core.security import (
    digest,
    hash_password,
    hasher,
    issue_token,
    verify_password,
)
from app.models import AccountRequest, User, UserProfilePhoto
from app.schemas import (
    ChangePasswordRequest,
    EmailChangeConfirm,
    EmailChangeRequest,
    Login,
    PasswordRecoveryConfirm,
    PasswordRecoveryRequest,
    TokenOut,
    UserOut,
)
from app.services import mail

logger = logging.getLogger(__name__)


async def build_user_out(db: DB, user: User) -> UserOut:
    photo = (
        await db.execute(
            select(UserProfilePhoto.updated_at).where(
                UserProfilePhoto.user_id == user.id
            )
        )
    ).scalar_one_or_none()
    avatar_url = (
        f"/api/v1/users/{user.id}/photo?v={int(photo.timestamp())}" if photo else None
    )
    avail_by_name = None
    if user.availability_updated_by_id:
        editor = await db.get(User, user.availability_updated_by_id)
        if editor:
            avail_by_name = editor.full_name
    return UserOut(
        id=user.id,
        username=user.username,
        email=user.email,
        full_name=user.full_name,
        role=user.role,
        staff_title=user.staff_title,
        department=user.department,
        location_id=user.location_id,
        is_active=user.is_active,
        avatar_url=avatar_url,
        avatar_updated_at=photo,
        custom_permissions=list(user.custom_permissions or []),
        effective_permissions=user.effective_permissions,
        availability_status=user.availability_status,  # type: ignore
        availability_note=user.availability_note,
        availability_updated_at=user.availability_updated_at,
        availability_updated_by_id=user.availability_updated_by_id,
        availability_updated_by_name=avail_by_name,
    )


router = APIRouter(prefix="/auth", tags=["Authentication"])
COOKIE_PATH = "/api/v1/auth"
DUMMY_HASH = hash_password("unavailable-user-timing-padding")
ROTATE = """
if redis.call('GET', KEYS[1]) ~= ARGV[1] then return 0 end
redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
return 1
"""


def set_cookie(response: Response, token: str):
    is_prod = settings.ENVIRONMENT == "production"
    response.set_cookie(
        "refresh_token",
        token,
        httponly=True,
        secure=is_prod,
        samesite="none" if is_prod else "strict",
        path=COOKIE_PATH,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
    )


def clear_cookie(response: Response):
    is_prod = settings.ENVIRONMENT == "production"
    response.delete_cookie(
        "refresh_token",
        path=COOKIE_PATH,
        httponly=True,
        samesite="none" if is_prod else "strict",
        secure=is_prod,
    )


def check_origin(request: Request):
    origin = request.headers.get("origin")
    if not origin:
        return
    norm_origin = origin.rstrip("/")
    allowed = {o.rstrip("/") for o in settings.CORS_ORIGINS}
    if norm_origin in allowed:
        return
    if settings.ENVIRONMENT == "development":
        from urllib.parse import urlparse

        parsed = urlparse(norm_origin)
        if parsed.hostname in (
            "localhost",
            "127.0.0.1",
            "0.0.0.0",
            "testserver",
            "::1",
            "[::1]",
        ) or (
            parsed.hostname
            and (
                parsed.hostname.startswith("192.168.")
                or parsed.hostname.startswith("10.")
                or parsed.hostname.startswith("172.")
                or parsed.hostname.startswith("169.254.")
            )
        ):
            return
    raise HTTPException(403, "Untrusted origin")


@router.post("/login", response_model=TokenOut)
async def login(body: Login, request: Request, response: Response, db: DB):
    check_origin(request)
    client_ip = request.client.host if request.client else "unknown"
    keys = [
        f"login:ip:{digest(client_ip)}:{digest(body.username.lower())}",
    ]
    if any(int(value or 0) >= 5 for value in await cache.mget(keys)):
        raise HTTPException(
            429, "Too many failed attempts", headers={"Retry-After": "900"}
        )
    user = await db.scalar(
        select(User).where(
            or_(
                func.lower(User.username) == body.username.lower(),
                func.lower(User.email) == body.username.lower(),
            )
        )
    )
    valid = await run_in_threadpool(
        verify_password, body.password, user.password_hash if user else DUMMY_HASH
    )
    if not valid or not user or not user.is_active:
        for key in keys:
            await cache.eval(INCREMENT, 1, key, 900)
        raise HTTPException(401, "Invalid credentials")
    if not user.password_hash.startswith("$argon2id$") or hasher.check_needs_rehash(
        user.password_hash
    ):
        user.password_hash = await run_in_threadpool(hash_password, body.password)
        await db.commit()
    # Successful logins do not reset IP counters for other accounts.
    await cache.delete(*keys)
    sid = str(uuid4())
    access, _ = issue_token(user, "access", sid)
    refresh, claims = issue_token(user, "refresh", sid)
    await cache.set(
        "refresh:" + sid, claims["jti"], ex=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400
    )
    set_cookie(response, refresh)
    return TokenOut(access_token=access, user=await build_user_out(db, user))


@router.post("/refresh", response_model=TokenOut)
async def refresh(
    request: Request,
    response: Response,
    db: DB,
    refresh_token: Annotated[str | None, Cookie()] = None,
):
    check_origin(request)
    if not refresh_token:
        raise HTTPException(401, "Refresh cookie required")
    user, old = await validated_user(refresh_token, "refresh", db)
    new_token, new = issue_token(user, "refresh", old["sid"])
    rotated = await cache.eval(
        ROTATE,
        1,
        "refresh:" + old["sid"],
        old["jti"],
        new["jti"],
        settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
    )
    if not rotated:
        raise HTTPException(401, "Refresh token already consumed")
    access, _ = issue_token(user, "access", old["sid"])
    set_cookie(response, new_token)
    return TokenOut(access_token=access, user=await build_user_out(db, user))


@router.post("/logout", status_code=204)
async def logout(request: Request, response: Response, db: DB, user: CurrentUser):
    check_origin(request)
    _, claims = await validated_user(
        request.headers["authorization"].split()[1], "access", db
    )
    async with cache.pipeline(transaction=True) as pipeline:
        pipeline.set(
            "revoked:" + claims["jti"], "1", ex=max(1, claims["exp"] - int(time.time()))
        )
        pipeline.set(
            "session-revoked:" + claims["sid"],
            "1",
            ex=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400 + 900,
        )
        pipeline.delete("refresh:" + claims["sid"])
        await pipeline.execute()
    clear_cookie(response)


@router.get("/me", response_model=UserOut)
async def me(user: CurrentUser, db: DB):
    return await build_user_out(db, user)


@router.post("/change-password")
async def change_password(
    body: ChangePasswordRequest,
    response: Response,
    db: DB,
    user: CurrentUser,
):
    valid = await run_in_threadpool(
        verify_password, body.current_password, user.password_hash
    )
    if not valid:
        raise HTTPException(401, "Current password is incorrect")
    if body.new_password != body.confirm_password:
        raise HTTPException(422, "New password and confirmation do not match")
    if body.new_password == body.current_password:
        raise HTTPException(422, "New password must differ from current password")

    user.password_hash = await run_in_threadpool(hash_password, body.new_password)
    user.token_version += 1
    await db.commit()
    clear_cookie(response)
    return {"message": "Password changed; all active sessions invalidated"}


@router.post("/change-email/request")
async def request_email_change(
    body: EmailChangeRequest,
    db: DB,
    user: CurrentUser,
):
    await rate_limit(f"emailchg_req:{user.id}", 5, 900)
    valid = await run_in_threadpool(
        verify_password, body.current_password, user.password_hash
    )
    if not valid:
        raise HTTPException(401, "Current password is incorrect")

    new_email = str(body.new_email).strip().lower()
    if new_email == user.email.strip().lower():
        raise HTTPException(422, "New email must differ from current email")

    existing_user = await db.scalar(
        select(User.id).where(func.lower(User.email) == new_email)
    )
    pending_req = await db.scalar(
        select(AccountRequest.id).where(
            AccountRequest.status == "pending",
            func.lower(AccountRequest.email) == new_email,
        )
    )
    if existing_user or pending_req:
        raise HTTPException(409, "An account with this email already exists")

    code = f"{secrets.randbelow(1_000_000):06d}"
    key = f"emailchg:{user.id}"
    tries_key = f"emailchg_tries:{user.id}"
    await cache.set(
        key,
        json.dumps({"email": new_email, "code_hash": digest(code)}),
        ex=900,
    )
    await cache.delete(tries_key)

    try:
        await mail.send_email_change_verification(new_email, user.username, code)
    except (OSError, smtplib.SMTPException):
        if settings.ENVIRONMENT == "production":
            await cache.delete(key, tries_key)
            raise HTTPException(
                503,
                "Verification email delivery failed; please check the address and try again",
            ) from None
        logger.warning("Email change verification delivery failed in non-production")

    out = {"message": f"Verification code sent to {new_email}."}
    if settings.ENVIRONMENT != "production":
        out["verification_code"] = code
    return out


@router.post("/change-email/confirm", response_model=UserOut)
async def confirm_email_change(
    body: EmailChangeConfirm,
    db: DB,
    user: CurrentUser,
):
    key = f"emailchg:{user.id}"
    tries_key = f"emailchg_tries:{user.id}"
    raw_pending = await cache.get(key)
    if not raw_pending:
        raise HTTPException(400, "Invalid or expired verification code")

    tries = int(await cache.get(tries_key) or 0)
    if tries >= 5:
        await cache.delete(key, tries_key)
        raise HTTPException(429, "Too many invalid attempts; please request a new code")

    pending = json.loads(raw_pending)
    if not secrets.compare_digest(digest(body.code.strip()), pending["code_hash"]):
        new_tries = await cache.eval(INCREMENT, 1, tries_key, 900)
        if int(new_tries) >= 5:
            await cache.delete(key, tries_key)
            raise HTTPException(
                429, "Too many invalid attempts; please request a new code"
            )
        raise HTTPException(400, "Invalid or expired verification code")

    new_email = pending["email"]
    db_user = await db.get(User, user.id, with_for_update=True)
    if not db_user or not db_user.is_active:
        raise HTTPException(400, "Account unavailable")

    collision = await db.scalar(
        select(User.id).where(
            func.lower(User.email) == new_email,
            User.id != db_user.id,
        )
    )
    if collision:
        await cache.delete(key, tries_key)
        raise HTTPException(409, "An account with this email already exists")

    db_user.email = new_email
    await db.commit()
    await db.refresh(db_user)
    await cache.delete(key, tries_key)
    return await build_user_out(db, db_user)


@router.post("/password-recovery/request")
async def request_password_recovery(
    body: PasswordRecoveryRequest,
    request: Request,
    db: DB,
):
    ident = body.identifier.strip().lower()
    client_ip = request.client.host if request.client else "unknown"
    await rate_limit("pwrec_ip:" + digest(client_ip), 10, 900)
    await rate_limit("pwrec_id:" + digest(ident), 5, 900)

    user = await db.scalar(
        select(User).where(
            or_(
                func.lower(User.username) == ident,
                func.lower(User.email) == ident,
            )
        )
    )
    generic = {
        "message": "If an active matching account exists, recovery instructions have been sent."
    }
    if not user or not user.is_active:
        return generic

    token = secrets.token_urlsafe(32)
    await cache.set("pwrec:" + digest(token), str(user.id), ex=900)

    try:
        await mail.send_password_recovery(user.email, user.username, token)
    except (OSError, smtplib.SMTPException):
        if settings.ENVIRONMENT == "production":
            await cache.delete("pwrec:" + digest(token))
            raise HTTPException(
                503, "Recovery delivery failed; please try again"
            ) from None
        logger.warning("Password recovery email delivery failed in non-production")

    if settings.ENVIRONMENT != "production":
        base = settings.PUBLIC_BASE_URL.rstrip("/")
        generic["recovery_url"] = f"{base}/recover?{urlencode({'token': token})}"
    return generic


@router.post("/password-recovery/confirm")
async def confirm_password_recovery(
    body: PasswordRecoveryConfirm,
    response: Response,
    db: DB,
):
    if body.new_password != body.confirm_password:
        raise HTTPException(422, "New password and confirmation do not match")

    user_id_str = await cache.getdel("pwrec:" + digest(body.token))
    if not user_id_str:
        raise HTTPException(400, "Invalid or expired recovery token")

    try:
        uid = UUID(user_id_str)
    except ValueError:
        raise HTTPException(400, "Invalid or expired recovery token") from None

    user = await db.get(User, uid, with_for_update=True)
    if not user or not user.is_active:
        raise HTTPException(400, "Account unavailable for password recovery")

    user.password_hash = await run_in_threadpool(hash_password, body.new_password)
    user.token_version += 1
    await db.commit()
    clear_cookie(response)
    return {"message": "Password reset successful; all sessions invalidated"}
