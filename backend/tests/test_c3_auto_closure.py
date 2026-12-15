from datetime import timedelta

import pytest

from app.db.session import AsyncSessionLocal
from app.models import Ticket
from app.services.tickets import close_expired_resolved_tickets, now


@pytest.mark.asyncio
async def test_c3_auto_closure_1h_cohort_legacy_and_reopen(client, accounts):
    # 1. Create, claim, and resolve two tickets
    t1 = (
        await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "employee_id": "1042",
                "task_code": "PRN-TS",
                "description": "Auto-close cohort ticket",
            },
            headers=accounts["tech"],
        )
    ).json()["id"]
    await client.patch(f"/api/v1/tickets/{t1}/claim", headers=accounts["tech"])
    resl1 = await client.patch(
        f"/api/v1/tickets/{t1}/status",
        json={"status": "RESL", "mode": "SITE"},
        headers=accounts["tech"],
    )
    assert resl1.status_code == 200
    assert resl1.json()["auto_close_at"] is not None

    t_legacy = (
        await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "employee_id": "1042",
                "task_code": "PRN-TS",
                "description": "Legacy RESL ticket without auto_close_at",
            },
            headers=accounts["tech"],
        )
    ).json()["id"]
    await client.patch(f"/api/v1/tickets/{t_legacy}/claim", headers=accounts["tech"])
    await client.patch(
        f"/api/v1/tickets/{t_legacy}/status",
        json={"status": "RESL", "mode": "REM"},
        headers=accounts["tech"],
    )

    # Simulate legacy ticket (auto_close_at=None) resolved 2 hours ago
    async with AsyncSessionLocal() as db:
        leg = await db.get(Ticket, t_legacy)
        leg.auto_close_at = None
        leg.started_at = now() - timedelta(hours=3)
        leg.resolved_at = now() - timedelta(hours=2)
        await db.commit()

    # 2. Sweep BEFORE 1h deadline -> closes neither
    async with AsyncSessionLocal() as db:
        assert (
            await close_expired_resolved_tickets(db, now() + timedelta(minutes=59)) == 0
        )

    # 3. Sweep AT/AFTER 1h deadline -> closes t1 only, leaves legacy RESL, no user_confirmed_at
    cutoff = now() + timedelta(hours=1, seconds=1)
    async with AsyncSessionLocal() as db:
        assert await close_expired_resolved_tickets(db, cutoff) == 1
        # Retrying same sweep is idempotent
        assert await close_expired_resolved_tickets(db, cutoff) == 0

    detail1 = (
        await client.get(f"/api/v1/tickets/{t1}", headers=accounts["tech"])
    ).json()
    assert detail1["status"] == "CLSD"
    assert detail1["closure_reason"] == "auto_closed_1h"
    assert detail1["user_confirmed_at"] is None
    assert detail1["auto_close_at"] is None

    leg_detail = (
        await client.get(f"/api/v1/tickets/{t_legacy}", headers=accounts["tech"])
    ).json()
    assert leg_detail["status"] == "RESL"

    # Activity history records system auto_closed
    act = (
        await client.get(
            f"/api/v1/tickets/{t1}/activity", headers=accounts["supervisor"]
        )
    ).json()
    assert act["items"][0]["event_type"] == "auto_closed"

    # 4. Reopen clears auto_close_at & closure_reason; re-resolve sets a fresh 1h deadline
    reopened = await client.post(
        f"/api/v1/tickets/{t1}/reopen",
        json={"reason": "Issue returned"},
        headers=accounts["tech"],
    )
    assert reopened.status_code == 200
    assert reopened.json()["auto_close_at"] is None
    assert reopened.json()["closure_reason"] is None

    re_resl = await client.patch(
        f"/api/v1/tickets/{t1}/status",
        json={"status": "RESL", "mode": "SITE"},
        headers=accounts["tech"],
    )
    assert re_resl.status_code == 200
    assert re_resl.json()["auto_close_at"] is not None
