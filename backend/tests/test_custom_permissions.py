import pytest
from sqlalchemy import select

from app.db.session import AsyncSessionLocal
from app.models import User


@pytest.mark.asyncio
async def test_custom_permissions_grant_and_enforcement(client, accounts):
    async with AsyncSessionLocal() as db:
        intern = await db.scalar(select(User).where(User.username == "intern"))
        intern_id = str(intern.id)

    # Plain intern cannot create repair notes or view hourly demand
    assert (
        await client.post(
            "/api/v1/repair-notes",
            json={
                "title": "Intern Guide",
                "task_code": "PRN-TS",
                "symptom_and_fix": "Check paper jam",
                "steps": ["Open tray"],
            },
            headers=accounts["intern"],
        )
    ).status_code == 403
    assert (
        await client.get("/api/v1/reports/hourly-demand", headers=accounts["intern"])
    ).status_code == 403

    # Invalid permission key is rejected
    bad = await client.patch(
        f"/api/v1/admin/users/{intern_id}",
        json={"custom_permissions": ["not:a:perm"]},
        headers=accounts["admin"],
    )
    assert bad.status_code == 422

    # Admin grants notes:edit and analytics:view; bumps token_version
    upd = await client.patch(
        f"/api/v1/admin/users/{intern_id}",
        json={"custom_permissions": ["notes:edit", "analytics:view"]},
        headers=accounts["admin"],
    )
    assert upd.status_code == 200, upd.text
    assert sorted(upd.json()["custom_permissions"]) == ["analytics:view", "notes:edit"]
    assert "notes:edit" in upd.json()["effective_permissions"]

    # Old intern token is revoked after permission change
    assert (
        await client.get("/api/v1/auth/me", headers=accounts["intern"])
    ).status_code == 401

    # Fresh login reflects effective_permissions and unlocks gated endpoints
    login = await client.post(
        "/api/v1/auth/login",
        json={"username": "intern", "password": "correct-horse-battery"},
    )
    assert login.status_code == 200
    fresh_headers = {"Authorization": f"Bearer {login.json()['access_token']}"}
    assert "notes:edit" in login.json()["user"]["effective_permissions"]

    created = await client.post(
        "/api/v1/repair-notes",
        json={
            "title": "Intern Guide",
            "task_code": "PRN-TS",
            "symptom_and_fix": "Check paper jam",
            "steps": ["Open tray"],
        },
        headers=fresh_headers,
    )
    assert created.status_code == 201, created.text
    assert (
        await client.get("/api/v1/reports/hourly-demand", headers=fresh_headers)
    ).status_code == 200
