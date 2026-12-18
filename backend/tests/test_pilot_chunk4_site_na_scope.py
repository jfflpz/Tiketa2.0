import pytest
from sqlalchemy import select

from app.db.session import AsyncSessionLocal
from app.models import Company, Department, Location, LocationDepartment


@pytest.mark.asyncio
async def test_nonemployee_scope_override_na_options_and_site_location(
    client, accounts
):
    async with AsyncSessionLocal() as db:
        comp = await db.scalar(select(Company).where(Company.code == "FS"))
        psy = await db.scalar(select(Location).where(Location.code == "PSY"))
        cal = await db.scalar(select(Location).where(Location.code == "CAL"))
        cash = await db.scalar(select(Department).where(Department.code == "CASH"))
        na_dept = await db.scalar(select(Department).where(Department.code == "N/A"))
        assert na_dept is not None
        assert await db.get(LocationDepartment, (cal.id, na_dept.id)) is not None

    req = await client.post(
        "/api/v1/requesters/nonemployees",
        json={
            "full_name": "Vendor Visitor",
            "email": None,
            "company_id": str(comp.id),
            "location_id": str(psy.id),
            "department_id": str(cash.id),
        },
        headers=accounts["tech"],
    )
    assert req.status_code == 201, req.text
    req_id = req.json()["id"]

    created = await client.post(
        "/api/v1/tickets/quick-intake",
        json={
            "requester_id": req_id,
            "location_id": str(cal.id),
            "department_id": str(na_dept.id),
            "task_code": "NA",
            "mode": "SITE",
            "description": "",
            "site_location": "Booth 3 Gate B",
        },
        headers=accounts["tech"],
    )
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["location_id"] == str(cal.id)
    assert body["department_id"] == str(na_dept.id)
    assert body["task_code"] == "NA"
    assert body["site_location"] == "Booth 3 Gate B"

    patched = await client.patch(
        f"/api/v1/tickets/{body['id']}/service-record",
        json={"site_location": "Ticket Counter 2"},
        headers=accounts["tech"],
    )
    assert patched.status_code == 200
    assert patched.json()["site_location"] == "Ticket Counter 2"
