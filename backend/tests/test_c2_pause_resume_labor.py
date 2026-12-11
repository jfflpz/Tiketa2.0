from datetime import timedelta

import pytest
from sqlalchemy import select

from app.db.session import AsyncSessionLocal
from app.models import Ticket, TicketWorkInterval


@pytest.mark.asyncio
async def test_c2_pause_resume_30_10_example_and_idempotency(client, accounts):
    # 1. Create and claim ticket
    created = await client.post(
        "/api/v1/tickets/quick-intake",
        json={
            "employee_id": "1042",
            "task_code": "PRN-TS",
            "description": "Pause/resume labor timing test",
        },
        headers=accounts["tech"],
    )
    assert created.status_code == 201
    ticket_id = created.json()["id"]

    claimed = await client.patch(
        f"/api/v1/tickets/{ticket_id}/claim", headers=accounts["tech"]
    )
    assert claimed.status_code == 200
    assert claimed.json()["is_paused"] is False

    # 2. Pause + duplicate pause retry -> idempotent, single closed interval
    p1 = await client.post(
        f"/api/v1/tickets/{ticket_id}/pause",
        json={"reason": "Waiting on spare part"},
        headers=accounts["tech"],
    )
    assert p1.status_code == 200
    assert p1.json()["status"] == "PROG"
    assert p1.json()["is_paused"] is True

    p2 = await client.post(
        f"/api/v1/tickets/{ticket_id}/pause",
        json={"reason": "Retry"},
        headers=accounts["tech"],
    )
    assert p2.status_code == 200
    assert p2.json()["is_paused"] is True

    # 3. Resume + duplicate resume retry -> idempotent, only one open interval
    r1 = await client.post(
        f"/api/v1/tickets/{ticket_id}/resume", headers=accounts["tech"]
    )
    assert r1.status_code == 200
    assert r1.json()["is_paused"] is False

    r2 = await client.post(
        f"/api/v1/tickets/{ticket_id}/resume", headers=accounts["tech"]
    )
    assert r2.status_code == 200

    async with AsyncSessionLocal() as db:
        intervals = (
            await db.scalars(
                select(TicketWorkInterval)
                .where(TicketWorkInterval.ticket_id == ticket_id)
                .order_by(TicketWorkInterval.started_at.asc())
            )
        ).all()
        assert len(intervals) == 2

        # Simulate master plan 30-min elapsed with 10-min pause (10m active + 10m pause + 10m active)
        t = await db.get(Ticket, ticket_id)
        base = t.started_at - timedelta(minutes=30)
        t.started_at = base
        intervals[0].started_at = base
        intervals[0].ended_at = base + timedelta(minutes=10)
        intervals[1].started_at = base + timedelta(minutes=20)
        await db.commit()

    # 4. Resolve -> 20 active min, 30 elapsed min
    resl = await client.patch(
        f"/api/v1/tickets/{ticket_id}/status",
        json={"status": "RESL", "mode": "SITE"},
        headers=accounts["tech"],
    )
    assert resl.status_code == 200, resl.text
    body = resl.json()
    assert 19.9 <= body["active_labor_minutes"] <= 20.2
    assert 29.9 <= body["elapsed_minutes"] <= 30.2


@pytest.mark.asyncio
async def test_c2_resolve_while_paused_preserves_active_labor(client, accounts):
    created = await client.post(
        "/api/v1/tickets/quick-intake",
        json={
            "employee_id": "1042",
            "task_code": "PRN-TS",
            "description": "Resolve while paused test",
        },
        headers=accounts["tech"],
    )
    ticket_id = created.json()["id"]
    await client.patch(f"/api/v1/tickets/{ticket_id}/claim", headers=accounts["tech"])
    await client.post(f"/api/v1/tickets/{ticket_id}/pause", headers=accounts["tech"])

    async with AsyncSessionLocal() as db:
        t = await db.get(Ticket, ticket_id)
        iv = await db.scalar(
            select(TicketWorkInterval).where(TicketWorkInterval.ticket_id == ticket_id)
        )
        base = t.started_at - timedelta(minutes=30)
        t.started_at = base
        iv.started_at = base
        iv.ended_at = base + timedelta(minutes=15)
        await db.commit()

    resl = await client.patch(
        f"/api/v1/tickets/{ticket_id}/status",
        json={"status": "RESL", "mode": "REM"},
        headers=accounts["tech"],
    )
    assert resl.status_code == 200
    body = resl.json()
    assert body["is_paused"] is False
    assert body["active_labor_minutes"] == 15.0
    assert body["elapsed_minutes"] >= 29.9


@pytest.mark.asyncio
async def test_c2_start_repair_endpoint_and_non_owner_guard(client, accounts):
    created = await client.post(
        "/api/v1/tickets/quick-intake",
        json={
            "employee_id": "1042",
            "task_code": "PRN-TS",
            "description": "Start repair trigger test",
        },
        headers=accounts["tech"],
    )
    assert created.status_code == 201
    ticket_id = created.json()["id"]

    claimed = await client.patch(
        f"/api/v1/tickets/{ticket_id}/claim", headers=accounts["tech"]
    )
    assert claimed.status_code == 200
    assert claimed.json()["claimed_at"] is not None
    assert claimed.json()["repair_started_at"] is None
    original_claimed_at = claimed.json()["claimed_at"]

    # Non-owner tech2 cannot start repair -> 403
    forbidden = await client.post(
        f"/api/v1/tickets/{ticket_id}/start-repair", headers=accounts["tech2"]
    )
    assert forbidden.status_code == 403

    # Owner starts repair -> sets repair_started_at + active_labor_seconds=0 while preserving claimed_at
    started = await client.post(
        f"/api/v1/tickets/{ticket_id}/start-repair", headers=accounts["tech"]
    )
    assert started.status_code == 200, started.text
    s_data = started.json()
    assert s_data["claimed_at"] == original_claimed_at
    assert s_data["repair_started_at"] is not None
    assert s_data["current_interval_started_at"] is not None
    assert s_data["active_labor_seconds"] == 0
    assert s_data["is_paused"] is False

    # Idempotent repeat call preserves repair_started_at
    again = await client.post(
        f"/api/v1/tickets/{ticket_id}/start-repair", headers=accounts["tech"]
    )
    assert again.status_code == 200
    assert again.json()["repair_started_at"] == s_data["repair_started_at"]
