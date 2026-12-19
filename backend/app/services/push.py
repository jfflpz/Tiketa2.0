import json
import logging
from uuid import UUID

from fastapi.concurrency import run_in_threadpool
from sqlalchemy import delete, select

from app.core.config import settings
from app.models import PushSubscription

logger = logging.getLogger(__name__)


def is_push_configured() -> bool:
    return bool(
        settings.VAPID_PUBLIC_KEY.strip() and settings.VAPID_PRIVATE_KEY.strip()
    )


def _deliver_webpush(subscription_info: dict, payload_json: str) -> int | None:
    from pywebpush import WebPushException, webpush

    try:
        webpush(
            subscription_info=subscription_info,
            data=payload_json,
            vapid_private_key=settings.VAPID_PRIVATE_KEY.strip(),
            vapid_claims={
                "sub": settings.VAPID_SUBJECT.strip() or "mailto:tiketa@localhost"
            },
        )
        return 201
    except WebPushException as exc:
        status = getattr(getattr(exc, "response", None), "status_code", None)
        if status in (404, 410):
            return status
        logger.warning("Web Push delivery failed (status=%s): %s", status, exc)
        return None
    except Exception:
        logger.exception("Unexpected Web Push error")
        return None


async def send_push_to_user(db, user_id: UUID, payload: dict) -> int:
    if not is_push_configured():
        return 0
    try:
        import pywebpush  # noqa: F401
    except ImportError:
        logger.warning("pywebpush is not installed; skipping Web Push delivery")
        return 0

    subs = (
        await db.scalars(
            select(PushSubscription).where(PushSubscription.user_id == user_id)
        )
    ).all()
    if not subs:
        return 0

    payload_json = json.dumps(payload)
    sent = 0
    stale_ids: list[UUID] = []
    for sub in subs:
        info = {
            "endpoint": sub.endpoint,
            "keys": {"p256dh": sub.p256dh, "auth": sub.auth},
        }
        status = await run_in_threadpool(_deliver_webpush, info, payload_json)
        if status == 201:
            sent += 1
        elif status in (404, 410):
            stale_ids.append(sub.id)

    if stale_ids:
        await db.execute(
            delete(PushSubscription).where(PushSubscription.id.in_(stale_ids))
        )
    return sent
