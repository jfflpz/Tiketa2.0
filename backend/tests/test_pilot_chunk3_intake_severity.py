import pytest


@pytest.mark.asyncio
async def test_quick_intake_allows_blank_description_and_category_rejects_critical(
    client, accounts
):
    blank_res = await client.post(
        "/api/v1/tickets/quick-intake",
        json={
            "employee_id": "1042",
            "task_code": "PRN-TS",
            "mode": "REM",
            "description": "",
        },
        headers=accounts["tech"],
    )
    assert blank_res.status_code == 201, blank_res.text
    assert blank_res.json()["description"] == ""

    assert (
        await client.post(
            "/api/v1/categories",
            json={"code": "CRIT-TEST", "name": "Crit Test", "default_risk": "Critical"},
            headers=accounts["admin"],
        )
    ).status_code == 422
    assert (
        await client.patch(
            "/api/v1/categories/PRN-TS",
            json={"default_risk": "Critical"},
            headers=accounts["admin"],
        )
    ).status_code == 422
