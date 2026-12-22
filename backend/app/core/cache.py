import logging

from fastapi import HTTPException
from redis.asyncio import Redis
from redis.exceptions import RedisError

from app.core.config import settings

logger = logging.getLogger(__name__)

cache = Redis.from_url(
    settings.REDIS_URL,
    decode_responses=True,
    socket_connect_timeout=3,
    socket_timeout=3,
)

# Increment and expiry must be atomic, including under worker concurrency.
INCREMENT = """
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return n
"""

SESSION_MATCHING_STATE = """
local bucket_id = KEYS[1]
local is_mismatch = tonumber(ARGV[1])
local threshold = tonumber(ARGV[2]) or 3

local time = redis.call('TIME')
local now = tonumber(time[1])

local cooldown_key = 'kiosk:session:' .. bucket_id .. ':cooldown_until'
local mismatch_key = 'kiosk:session:' .. bucket_id .. ':mismatches'

local cooldown_until = tonumber(redis.call('GET', cooldown_key) or 0)
if now < cooldown_until then
    return {1, cooldown_until - now}
end

if is_mismatch == -1 then
    return {0, 0}
end

if is_mismatch == 0 then
    redis.call('DEL', mismatch_key)
    return {0, 0}
end

local count = redis.call('INCR', mismatch_key)
if count == 1 then
    redis.call('EXPIRE', mismatch_key, 900)
end

if count >= threshold then
    local duration = 900
    redis.call('SETEX', cooldown_key, duration, now + duration)
    redis.call('DEL', mismatch_key)
    return {1, duration}
end

return {0, 0}
"""


async def rate_limit(key: str, limit: int, seconds: int):
    try:
        count = await cache.eval(INCREMENT, 1, "rate:" + key, seconds)
        if count > limit:
            raise HTTPException(
                429, "Rate limit exceeded", headers={"Retry-After": str(seconds)}
            )
    except RedisError as e:
        logger.critical(f"Redis rate_limit error: {e}")
        raise HTTPException(503, "Session service unavailable") from e


def _raise_cooldown(retry_after: int) -> None:
    mins = retry_after // 60
    secs = retry_after % 60
    detail = f"Too many failed matching attempts. Please try again in {mins}:{secs:02d}"
    raise HTTPException(429, detail=detail, headers={"Retry-After": str(retry_after)})


async def check_session_cooldown(
    session_id: str, extra_buckets: tuple[tuple[str, int], ...] = ()
):
    """Checks if session or scoped IP+target buckets are under matching cooldown."""
    try:
        for bucket, threshold in ((session_id, 3), *extra_buckets):
            result = await cache.eval(SESSION_MATCHING_STATE, 1, bucket, -1, threshold)
            if result and result[0] == 1:
                _raise_cooldown(int(result[1]))
    except RedisError as e:
        logger.critical(f"Redis session cooldown check error: {e}")
        raise HTTPException(503, "Session service unavailable") from e


async def record_matching_attempt(
    session_id: str,
    is_mismatch: bool,
    extra_buckets: tuple[tuple[str, int], ...] = (),
):
    """
    Records matching result across session and scoped anti-bypass buckets:
    is_mismatch=True increments mismatch counts and enforces 900s cooldown at threshold.
    is_mismatch=False clears mismatch counts.
    """
    try:
        arg = 1 if is_mismatch else 0
        locked_retry: int | None = None
        for bucket, threshold in ((session_id, 3), *extra_buckets):
            result = await cache.eval(SESSION_MATCHING_STATE, 1, bucket, arg, threshold)
            if result and result[0] == 1:
                retry = int(result[1])
                locked_retry = max(locked_retry or 0, retry)
        if locked_retry is not None:
            _raise_cooldown(locked_retry)
    except RedisError as e:
        logger.critical(f"Redis session matching attempt error: {e}")
        raise HTTPException(503, "Session service unavailable") from e


async def invalidate_queue_version():
    """
    Best-effort increment of queue:version after a successful database commit.
    Logged if Redis is unavailable so committed mutations return their saved results.
    """
    try:
        await cache.incr("queue:version")
    except Exception as e:
        logger.warning("Failed to increment queue:version cache after commit: %s", e)


async def invalidate_dictionaries_version():
    """Best-effort increment of dict:version after a successful dictionary mutation."""
    try:
        await cache.incr("dict:version")
    except Exception as e:
        logger.warning("Failed to increment dict:version cache after commit: %s", e)


async def invalidate_duplicates_version():
    """Best-effort increment of dup:version after a successful directory mutation."""
    try:
        await cache.incr("dup:version")
    except Exception as e:
        logger.warning("Failed to increment dup:version cache after commit: %s", e)
