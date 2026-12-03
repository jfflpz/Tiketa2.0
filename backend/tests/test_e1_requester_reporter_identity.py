import pytest
from sqlalchemy import select

from app.core.security import issue_match_token
from app.db.session import AsyncSessionLocal
from app.models import Employee, Ticket
from app.services.tickets import now


@pytest.mark.asyncio
async def test_e1_same_name_nonemployees_focal_reporting_and_legacy_history(
    client, accounts
):
    async with AsyncSessionLocal() as db:
        emp = await db.scalar(select(Employee).where(Employee.employee_id == "1042"))
        company_id, loc_id, dept_id = (
            str(emp.company_id),
            str(emp.location_id),
            str(emp.department_id),
        )
        # Seed second verified employee with distinct ID
        emp2 = Employee(
            employee_id="2099",
            full_name="Second Employee",
            email="second.2099@example.com",
            company_id=emp.company_id,
            location_id=emp.location_id,
            department_id=emp.department_id,
            is_active=True,
        )
        db.add(emp2)
        await db.commit()

    # 1. Public & intern cannot register nonemployee requesters -> 401 / 403
    payload = {
        "full_name": "Alex Reyes",
        "email": "alex.a@vendor.example.com",
        "external_ref": "VND-01",
        "company_id": company_id,
        "location_id": loc_id,
        "department_id": dept_id,
    }
    assert (
        await client.post("/api/v1/requesters/nonemployees", json=payload)
    ).status_code == 401
    assert (
        await client.post(
            "/api/v1/requesters/nonemployees", json=payload, headers=accounts["intern"]
        )
    ).status_code == 403

    # 2. Same-name nonemployees keep separate stable identities
    r1 = await client.post(
        "/api/v1/requesters/nonemployees", json=payload, headers=accounts["tech"]
    )
    assert r1.status_code == 201, r1.text
    r2 = await client.post(
        "/api/v1/requesters/nonemployees",
        json={
            **payload,
            "email": "alex.b@vendor.example.com",
            "external_ref": "VND-02",
        },
        headers=accounts["tech"],
    )
    assert r2.status_code == 201
    assert r1.json()["id"] != r2.json()["id"]

    # 3. Focal-person public report for another employee credits actual requester, records reporter
    session_id = "e1-kiosk-session"
    match_token = issue_match_token("1042", session_id)
    focal_sub = await client.post(
        "/api/v1/tickets/submit",
        json={
            "match_token": match_token,
            "actual_requester_employee_id": "2099",
            "task_code": "PRN-TS",
            "description": "Focal person reporting printer jam for Second Employee",
        },
        headers={"X-Kiosk-Session-ID": session_id},
    )
    assert focal_sub.status_code == 201, focal_sub.text

    focal_detail = (
        await client.get(
            f"/api/v1/tickets/{focal_sub.json()['id']}", headers=accounts["tech"]
        )
    ).json()
    assert focal_detail["requester_name"] == "Second Employee"
    assert focal_detail["reporter_name"] == emp.full_name
    assert focal_detail["reporter_employee_id"] == str(emp.id)

    # 4. Nonemployee quick-intake credits nonemployee requester_id (and repeats trigger chronic-requestors)
    for idx in range(3):
        res = await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "requester_id": r1.json()["id"],
                "reporter_employee_id": "1042",
                "task_code": "PRN-TS",
                "description": f"Nonemployee ticket #{idx} via focal person",
            },
            headers=accounts["tech"],
        )
        assert res.status_code == 201, res.text
        assert res.json()["requester_id"] == r1.json()["id"]
        assert res.json()["reporter_name"] == emp.full_name

    # Also 1 ticket for second Alex Reyes (same name, different requester_id) must NOT merge
    res_other = await client.post(
        "/api/v1/tickets/quick-intake",
        json={
            "requester_id": r2.json()["id"],
            "task_code": "PRN-TS",
            "description": "Second Alex Reyes separate ticket",
        },
        headers=accounts["tech"],
    )
    assert res_other.status_code == 201

    # Historical name-only ticket (requester_id=None, employee_id=None) stays unmerged
    async with AsyncSessionLocal() as db:
        db.add(
            Ticket(
                ticket_code="T-2612-9999",
                company_id=emp.company_id,
                location_id=emp.location_id,
                department_id=emp.department_id,
                requester_name="Alex Reyes",
                task_code="PRN-TS",
                description_enc="legacy",
                month="December 2026",
                date_started=now().date(),
                status="OPEN",
            )
        )
        await db.commit()

    chronic = await client.get(
        "/api/v1/reports/chronic-requestors?all_time=true",
        headers=accounts["supervisor"],
    )
    assert chronic.status_code == 200
    alex_rows = [
        row for row in chronic.json()["rows"] if row["requester"] == "Alex Reyes"
    ]
    assert len(alex_rows) == 1
    assert alex_rows[0]["total_tickets"] == 3
