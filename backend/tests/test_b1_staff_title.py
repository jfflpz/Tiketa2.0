import pytest
from sqlalchemy import select

from app.db.session import AsyncSessionLocal
from app.models import User


@pytest.mark.asyncio
async def test_b1_staff_title_decoupled_from_role_and_permissions(client, accounts):
    # 1. Existing accounts fall back to default role title
    me_tech = await client.get("/api/v1/auth/me", headers=accounts["tech"])
    assert me_tech.status_code == 200
    assert me_tech.json()["staff_title"] == "Junior IT Analyst"

    async with AsyncSessionLocal() as db:
        tech = await db.scalar(select(User).where(User.username == "tech"))
        tech_id = str(tech.id)

    # 2. Admin sets decoupled staff_title without altering role or effective_permissions
    before_perms = me_tech.json()["effective_permissions"]
    upd = await client.patch(
        f"/api/v1/admin/users/{tech_id}",
        json={"staff_title": "Senior IT Analyst"},
        headers=accounts["admin"],
    )
    assert upd.status_code == 200, upd.text
    assert upd.json()["staff_title"] == "Senior IT Analyst"
    assert upd.json()["role"] == "it"
    assert upd.json()["effective_permissions"] == before_perms

    # 3. Account request carries optional staff_title through approval
    req = await client.post(
        "/api/v1/account-requests",
        json={
            "request_type": "create",
            "username": "parttimer.it",
            "email": "parttimer@example.com",
            "full_name": "Part Timer",
            "role": "it",
            "staff_title": "IT Part-Timer",
        },
        headers=accounts["admin"],
    )
    assert req.status_code == 201, req.text
    assert req.json()["staff_title"] == "IT Part-Timer"

    app = await client.post(
        f"/api/v1/account-requests/{req.json()['id']}/approve",
        headers=accounts["supervisor"],
    )
    assert app.status_code == 200, app.text
    assert app.json()["user"]["staff_title"] == "IT Part-Timer"
    assert app.json()["user"]["role"] == "it"
