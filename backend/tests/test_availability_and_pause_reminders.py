from datetime import timedelta
from unittest.mock import AsyncMock
from uuid import UUID

import pytest
from sqlalchemy import select

from app.core.config import settings
from app.db.session import AsyncSessionLocal
from app.models import PushSubscription, Ticket, TicketEvent, User
from app.services.tickets import now, send_due_pause_reminders


@pytest.mark.asyncio
async def test_auto_availability_start_pause_resolve_primary_only(client, accounts):
    async with AsyncSessionLocal() as db:
        tech = await db.scalar(select(User).where(User.username == "tech"))
        tech2 = await db.scalar(select(User).where(User.username == "tech2"))
        tech.availability_status = "on_leave"
        tech2.availability_status = "available"
        await db.commit()
        tech_id, tech2_id = tech.id, tech2.id

    t1 = (
        await client.post(
            "/api/v1/tickets/quick-intake",
            json={"employee_id": "1042", "task_code": "PRN-TS", "description": "Job 1"},
            headers=accounts["tech"],
        )
    ).json()["id"]
    await client.patch(f"/api/v1/tickets/{t1}/claim", headers=accounts["tech"])
    await client.post(
        f"/api/v1/tickets/{t1}/collaborators",
        json={"technician_id": str(tech2_id)},
        headers=accounts["tech"],
    )

    # Start repair flips primary tech (even from on_leave) to busy; co-worker stays available
    res = await client.post(
        f"/api/v1/tickets/{t1}/start-repair", headers=accounts["tech"]
    )
    assert res.status_code == 200
    async with AsyncSessionLocal() as db:
        assert (await db.get(User, tech_id)).availability_status == "busy"
        assert (await db.get(User, tech2_id)).availability_status == "available"

    # Pausing keeps primary tech busy
    res = await client.post(f"/api/v1/tickets/{t1}/pause", headers=accounts["tech"])
    assert res.status_code == 200
    async with AsyncSessionLocal() as db:
        assert (await db.get(User, tech_id)).availability_status == "busy"

    # Resolving last started PROG ticket switches primary tech back to available
    res = await client.patch(
        f"/api/v1/tickets/{t1}/status",
        json={"status": "RESL", "mode": "SITE"},
        headers=accounts["tech"],
    )
    assert res.status_code == 200
    async with AsyncSessionLocal() as db:
        assert (await db.get(User, tech_id)).availability_status == "available"


@pytest.mark.asyncio
async def test_pause_reminders_30m_and_60m_no_spam_and_reset_on_resume(
    client, accounts, monkeypatch
):
    mail_mock = AsyncMock()
    push_mock = AsyncMock(return_value=1)
    monkeypatch.setattr("app.services.mail.send_paused_reminder", mail_mock)
    monkeypatch.setattr("app.services.push.send_push_to_user", push_mock)

    tid = (
        await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "employee_id": "1042",
                "task_code": "PRN-TS",
                "description": "Paused reminder check",
            },
            headers=accounts["tech"],
        )
    ).json()["id"]
    await client.patch(f"/api/v1/tickets/{tid}/claim", headers=accounts["tech"])
    await client.post(f"/api/v1/tickets/{tid}/start-repair", headers=accounts["tech"])
    await client.post(f"/api/v1/tickets/{tid}/pause", headers=accounts["tech"])

    base_now = now()
    async with AsyncSessionLocal() as db:
        row = await db.get(Ticket, UUID(tid))
        row.paused_at = base_now - timedelta(minutes=31)
        await db.commit()

    # 30m reminder fires once
    async with AsyncSessionLocal() as db:
        assert await send_due_pause_reminders(db, base_now) == 1
        assert await send_due_pause_reminders(db, base_now + timedelta(minutes=1)) == 0
    assert mail_mock.await_count == 1
    assert mail_mock.await_args.args[2] == 30
    assert push_mock.await_count == 1

    # 60m reminder fires once; no spam afterward
    async with AsyncSessionLocal() as db:
        assert await send_due_pause_reminders(db, base_now + timedelta(minutes=35)) == 1
        assert await send_due_pause_reminders(db, base_now + timedelta(minutes=90)) == 0
    assert mail_mock.await_count == 2
    assert mail_mock.await_args.args[2] == 60
    assert push_mock.await_count == 2

    # Resuming clears markers so a future pause starts fresh
    await client.post(f"/api/v1/tickets/{tid}/resume", headers=accounts["tech"])
    async with AsyncSessionLocal() as db:
        row = await db.get(Ticket, UUID(tid))
        assert row.pause_reminder_30m_sent_at is None
        assert row.pause_reminder_60m_sent_at is None
        events = (
            await db.scalars(
                select(TicketEvent.event_type).where(TicketEvent.ticket_id == row.id)
            )
        ).all()
        assert "pause_reminder_30m" in events
        assert "pause_reminder_60m" in events


@pytest.mark.asyncio
async def test_push_subscription_endpoints(client, accounts, monkeypatch):
    monkeypatch.setattr(settings, "VAPID_PUBLIC_KEY", "test-pub-key")
    monkeypatch.setattr(settings, "VAPID_PRIVATE_KEY", "test-priv-key")

    key_res = await client.get(
        "/api/v1/notifications/vapid-public-key", headers=accounts["tech"]
    )
    assert key_res.status_code == 200
    assert key_res.json() == {"enabled": True, "public_key": "test-pub-key"}

    endpoint = "https://push.example.com/sub/abc123"
    sub_res = await client.post(
        "/api/v1/notifications/push-subscribe",
        json={
            "endpoint": endpoint,
            "keys": {"p256dh": "p256dh-key", "auth": "auth-key"},
        },
        headers=accounts["tech"],
    )
    assert sub_res.status_code == 200 and sub_res.json() == {"ok": True}

    async with AsyncSessionLocal() as db:
        assert (
            await db.scalar(
                select(PushSubscription).where(PushSubscription.endpoint == endpoint)
            )
            is not None
        )

    del_res = await client.request(
        "DELETE",
        "/api/v1/notifications/push-subscribe",
        json={"endpoint": endpoint},
        headers=accounts["tech"],
    )
    assert del_res.status_code == 200 and del_res.json() == {"ok": True}
    async with AsyncSessionLocal() as db:
        assert (
            await db.scalar(
                select(PushSubscription).where(PushSubscription.endpoint == endpoint)
            )
            is None
        )
