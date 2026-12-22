import asyncio
import logging
from contextlib import asynccontextmanager, suppress
from pathlib import Path

from alembic.config import Config
from alembic.script import ScriptDirectory
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from redis.exceptions import RedisError
from sqlalchemy import text
from sqlalchemy.exc import IntegrityError

from app.api import (
    account_requests,
    assets,
    auth,
    calendar,
    categories,
    checklists,
    directory,
    locations,
    notifications,
    photos,
    repair_notes,
    reports,
    tickets,
)
from app.core.cache import cache
from app.core.config import settings
from app.db.session import engine

logger = logging.getLogger(__name__)


async def auto_close_worker():
    from app.db.session import AsyncSessionLocal
    from app.services.tickets import (
        close_expired_resolved_tickets,
        send_due_pause_reminders,
    )

    while True:
        try:
            # Leader lock prevents duplicate sweeps/reminders across multiple uvicorn workers.
            acquired = await cache.set("lock:auto_close_worker", "1", nx=True, ex=55)
            if acquired:
                async with AsyncSessionLocal() as db:
                    await close_expired_resolved_tickets(db)
                    await send_due_pause_reminders(db)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.exception("Background sweep failed")
        await asyncio.sleep(60)


@asynccontextmanager
async def lifespan(app: FastAPI):
    task = None
    if settings.ENVIRONMENT != "test":
        task = asyncio.create_task(auto_close_worker())
    try:
        yield
    finally:
        if task:
            task.cancel()
            with suppress(asyncio.CancelledError):
                await task
        await cache.aclose()
        await engine.dispose()


app = FastAPI(title=settings.PROJECT_NAME, version=settings.VERSION, lifespan=lifespan)
schema_head = ScriptDirectory.from_config(
    Config(str(Path(__file__).resolve().parents[1] / "alembic.ini"))
).get_current_head()
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_origin_regex=(
        r"^https?://(localhost|127\.0\.0\.1|0\.0\.0\.0|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.\d+\.\d+\.\d+)(:\d+)?$"
        if settings.ENVIRONMENT == "development"
        else None
    ),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
for router in (
    account_requests.router,
    auth.router,
    calendar.router,
    categories.router,
    checklists.router,
    directory.router,
    locations.router,
    assets.router,
    repair_notes.router,
    tickets.router,
    reports.router,
    photos.router,
    notifications.router,
):
    app.include_router(router, prefix=settings.API_V1_STR)


@app.exception_handler(IntegrityError)
async def integrity_error(request: Request, exc: IntegrityError):
    return JSONResponse(
        status_code=409,
        content={"detail": "Duplicate record or invalid relationship"},
    )


@app.exception_handler(RedisError)
async def redis_error(request: Request, exc: RedisError):
    return JSONResponse(
        status_code=503, content={"detail": "Session service unavailable"}
    )


@app.get("/health", tags=["Health"])
async def health_check():
    return {
        "status": "healthy",
        "system": settings.PROJECT_NAME,
        "version": settings.VERSION,
    }


@app.get("/health/ready", tags=["Health"])
async def ready():
    try:
        async with engine.connect() as connection:
            revision = await connection.scalar(
                text("SELECT version_num FROM alembic_version")
            )
            if revision != schema_head:
                return JSONResponse(
                    status_code=503, content={"status": "migration required"}
                )
        await cache.ping()
    except Exception:
        return JSONResponse(status_code=503, content={"status": "unavailable"})
    return {"status": "ready"}


@app.get(f"{settings.API_V1_STR}/ping", tags=["Diagnostics"])
async def ping():
    return {"ping": "pong"}
