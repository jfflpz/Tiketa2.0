import pytest
from sqlalchemy import select

from app.db.session import AsyncSessionLocal
from app.models import User


@pytest.mark.asyncio
async def test_d2_manual_availability_permissions_reload_and_conflicts(
    client, accounts
):
    async with AsyncSessionLocal() as db:
        tech = await db.scalar(select(User).where(User.username == "tech"))
        tech2 = await db.scalar(select(User).where(User.username == "tech2"))
        intern = await db.scalar(select(User).where(User.username == "intern"))
        tech_id, tech2_id, intern_id = str(tech.id), str(tech2.id), str(intern.id)

    # 1. Tech cannot change tech2's availability -> 403
    assert (
        await client.patch(
            f"/api/v1/users/{tech2_id}/availability",
            json={"availability_status": "on_leave"},
            headers=accounts["tech"],
        )
    ).status_code == 403

    # 2. Tech can update own availability (and session stays valid)
    self_upd = await client.patch(
        f"/api/v1/users/{tech_id}/availability",
        json={
            "availability_status": "busy",
            "availability_note": "On terminal dispatch",
        },
        headers=accounts["tech"],
    )
    assert self_upd.status_code == 200, self_upd.text
    assert self_upd.json()["availability_status"] == "busy"
    assert self_upd.json()["availability_updated_by_name"] == "Tech"
    first_ts = self_upd.json()["availability_updated_at"]

    # Session still valid after availability edit (token_version unchanged)
    me_res = await client.get("/api/v1/auth/me", headers=accounts["tech"])
    assert me_res.status_code == 200
    assert me_res.json()["availability_status"] == "busy"

    # 3. Stale expected_updated_at conflicts -> 409
    assert (
        await client.patch(
            f"/api/v1/users/{tech_id}/availability",
            json={
                "availability_status": "available",
                "expected_updated_at": "2020-01-01T00:00:00Z",
            },
            headers=accounts["supervisor"],
        )
    ).status_code == 409

    # 4. Supervisor (team:manage) can mark intern on_leave with matching expected_updated_at=None
    sup_upd = await client.patch(
        f"/api/v1/users/{intern_id}/availability",
        json={"availability_status": "on_leave", "availability_note": "Annual leave"},
        headers=accounts["supervisor"],
    )
    assert sup_upd.status_code == 200
    assert sup_upd.json()["availability_status"] == "on_leave"
    assert sup_upd.json()["availability_updated_by_name"] == "Supervisor"

    # 5. Roster & admin/users reload persist updated availability & attribution
    roster = await client.get("/api/v1/users/availability", headers=accounts["intern"])
    assert roster.status_code == 200
    by_id = {r["id"]: r for r in roster.json()}
    assert by_id[tech_id]["availability_status"] == "busy"
    assert by_id[intern_id]["availability_status"] == "on_leave"
    assert by_id[intern_id]["availability_updated_by_name"] == "Supervisor"

    # Matching expected_updated_at succeeds
    ok_ts = await client.patch(
        f"/api/v1/users/{tech_id}/availability",
        json={"availability_status": "available", "expected_updated_at": first_ts},
        headers=accounts["supervisor"],
    )
    assert ok_ts.status_code == 200
