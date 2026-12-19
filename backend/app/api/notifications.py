from fastapi import APIRouter
from pydantic import BaseModel, Field
from sqlalchemy import delete, select

from app.api.deps import DB, CurrentUser
from app.core.config import settings
from app.models import PushSubscription
from app.services.push import is_push_configured

router = APIRouter(prefix="/notifications", tags=["Notifications"])


class VapidKeyOut(BaseModel):
    enabled: bool
    public_key: str | None = None


class PushKeysInput(BaseModel):
    p256dh: str = Field(min_length=1, max_length=255)
    auth: str = Field(min_length=1, max_length=255)


class PushSubscribeInput(BaseModel):
    endpoint: str = Field(min_length=1, max_length=2000)
    keys: PushKeysInput


class PushUnsubscribeInput(BaseModel):
    endpoint: str = Field(min_length=1, max_length=2000)


class PushStatusOut(BaseModel):
    ok: bool


@router.get("/vapid-public-key", response_model=VapidKeyOut)
async def get_vapid_public_key(user: CurrentUser):
    if not is_push_configured():
        return VapidKeyOut(enabled=False, public_key=None)
    return VapidKeyOut(
        enabled=True,
        public_key=settings.VAPID_PUBLIC_KEY.strip(),
    )


@router.post("/push-subscribe", response_model=PushStatusOut)
async def subscribe_push(
    body: PushSubscribeInput,
    db: DB,
    user: CurrentUser,
):
    endpoint = body.endpoint.strip()
    existing = await db.scalar(
        select(PushSubscription).where(PushSubscription.endpoint == endpoint)
    )
    if existing:
        existing.user_id = user.id
        existing.p256dh = body.keys.p256dh.strip()
        existing.auth = body.keys.auth.strip()
    else:
        db.add(
            PushSubscription(
                user_id=user.id,
                endpoint=endpoint,
                p256dh=body.keys.p256dh.strip(),
                auth=body.keys.auth.strip(),
            )
        )
    await db.commit()
    return PushStatusOut(ok=True)


@router.delete("/push-subscribe", response_model=PushStatusOut)
async def unsubscribe_push(
    body: PushUnsubscribeInput,
    db: DB,
    user: CurrentUser,
):
    await db.execute(
        delete(PushSubscription).where(
            PushSubscription.user_id == user.id,
            PushSubscription.endpoint == body.endpoint.strip(),
        )
    )
    await db.commit()
    return PushStatusOut(ok=True)
