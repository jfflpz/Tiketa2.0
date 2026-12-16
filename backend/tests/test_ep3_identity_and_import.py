import asyncio

import pandas as pd
import pytest
from sqlalchemy import select

from app.db.session import AsyncSessionLocal
from app.models import Employee, Requester, Ticket, User
from scripts.seed_directory import import_directory
from scripts.seed_historical_logs import import_file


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


@pytest.mark.asyncio
async def test_ep3_r3_promote_nonemployee_preserves_history_and_switches_id(
    client, accounts
):
    async with AsyncSessionLocal() as db:
        emp = await db.scalar(select(Employee).where(Employee.employee_id == "1042"))
        company_id, loc_id, dept_id = (
            str(emp.company_id),
            str(emp.location_id),
            str(emp.department_id),
        )

    # 1. Create nonemployee with NE-XXXX and submit a ticket
    req = (
        await client.post(
            "/api/v1/requesters/nonemployees",
            json={
                "full_name": "Regularizing Staff",
                "email": "reg.staff@example.com",
                "company_id": company_id,
                "location_id": loc_id,
                "department_id": dept_id,
            },
            headers=accounts["tech"],
        )
    ).json()
    ne_code = req["external_ref"]

    t_res = await client.post(
        "/api/v1/tickets/quick-intake",
        json={
            "requester_id": req["id"],
            "task_code": "PRN-TS",
            "description": "Pre-regularization ticket under NE ref",
        },
        headers=accounts["tech"],
    )
    assert t_res.status_code == 201
    tid = t_res.json()["id"]

    # 2. Non-admin cannot promote -> 403; Admin promotes to HR ID 4042 -> 200
    assert (
        await client.post(
            f"/api/v1/admin/requesters/{req['id']}/promote",
            json={"employee_id": "4042"},
            headers=accounts["tech"],
        )
    ).status_code == 403

    promo = await client.post(
        f"/api/v1/admin/requesters/{req['id']}/promote",
        json={"employee_id": "4042"},
        headers=accounts["admin"],
    )
    assert promo.status_code == 200, promo.text
    p_data = promo.json()
    assert p_data["employee_id_number"] == "4042"
    assert p_data["backfilled_tickets"] == 1
    assert p_data["requester"]["requester_type"] == "employee"
    assert p_data["requester"]["external_ref"] == ne_code

    # 3. Old NE-XXXX stops matching; official HR ID 4042 matches and sees pre-regularization ticket
    old_match = await client.post(
        "/api/v1/employees/match",
        json={"employee_id": ne_code, "email": "reg.staff@example.com"},
        headers={"X-Kiosk-Session-ID": "promo-old-ne"},
    )
    assert old_match.status_code == 404

    new_match = await client.post(
        "/api/v1/employees/match",
        json={"employee_id": "4042", "email": "reg.staff@example.com"},
        headers={"X-Kiosk-Session-ID": "promo-new-hr"},
    )
    assert new_match.status_code == 200, new_match.text
    hr_token = new_match.json()["match_token"]

    mine = await client.get(
        "/api/v1/tickets/my-tickets",
        headers={"X-Match-Token": hr_token, "X-Kiosk-Session-ID": "promo-new-hr"},
    )
    assert mine.status_code == 200
    assert any(
        t["id"] == tid and t["employee_id_number"] == "4042" for t in mine.json()
    )


@pytest.mark.asyncio
async def test_ep3_r4_directory_import_and_conservative_historical_linking(
    tmp_path, accounts
):
    dir_path = tmp_path / "directory.xlsx"
    report_path = tmp_path / "dir_report.csv"
    pd.DataFrame(
        [
            {
                "Employee ID": "0071",
                "Full Name": "Unique Driver",
                "Email": "unique.driver@example.com",
                "Company": "FS",
                "Location": "PSY",
                "Department": "CASH",
            },
            {
                "Employee ID": "0074",
                "Full Name": "Blank Scope Driver",
                "Email": None,
                "Company": None,
                "Location": float("nan"),
                "Department": "",
            },
            {
                "Employee ID": "0072",
                "Full Name": "Alex Duplicate",
                "Email": "",
                "Company": "FS",
                "Location": "PSY",
                "Department": "CASH",
            },
            {
                "Employee ID": "0073",
                "Full Name": "Alex Duplicate",
                "Email": None,
                "Company": "FS",
                "Location": "PSY",
                "Department": "CASH",
            },
        ]
    ).to_excel(dir_path, index=False)

    dry = await import_directory(dir_path, dry_run=True, report_out=report_path)
    assert dry["would_insert"] == 4 and dry["missing_email"] == 3
    assert report_path.exists()

    live = await import_directory(dir_path, dry_run=False, report_out=report_path)
    assert live["inserted"] == 4 and live["missing_email"] == 3

    async with AsyncSessionLocal() as db:
        emp_unique = await db.scalar(
            select(Employee).where(Employee.employee_id == "0071")
        )
        assert (
            emp_unique is not None and emp_unique.email == "unique.driver@example.com"
        )
        req_unique = await db.scalar(
            select(Requester).where(Requester.employee_record_id == emp_unique.id)
        )
        assert req_unique is not None

    # Historical job logs: unambiguous name links requester_id; ambiguous duplicate stays unlinked
    logs_path = tmp_path / "logs.xlsx"
    pd.DataFrame(
        [
            {
                "Company": "FS",
                "Mode": "REM",
                "Dept": "CASH",
                "Requestor": "Unique Driver",
                "Task": "PRN-TS",
                "Description": "Unambiguous historical ticket",
                "Month": "Nov",
                "Date started": "2026-11-01",
                "Time Started": "09:00:00",
                "Time Finished": "10:00:00",
                "Duration": 1,
                "Date finished": "2026-11-01",
                "Status": "CLSD",
                "Location": "PSY",
                "Tech": "tech",
            },
            {
                "Company": "FS",
                "Mode": "REM",
                "Dept": "CASH",
                "Requestor": "Alex Duplicate",
                "Task": "PRN-TS",
                "Description": "Ambiguous historical ticket",
                "Month": "Nov",
                "Date started": "2026-11-02",
                "Time Started": "09:00:00",
                "Time Finished": "10:00:00",
                "Duration": 1,
                "Date finished": "2026-11-02",
                "Status": "CLSD",
                "Location": "PSY",
                "Tech": "tech",
            },
        ]
    ).to_excel(logs_path, index=False)

    res = await import_file(logs_path)
    assert res["inserted"] == 2 and res["errors"] == []

    async with AsyncSessionLocal() as db:
        t_unique = await db.scalar(
            select(Ticket).where(Ticket.requester_name == "Driver, Unique")
        )
        t_ambig = await db.scalar(
            select(Ticket).where(Ticket.requester_name == "Duplicate, Alex")
        )
        assert t_unique.requester_id == req_unique.id
        assert t_unique.employee_id == emp_unique.id
        assert t_ambig.requester_id is None
        assert t_ambig.employee_id is None


@pytest.mark.asyncio
async def test_ep3_r5_incomplete_credentials_self_healing_and_batch_ticket_linking(
    client, accounts
):
    async with AsyncSessionLocal() as db:
        emp = await db.scalar(select(Employee).where(Employee.employee_id == "1042"))
        company_id, loc_id, dept_id = emp.company_id, emp.location_id, emp.department_id

    # 1. Seed email-less employee and two unlinked historical tickets with matching scope
    no_email_emp = (
        await client.post(
            "/api/v1/admin/employees",
            json={
                "employee_id": "5501",
                "full_name": "Crew Missing Email",
                "email": None,
                "company_id": str(company_id),
                "location_id": str(loc_id),
                "department_id": str(dept_id),
            },
            headers=accounts["admin"],
        )
    ).json()

    async with AsyncSessionLocal() as db:
        from datetime import UTC, date, datetime
        from uuid import uuid4

        from app.core.security import encrypt

        tech = await db.scalar(select(User).where(User.username == "tech"))
        t1_id, t2_id = uuid4(), uuid4()
        stamp = datetime.now(UTC)
        for idx, tid in enumerate((t1_id, t2_id), 1):
            db.add(
                Ticket(
                    id=tid,
                    ticket_code=f"T-2612-90{idx}",
                    requester_id=None,
                    employee_id=None,
                    assigned_tech_id=tech.id,
                    company_id=company_id,
                    location_id=loc_id,
                    department_id=dept_id,
                    requester_name="Crew Missing",
                    task_code="PRN-TS",
                    description_enc=encrypt(f"Historical unlinked log #{idx}"),
                    mode="REM",
                    month="December 2026",
                    date_started=date(2026, 12, 1),
                    date_finished=date(2026, 12, 1),
                    started_at=stamp,
                    resolved_at=stamp,
                    closed_at=stamp,
                    duration=1,
                    status="CLSD",
                )
            )
        await db.commit()

    # 2. Intern denied; IT sees summary + list and fills NULL email, then gets 409 trying to overwrite
    assert (
        await client.get(
            "/api/v1/directory/incomplete-summary", headers=accounts["intern"]
        )
    ).status_code == 403

    summary = (
        await client.get(
            "/api/v1/directory/incomplete-summary", headers=accounts["tech"]
        )
    ).json()
    assert summary["missing_email_employees"] >= 1
    assert summary["unlinked_tickets"] >= 2

    missing_list = (
        await client.get(
            "/api/v1/directory/incomplete-emails?q=5501", headers=accounts["tech"]
        )
    ).json()
    assert any(r["record_id"] == no_email_emp["id"] for r in missing_list)

    filled = await client.patch(
        "/api/v1/directory/complete-email",
        json={
            "kind": "employee",
            "record_id": no_email_emp["id"],
            "email": "crew.5501@example.com",
        },
        headers=accounts["tech"],
    )
    assert filled.status_code == 200, filled.text

    overwrite_attempt = await client.patch(
        "/api/v1/directory/complete-email",
        json={
            "kind": "employee",
            "record_id": no_email_emp["id"],
            "email": "hijack@example.com",
        },
        headers=accounts["tech"],
    )
    assert overwrite_attempt.status_code == 409

    # 3. Search unlinked tickets & batch-link matching scope to employee 5501
    unlinked_rows = (
        await client.get(
            "/api/v1/tickets?status=ALL&unlinked_only=true&q=Crew+Missing",
            headers=accounts["tech"],
        )
    ).json()
    assert len(unlinked_rows) == 2

    linked = await client.post(
        "/api/v1/tickets/link-requester",
        json={
            "ticket_id": str(t1_id),
            "target_kind": "employee",
            "target_id": no_email_emp["id"],
            "batch_matching_scope": True,
        },
        headers=accounts["tech"],
    )
    assert linked.status_code == 200, linked.text
    l_data = linked.json()
    assert l_data["linked_count"] == 2
    assert set(l_data["ticket_ids"]) == {str(t1_id), str(t2_id)}

    after_summary = (
        await client.get(
            "/api/v1/directory/incomplete-summary", headers=accounts["tech"]
        )
    ).json()
    assert after_summary["unlinked_tickets"] == summary["unlinked_tickets"] - 2

    # UI-created employee automatically has a Requester row searchable in /requesters
    searched_reqs = (
        await client.get(
            "/api/v1/requesters?q=Crew+Missing+Email", headers=accounts["tech"]
        )
    ).json()
    assert any(r["employee_record_id"] == no_email_emp["id"] for r in searched_reqs)


@pytest.mark.asyncio
async def test_ep3_it_tech_can_list_unassigned_unlinked_history(client, accounts):
    async with AsyncSessionLocal() as db:
        from datetime import UTC, date, datetime
        from uuid import uuid4

        from app.core.security import encrypt

        emp = await db.scalar(select(Employee).where(Employee.employee_id == "1042"))
        admin = await db.scalar(select(User).where(User.username == "admin"))
        legacy_tid = uuid4()
        stamp = datetime.now(UTC)
        db.add(
            Ticket(
                id=legacy_tid,
                ticket_code="T-2612-955",
                requester_id=None,
                employee_id=None,
                assigned_tech_id=admin.id,
                company_id=emp.company_id,
                location_id=emp.location_id,
                department_id=emp.department_id,
                requester_name="Legacy Walkin",
                task_code="PRN-TS",
                description_enc=encrypt("Unassigned unlinked closed ticket"),
                mode="REM",
                month="December 2026",
                date_started=date(2026, 12, 1),
                date_finished=date(2026, 12, 1),
                started_at=stamp,
                resolved_at=stamp,
                closed_at=stamp,
                duration=1,
                status="CLSD",
            )
        )
        await db.commit()

    res_tech = await client.get(
        "/api/v1/tickets/history?status=ALL&unlinked_only=true&limit=200",
        headers=accounts["tech"],
    )
    assert res_tech.status_code == 200
    assert any(row["id"] == str(legacy_tid) for row in res_tech.json())

    res_intern = await client.get(
        "/api/v1/tickets/history?status=ALL&unlinked_only=true&limit=200",
        headers=accounts["intern"],
    )
    assert res_intern.status_code == 200
    assert all(row["id"] != str(legacy_tid) for row in res_intern.json())
