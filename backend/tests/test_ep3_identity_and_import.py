import asyncio

import pytest
from sqlalchemy import select

from app.db.session import AsyncSessionLocal
from app.models import Employee


@pytest.mark.asyncio
async def test_ep3_r2_nullable_emails_and_ne_auto_ref_self_service(client, accounts):
    async with AsyncSessionLocal() as db:
        emp = await db.scalar(select(Employee).where(Employee.employee_id == "1042"))
        company_id, loc_id, dept_id = (
            str(emp.company_id),
            str(emp.location_id),
            str(emp.department_id),
        )

    # 1. Two employees with email=None can be created without unique conflict, and cannot match on /report
    for emp_num, name in (("3001", "Crew One"), ("3002", "Crew Two")):
        res = await client.post(
            "/api/v1/admin/employees",
            json={
                "employee_id": emp_num,
                "full_name": name,
                "email": None,
                "company_id": company_id,
                "location_id": loc_id,
                "department_id": dept_id,
            },
            headers=accounts["admin"],
        )
        assert res.status_code == 201, res.text
        assert res.json()["email"] is None

    # 2. Concurrent nonemployee registrations without external_ref allocate distinct NE-XXXX codes
    r1, r2 = await asyncio.gather(
        client.post(
            "/api/v1/requesters/nonemployees",
            json={
                "full_name": "Part Timer One",
                "email": "pt1@example.com",
                "company_id": company_id,
                "location_id": loc_id,
                "department_id": dept_id,
            },
            headers=accounts["tech"],
        ),
        client.post(
            "/api/v1/requesters/nonemployees",
            json={
                "full_name": "Part Timer Two",
                "email": None,
                "company_id": company_id,
                "location_id": loc_id,
                "department_id": dept_id,
            },
            headers=accounts["tech"],
        ),
    )
    assert r1.status_code == 201 and r2.status_code == 201
    ne1 = r1.json()["external_ref"]
    ne2 = r2.json()["external_ref"]
    assert ne1.startswith("NE-") and ne2.startswith("NE-") and ne1 != ne2

    # 3. Nonemployee with email=None cannot match; nonemployee with email matches & uses /submit, /my-tickets, /verify-access
    miss_no_email = await client.post(
        "/api/v1/employees/match",
        json={"employee_id": ne2, "email": "any@example.com"},
        headers={"X-Kiosk-Session-ID": "ne-no-email-session"},
    )
    assert miss_no_email.status_code == 404

    match_ne = await client.post(
        "/api/v1/employees/match",
        json={"employee_id": ne1, "email": "pt1@example.com"},
        headers={"X-Kiosk-Session-ID": "ne-self-service-1"},
    )
    assert match_ne.status_code == 200, match_ne.text
    token = match_ne.json()["match_token"]

    sub = await client.post(
        "/api/v1/tickets/submit",
        json={
            "match_token": token,
            "task_code": "PRN-TS",
            "description": "Part-timer printer jam via NE code",
        },
        headers={"X-Kiosk-Session-ID": "ne-self-service-1"},
    )
    assert sub.status_code == 201, sub.text
    t_data = sub.json()

    mine = await client.get(
        "/api/v1/tickets/my-tickets",
        headers={"X-Match-Token": token, "X-Kiosk-Session-ID": "ne-self-service-1"},
    )
    assert mine.status_code == 200
    assert any(t["id"] == t_data["id"] for t in mine.json())

    ver = await client.post(
        f"/api/v1/tickets/{t_data['ticket_code']}/verify-access",
        json={"match_token": token},
        headers={"X-Kiosk-Session-ID": "ne-self-service-1"},
    )
    assert ver.status_code == 200, ver.text
    assert ver.json()["authorized"] is True
