import pytest
from sqlalchemy import select

from app.db.session import AsyncSessionLocal
from app.models import Location, User
from app.services.tickets import local, now


@pytest.mark.asyncio
async def test_schedule_deletion_cascades_untouched_dispatch_ticket_and_blocks_worked(
    client, accounts
):
    async with AsyncSessionLocal() as db:
        tech = await db.scalar(select(User).where(User.username == "tech"))
        loc = await db.scalar(select(Location).where(Location.code == "PSY"))

    created = await client.post(
        "/api/v1/calendar/schedules",
        json={
            "technician_id": str(tech.id),
            "location_id": str(loc.id),
            "scheduled_date": str(local(now()).date()),
            "visit_type": "Branch Visit",
            "create_ticket": True,
            "task_code": "PRN-TS",
            "mode": "SITE",
        },
        headers=accounts["supervisor"],
    )
    assert created.status_code == 201, created.text
    sched_id = created.json()["id"]
    ticket_id = created.json()["ticket_id"]
    assert ticket_id is not None

    # Untouched dispatch ticket is deleted alongside schedule
    deleted = await client.delete(
        f"/api/v1/calendar/schedules/{sched_id}",
        headers=accounts["admin"],
    )
    assert deleted.status_code == 200, deleted.text
    assert deleted.json()["deleted_ticket_id"] == ticket_id
    assert (
        await client.get(f"/api/v1/tickets/{ticket_id}", headers=accounts["admin"])
    ).status_code == 404

    # Once a comment is added to a dispatch ticket, schedule deletion is blocked (409)
    created2 = await client.post(
        "/api/v1/calendar/schedules",
        json={
            "technician_id": str(tech.id),
            "location_id": str(loc.id),
            "scheduled_date": str(local(now()).date()),
            "visit_type": "Branch Visit",
            "create_ticket": True,
            "task_code": "PRN-TS",
            "mode": "SITE",
        },
        headers=accounts["supervisor"],
    )
    assert created2.status_code == 201
    sched2_id = created2.json()["id"]
    ticket2_id = created2.json()["ticket_id"]

    comment = await client.post(
        f"/api/v1/tickets/{ticket2_id}/comments",
        json={"body": "Started diagnostics on site"},
        headers=accounts["tech"],
    )
    assert comment.status_code == 201
    blocked = await client.delete(
        f"/api/v1/calendar/schedules/{sched2_id}",
        headers=accounts["supervisor"],
    )
    assert blocked.status_code == 409


@pytest.mark.asyncio
async def test_admin_and_supervisor_peer_privacy_blocks_cross_edits(client, accounts):
    async with AsyncSessionLocal() as db:
        admin_user = await db.scalar(select(User).where(User.username == "admin"))
        sup_user = await db.scalar(select(User).where(User.username == "supervisor"))

    # Supervisor cannot edit Admin personal info or username
    assert (
        await client.patch(
            f"/api/v1/admin/users/{admin_user.id}",
            json={"full_name": "Changed Name"},
            headers=accounts["supervisor"],
        )
    ).status_code == 403
    assert (
        await client.patch(
            f"/api/v1/admin/users/{admin_user.id}/username",
            json={"username": "admin_renamed"},
            headers=accounts["supervisor"],
        )
    ).status_code == 403

    # Admin cannot edit Supervisor personal info or username
    assert (
        await client.patch(
            f"/api/v1/admin/users/{sup_user.id}",
            json={"staff_title": "Changed Title"},
            headers=accounts["admin"],
        )
    ).status_code == 403
    assert (
        await client.patch(
            f"/api/v1/admin/users/{sup_user.id}/username",
            json={"username": "sup_renamed"},
            headers=accounts["admin"],
        )
    ).status_code == 403

    # Self-edit remains allowed
    self_ok = await client.patch(
        f"/api/v1/admin/users/{admin_user.id}",
        json={"staff_title": "Lead System Admin"},
        headers=accounts["admin"],
    )
    assert self_ok.status_code == 200


@pytest.mark.asyncio
async def test_calendar_excludes_general_it_pool_and_blocks_assignment(
    client, accounts
):
    from app.core.security import hash_password

    today = local(now()).date()
    async with AsyncSessionLocal() as db:
        loc = await db.scalar(select(Location).where(Location.code == "PSY"))
        pool = await db.scalar(select(User).where(User.username == "unassigned_it"))
        if not pool:
            pool = User(
                username="unassigned_it",
                full_name="General IT Pool",
                email="unassigned_it@fivestarbus.com",
                role="it",
                password_hash=hash_password("Tiketa2026!Pass"),
                is_active=True,
            )
            db.add(pool)
            await db.commit()
            await db.refresh(pool)

    cal = await client.get(
        f"/api/v1/calendar?date_from={today}&date_to={today}",
        headers=accounts["supervisor"],
    )
    assert cal.status_code == 200, cal.text
    staff_ids = {s["id"] for s in cal.json()["staff"]}
    staff_names = {s["full_name"].strip().lower() for s in cal.json()["staff"]}
    assert str(pool.id) not in staff_ids
    assert "general it pool" not in staff_names

    blocked = await client.post(
        "/api/v1/calendar/schedules",
        json={
            "technician_id": str(pool.id),
            "location_id": str(loc.id),
            "scheduled_date": str(today),
            "visit_type": "Branch Visit",
            "create_ticket": False,
        },
        headers=accounts["supervisor"],
    )
    assert blocked.status_code == 422, blocked.text
