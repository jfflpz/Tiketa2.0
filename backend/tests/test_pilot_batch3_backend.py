from datetime import timedelta

import pytest
from sqlalchemy import select

from app.core.security import issue_match_token
from app.db.session import AsyncSessionLocal
from app.models import Company, Department, Employee, Location, LocationDepartment, User
from app.services.tickets import local, now


@pytest.mark.asyncio
async def test_past_job_log_allows_unlinked_id_name_and_blocks_future_dates(
    client, accounts
):
    today = local(now()).date()
    future_day = today + timedelta(days=2)

    async with AsyncSessionLocal() as db:
        tech = await db.scalar(select(User).where(User.username == "tech"))
        loc = await db.scalar(select(Location).limit(1))
        na_dept = await db.scalar(
            select(Department).where(Department.code.in_(["NA", "N/A"]))
        )
        if not na_dept:
            na_dept = await db.scalar(select(Department).limit(1))
        assert tech is not None and loc is not None and na_dept is not None

    # 1. Unmatched numeric ID + custom Name + N/A department works without failing (Supervisor direct)
    res = await client.post(
        "/api/v1/tickets/past-job",
        json={
            "employee_id": "999988",
            "requester_name": "Walk-In Conductor Santos",
            "location_id": str(loc.id),
            "department_id": str(na_dept.id),
            "assigned_tech_id": str(tech.id),
        },
        headers=accounts["supervisor"],
    )
    assert res.status_code == 201, res.text
    created = res.json()
    assert created["status"] == "CLSD"
    assert created["requester_name"] == "Santos, Walk-In Conductor"
    assert created["employee_id"] is None

    # 2. Custom Name with zero ID also works
    res2 = await client.post(
        "/api/v1/tickets/past-job",
        json={"requester_name": "Booth Clerk Reyes", "assigned_tech_id": str(tech.id)},
        headers=accounts["supervisor"],
    )
    assert res2.status_code == 201, res2.text
    assert res2.json()["requester_name"] == "Reyes, Booth Clerk"

    # 3. Future date_started or date_finished rejected with 422 (#22) on both direct & request endpoints
    bad_start = await client.post(
        "/api/v1/tickets/past-job",
        json={"date_started": str(future_day), "assigned_tech_id": str(tech.id)},
        headers=accounts["supervisor"],
    )
    assert bad_start.status_code == 422

    bad_finish = await client.post(
        "/api/v1/tickets/past-job",
        json={
            "date_started": str(today),
            "date_finished": str(future_day),
            "assigned_tech_id": str(tech.id),
        },
        headers=accounts["supervisor"],
    )
    assert bad_finish.status_code == 422

    bad_req = await client.post(
        "/api/v1/tickets/past-job-requests",
        json={"date_started": str(future_day)},
        headers=accounts["tech"],
    )
    assert bad_req.status_code == 422


@pytest.mark.asyncio
async def test_my_tickets_strictly_lists_own_tickets_and_track_is_minimal(
    client, accounts
):
    async with AsyncSessionLocal() as db:
        emp_a = await db.scalar(select(Employee).where(Employee.employee_id == "1042"))
        assert emp_a is not None
        emp_b = Employee(
            employee_id="2042",
            full_name="Second Batch3 Employee",
            email="emp2042@example.com",
            company_id=emp_a.company_id,
            location_id=emp_a.location_id,
            department_id=emp_a.department_id,
            is_active=True,
        )
        db.add(emp_b)
        await db.commit()
        await db.refresh(emp_b)

    # Ticket owned by emp_a
    t_a = await client.post(
        "/api/v1/tickets/quick-intake",
        json={
            "employee_id": emp_a.employee_id,
            "task_code": "PRN-TS",
            "mode": "SITE",
            "description": "Own ticket under emp A name",
        },
        headers=accounts["tech"],
    )
    assert t_a.status_code == 201
    t_a_json = t_a.json()

    # Ticket owned by emp_b reported by emp_a
    t_b = await client.post(
        "/api/v1/tickets/quick-intake",
        json={
            "employee_id": emp_b.employee_id,
            "reporter_employee_id": emp_a.employee_id,
            "task_code": "PRN-TS",
            "mode": "SITE",
            "description": "Emp B ticket reported by emp A",
        },
        headers=accounts["tech"],
    )
    assert t_b.status_code == 201
    t_b_json = t_b.json()

    # Public /track only exposes minimal PublicTicket fields
    pub = await client.get(f"/api/v1/tickets/track/{t_a_json['ticket_code']}")
    assert pub.status_code == 200
    assert set(pub.json().keys()) == {"id", "ticket_code", "status", "created_at"}

    # emp_a /my-tickets includes owned ticket t_a AND reported-on-behalf ticket t_b
    sess = "batch3-my-tickets-sess"
    tok = issue_match_token(emp_a.employee_id, sess)
    mine = await client.get(
        "/api/v1/tickets/my-tickets",
        headers={"X-Match-Token": tok, "X-Kiosk-Session-ID": sess},
    )
    assert mine.status_code == 200
    my_ids = {row["id"] for row in mine.json()}
    assert t_a_json["id"] in my_ids
    assert t_b_json["id"] in my_ids


@pytest.mark.asyncio
async def test_employee_profile_requests_require_admin_or_supervisor_approval(
    client, accounts
):
    async with AsyncSessionLocal() as db:
        comp = await db.scalar(select(Company).limit(1))
        scope = await db.scalar(select(LocationDepartment).limit(1))
        assert comp is not None and scope is not None

    # Staff directory GET /employees is readable by intern & it
    assert (
        await client.get("/api/v1/employees", headers=accounts["intern"])
    ).status_code == 200
    assert (
        await client.get("/api/v1/employees", headers=accounts["tech"])
    ).status_code == 200

    # Intern/IT submits employee profile proposal -> pending (not yet active in Employee)
    prop = await client.post(
        "/api/v1/employee-requests",
        json={
            "employee_id": "445511",
            "full_name": "Pending New Employee",
            "email": "pending.emp@example.com",
            "company_id": str(comp.id),
            "location_id": str(scope.location_id),
            "department_id": str(scope.department_id),
        },
        headers=accounts["intern"],
    )
    assert prop.status_code == 201, prop.text
    req_data = prop.json()
    assert req_data["status"] == "pending"
    req_id = req_data["id"]

    # Intern/IT cannot approve or reject -> 403
    assert (
        await client.post(
            f"/api/v1/employee-requests/{req_id}/approve",
            headers=accounts["tech"],
        )
    ).status_code == 403
    assert (
        await client.post(
            f"/api/v1/employee-requests/{req_id}/reject",
            json={"rejection_reason": "Not authorized"},
            headers=accounts["intern"],
        )
    ).status_code == 403

    # Any Admin OR Supervisor can approve
    approved = await client.post(
        f"/api/v1/employee-requests/{req_id}/approve",
        headers=accounts["admin"],
    )
    assert approved.status_code == 200, approved.text
    assert approved.json()["status"] == "approved"
    assert approved.json()["approved_employee_id"] is not None

    # Now present in verified employees lookup
    lookup = await client.get("/api/v1/employees?q=445511", headers=accounts["tech"])
    assert lookup.status_code == 200
    assert any(e["employee_id"] == "445511" for e in lookup.json())

    # Rejection flow works via supervisor
    prop2 = await client.post(
        "/api/v1/employee-requests",
        json={
            "employee_id": "445522",
            "full_name": "Rejected Candidate",
            "company_id": str(comp.id),
            "location_id": str(scope.location_id),
            "department_id": str(scope.department_id),
        },
        headers=accounts["tech"],
    )
    assert prop2.status_code == 201
    rej = await client.post(
        f"/api/v1/employee-requests/{prop2.json()['id']}/reject",
        json={"rejection_reason": "Duplicate or invalid HR ID"},
        headers=accounts["supervisor"],
    )
    assert rej.status_code == 200
    assert rej.json()["status"] == "rejected"


@pytest.mark.asyncio
async def test_calendar_blocks_past_dates_for_schedules_and_reschedules(
    client, accounts
):
    today = local(now()).date()
    past_day = today - timedelta(days=1)
    future_day = today + timedelta(days=2)

    async with AsyncSessionLocal() as db:
        tech_user = await db.scalar(select(User).where(User.role == "it").limit(1))
        loc = await db.scalar(select(Location).limit(1))
        assert tech_user is not None and loc is not None

    # 1. Creating a branch schedule on a past date fails with 422
    past_sched = await client.post(
        "/api/v1/calendar/schedules",
        json={
            "technician_id": str(tech_user.id),
            "location_id": str(loc.id),
            "scheduled_date": str(past_day),
            "visit_type": "PMS",
        },
        headers=accounts["admin"],
    )
    assert past_sched.status_code == 422

    # 2. Moving an existing future schedule to a past date fails with 422
    ok_sched = await client.post(
        "/api/v1/calendar/schedules",
        json={
            "technician_id": str(tech_user.id),
            "location_id": str(loc.id),
            "scheduled_date": str(future_day),
            "visit_type": "PMS",
        },
        headers=accounts["admin"],
    )
    assert ok_sched.status_code == 201
    sched = ok_sched.json()

    move_past = await client.patch(
        f"/api/v1/calendar/schedules/{sched['id']}",
        json={"scheduled_date": str(past_day)},
        headers=accounts["admin"],
    )
    assert move_past.status_code == 422

    # 3. Technician reschedule proposal to a past date fails with 422
    resched_past = await client.post(
        f"/api/v1/calendar/assignments/{sched['ticket_id']}/reschedule",
        json={"proposed_date": str(past_day), "reason": "Try past day"},
        headers=accounts["tech"],
    )
    assert resched_past.status_code == 422


def test_department_demand_report_sorted_by_top_requests_descending():
    from types import SimpleNamespace

    from app.services.reports import build_report

    def _row(dept: str):
        return SimpleNamespace(
            company="Five Star",
            department=dept,
            location="Pasay",
            requester_name="Staff",
            task_code="PRN-TS",
            status="CLSD",
            active_labor_seconds=1800,
            duration=None,
            date_started=now().date(),
            date_finished=now().date(),
        )

    rows = (
        [_row("Accounting")] * 1
        + [_row("Operations")] * 4
        + [_row("Cash Management")] * 2
    )
    report = build_report("department-demand", rows, now())
    assert [r["department"] for r in report] == [
        "Operations",
        "Cash Management",
        "Accounting",
    ]
    assert [r["total_tickets"] for r in report] == [4, 2, 1]
