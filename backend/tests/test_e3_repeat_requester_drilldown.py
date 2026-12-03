import uuid

import pytest
from sqlalchemy import select

from app.core.security import encrypt
from app.db.session import AsyncSessionLocal
from app.models import (
    Department,
    Employee,
    Location,
    LocationDepartment,
    Ticket,
    TicketComment,
    TicketDelegation,
    TicketWorkInterval,
    User,
)
from app.services.tickets import now


@pytest.mark.asyncio
async def test_e3_drilldown_reconciliation_no_duplicates_legacy_split_and_auth(
    client, accounts
):
    tag = uuid.uuid4().hex[:6].upper()
    legacy_name = f"Alex E3 {tag}"

    async with AsyncSessionLocal() as db:
        base = await db.scalar(select(Employee).where(Employee.employee_id == "1042"))
        tech = await db.scalar(select(User).where(User.username == "tech"))
        intern = await db.scalar(select(User).where(User.username == "intern"))
        # Grant intern reports:export WITHOUT tickets:view to verify ticket-detail auth gate
        intern.custom_permissions = ["reports:export"]

        emp = Employee(
            employee_id=f"99{uuid.uuid4().int % 100_000_000:08d}",
            full_name=f"Employee E3 {tag}",
            email=f"emp.e3.{tag.lower()}@example.com",
            company_id=base.company_id,
            location_id=base.location_id,
            department_id=base.department_id,
            is_active=True,
        )
        loc2 = Location(code=f"LOC-{tag}", name=f"E3 Branch {tag}", is_active=True)
        dept2 = Department(
            code=f"DEPT-{tag}", name=f"E3 Dispatch {tag}", is_active=True
        )
        db.add_all([emp, loc2, dept2])
        await db.flush()
        db.add(LocationDepartment(location_id=loc2.id, department_id=dept2.id))
        await db.flush()

        # Legacy name-only tickets matching nonemployee's name -> must stay separate
        for idx in range(3):
            db.add(
                Ticket(
                    ticket_code=f"T-2612-{tag}-L{idx}",
                    company_id=emp.company_id,
                    location_id=emp.location_id,
                    department_id=emp.department_id,
                    requester_name=legacy_name,
                    task_code="PRN-TS",
                    description_enc=encrypt("Legacy unverified ticket"),
                    month="December 2026",
                    date_started=now().date(),
                    status="OPEN",
                )
            )

        # Pre-E1 style employee ticket (employee_id without requester_id) at loc1/dept1
        db.add(
            Ticket(
                ticket_code=f"T-2612-{tag}-E1",
                employee_id=emp.id,
                company_id=emp.company_id,
                location_id=emp.location_id,
                department_id=emp.department_id,
                requester_name=emp.full_name,
                task_code="PRN-TS",
                description_enc=encrypt("Pre-E1 employee ticket"),
                month="December 2026",
                date_started=now().date(),
                status="OPEN",
            )
        )

        # Second employee ticket via Employee at loc2/dept2 (still belongs to same emp!)
        db.add(
            Ticket(
                ticket_code=f"T-2612-{tag}-E2",
                employee_id=emp.id,
                company_id=emp.company_id,
                location_id=loc2.id,
                department_id=dept2.id,
                requester_name=emp.full_name,
                task_code="NET-CFG",
                description_enc=encrypt("Cross-location employee ticket"),
                month="December 2026",
                date_started=now().date(),
                status="OPEN",
            )
        )
        await db.commit()

    try:
        # Third ticket for emp via quick-intake (post-E1, sets requester_id + employee_id)
        emp_q = await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "employee_id": emp.employee_id,
                "task_code": "PRN-TS",
                "description": "Post-E1 employee ticket",
            },
            headers=accounts["tech"],
        )
        assert emp_q.status_code == 201

        # Verified nonemployee with same name as legacy group + child rows (zero duplicates)
        nonemp = (
            await client.post(
                "/api/v1/requesters/nonemployees",
                json={
                    "full_name": legacy_name,
                    "email": f"alex.e3.{tag.lower()}@vendor.example.com",
                    "external_ref": f"VND-{tag}",
                    "company_id": str(emp.company_id),
                    "location_id": str(emp.location_id),
                    "department_id": str(emp.department_id),
                },
                headers=accounts["tech"],
            )
        ).json()

        nonemp_ticket_ids = []
        for idx in range(3):
            res = await client.post(
                "/api/v1/tickets/quick-intake",
                json={
                    "requester_id": nonemp["id"],
                    "task_code": "PRN-TS",
                    "description": f"Verified nonemployee ticket #{idx}",
                },
                headers=accounts["tech"],
            )
            assert res.status_code == 201
            nonemp_ticket_ids.append(res.json()["id"])

        async with AsyncSessionLocal() as db:
            first_tid = nonemp_ticket_ids[0]
            for n in range(3):
                db.add(
                    TicketComment(
                        ticket_id=first_tid,
                        user_id=tech.id,
                        author_name=tech.full_name,
                        author_role="it",
                        body_enc=encrypt(f"Comment {n}"),
                        is_internal=False,
                    )
                )
                db.add(
                    TicketWorkInterval(
                        ticket_id=first_tid,
                        technician_id=tech.id,
                        started_at=now(),
                        ended_at=now(),
                    )
                )
            db.add(
                TicketDelegation(
                    ticket_id=first_tid,
                    requester_id=nonemp["id"],
                    delegate_employee_id=emp.id,
                    can_track=True,
                    can_confirm=False,
                    granted_by_user_id=tech.id,
                    created_at=now(),
                )
            )
            await db.commit()

        # 1. Auth checks: public -> 401, IT without reports:export -> 403
        assert (
            await client.get(
                "/api/v1/reports/chronic-requestors/drilldown?all_time=true"
            )
        ).status_code == 401
        assert (
            await client.get(
                "/api/v1/reports/chronic-requestors/drilldown?all_time=true",
                headers=accounts["tech"],
            )
        ).status_code == 403

        # 2. Supervisor reads full drilldown -> person totals & subgroups reconcile
        res = await client.get(
            "/api/v1/reports/chronic-requestors/drilldown?all_time=true&limit=200",
            headers=accounts["supervisor"],
        )
        assert res.status_code == 200, res.text
        payload = res.json()
        items = payload["items"]
        assert payload["threshold"] == 3
        assert payload["reconciled_total_tickets"] >= sum(
            p["total_tickets"] for p in items
        )

        emp_group = next(p for p in items if p["identity_key"] == f"emp:{emp.id}")
        nonemp_group = next(
            p for p in items if p["identity_key"] == f"req:{nonemp['id']}"
        )
        legacy_group = next(
            p
            for p in items
            if p["identity_kind"] == "legacy_unverified"
            and p["requester_name"] == legacy_name
        )

        # Employee spans 2 location/department pairs: 2 + 1 == 3
        assert emp_group["is_verified_identity"] is True
        assert emp_group["total_tickets"] == 3
        assert emp_group["repeat_incidents"] == 2
        assert len(emp_group["location_departments"]) == 2
        assert (
            sum(g["total_tickets"] for g in emp_group["location_departments"])
            == emp_group["total_tickets"]
        )

        # Nonemployee count stays 3 & stays separate from same-name legacy group
        assert nonemp_group["is_verified_identity"] is True
        assert nonemp_group["total_tickets"] == 3
        assert legacy_group["is_verified_identity"] is False
        assert legacy_group["total_tickets"] == 3
        assert nonemp_group["identity_key"] != legacy_group["identity_key"]

        # include_legacy=false filters out legacy_unverified
        no_leg = await client.get(
            "/api/v1/reports/chronic-requestors/drilldown?all_time=true&include_legacy=false&limit=200",
            headers=accounts["admin"],
        )
        assert no_leg.status_code == 200
        assert all(p["is_verified_identity"] is True for p in no_leg.json()["items"])

        # Filtering to loc2 alone excludes emp because only 1 ticket is in loc2 (< 3)
        loc2_res = await client.get(
            f"/api/v1/reports/chronic-requestors/drilldown?all_time=true&location_id={loc2.id}&limit=200",
            headers=accounts["supervisor"],
        )
        assert loc2_res.status_code == 200
        assert all(
            p["identity_key"] != f"emp:{emp.id}" for p in loc2_res.json()["items"]
        )

        # 3. Paginated ticket drilldown reconciles both person-level and subgroup-level
        p1 = await client.get(
            "/api/v1/reports/chronic-requestors/tickets",
            params={
                "identity_key": emp_group["identity_key"],
                "all_time": "true",
                "offset": 0,
                "limit": 2,
            },
            headers=accounts["supervisor"],
        )
        p2 = await client.get(
            "/api/v1/reports/chronic-requestors/tickets",
            params={
                "identity_key": emp_group["identity_key"],
                "all_time": "true",
                "offset": 2,
                "limit": 2,
            },
            headers=accounts["supervisor"],
        )
        assert p1.status_code == 200 and p2.status_code == 200
        assert p1.json()["total"] == 3 and len(p1.json()["items"]) == 2
        assert p2.json()["total"] == 3 and len(p2.json()["items"]) == 1
        seen_ids = {t["id"] for t in p1.json()["items"] + p2.json()["items"]}
        assert len(seen_ids) == 3

        # Subgroup click (loc2/dept2 for emp) narrows to exact 1 ticket
        sub_tickets = await client.get(
            "/api/v1/reports/chronic-requestors/tickets",
            params={
                "identity_key": emp_group["identity_key"],
                "all_time": "true",
                "group_location_id": str(loc2.id),
                "group_department_id": str(dept2.id),
            },
            headers=accounts["supervisor"],
        )
        assert sub_tickets.status_code == 200
        assert sub_tickets.json()["total"] == 1
        assert sub_tickets.json()["items"][0]["location_id"] == str(loc2.id)

        # Intern with reports:export but WITHOUT tickets:view is blocked from ticket details (403)
        assert (
            await client.get(
                "/api/v1/reports/chronic-requestors/tickets",
                params={"identity_key": emp_group["identity_key"], "all_time": "true"},
                headers=accounts["intern"],
            )
        ).status_code == 403

        # Threshold below 3 rejected (422)
        assert (
            await client.get(
                "/api/v1/reports/chronic-requestors/drilldown?all_time=true&min_tickets=2",
                headers=accounts["supervisor"],
            )
        ).status_code == 422
    finally:
        async with AsyncSessionLocal() as db:
            intern = await db.scalar(select(User).where(User.username == "intern"))
            if intern:
                intern.custom_permissions = []
                await db.commit()
