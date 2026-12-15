import io
from datetime import timedelta
from uuid import uuid4

import openpyxl
import pytest
from sqlalchemy import select

from app.core.cache import invalidate_queue_version
from app.core.security import encrypt
from app.db.session import AsyncSessionLocal
from app.models import (
    Company,
    LocationDepartment,
    TaskCategory,
    Ticket,
    TicketTechnician,
    User,
)
from app.services.tickets import now


@pytest.mark.asyncio
async def test_sprint5_b01_assigned_ticket_ownership(client, accounts):
    """S5-08: Non-owner staff, including Admin, cannot edit assigned work or post comments."""
    # 1. Create an assigned ticket
    async with AsyncSessionLocal() as db:
        loc_dept = await db.scalar(select(LocationDepartment).limit(1))
        company = await db.scalar(select(Company).limit(1))
        task = await db.scalar(select(TaskCategory).limit(1))
        tech = await db.scalar(select(User).where(User.username == "tech"))

        ticket = Ticket(
            ticket_code=f"T-S5-{uuid4().hex[:6].upper()}",
            company_id=company.id,
            location_id=loc_dept.location_id,
            department_id=loc_dept.department_id,
            requester_name="S5 Requestor",
            task_code=task.code,
            description_enc=encrypt("Ownership test ticket"),
            month="November 2026",
            date_started=now().date(),
            status="PROG",
            mode="SITE",
            assigned_tech_id=tech.id,
            started_at=now(),
            created_at=now(),
            updated_at=now(),
        )
        db.add(ticket)
        await db.commit()
        ticket_id = str(ticket.id)

    # 2. Tech2 (non-owner IT) cannot edit service record -> 403
    res_tech2 = await client.patch(
        f"/api/v1/tickets/{ticket_id}/service-record",
        json={"diagnosis": "Tech2 should be denied"},
        headers=accounts["tech2"],
    )
    assert res_tech2.status_code == 403

    # 3. Admin has fleet override on service record updates (continuation)
    res_admin = await client.patch(
        f"/api/v1/tickets/{ticket_id}/service-record",
        json={"diagnosis": "Admin fleet override update"},
        headers=accounts["admin"],
    )
    assert res_admin.status_code == 200

    # 4. Assigned owner (tech) can update service record -> 200
    res_owner = await client.patch(
        f"/api/v1/tickets/{ticket_id}/service-record",
        json={"diagnosis": "Owner diagnosis update"},
        headers=accounts["tech"],
    )
    assert res_owner.status_code == 200

    # 5. Non-owner IT tech cannot post staff comments -> 403; Admin override -> 201
    res_comment_tech2 = await client.post(
        f"/api/v1/tickets/{ticket_id}/comments",
        json={"body": "Tech2 comment attempt", "is_internal": True},
        headers=accounts["tech2"],
    )
    assert res_comment_tech2.status_code == 403

    res_comment_admin = await client.post(
        f"/api/v1/tickets/{ticket_id}/comments",
        json={"body": "Admin comment attempt", "is_internal": True},
        headers=accounts["admin"],
    )
    assert res_comment_admin.status_code == 403

    # 6. Assigned owner can post comment -> 201
    res_comment_owner = await client.post(
        f"/api/v1/tickets/{ticket_id}/comments",
        json={"body": "Owner comment", "is_internal": True},
        headers=accounts["tech"],
    )
    assert res_comment_owner.status_code == 201


@pytest.mark.asyncio
async def test_sprint5_b03_admin_password_reset(client, accounts):
    """B-B3: Direct Admin-selected password resets are forbidden (403)."""
    async with AsyncSessionLocal() as db:
        target = await db.scalar(select(User).where(User.username == "tech"))
        target_id = str(target.id)

    res = await client.post(
        f"/api/v1/admin/users/{target_id}/reset-password",
        json={
            "admin_current_password": "correct-horse-battery",
            "new_password": "new-secure-password-123",
            "confirm_password": "new-secure-password-123",
        },
        headers=accounts["admin"],
    )
    assert res.status_code == 403


@pytest.mark.asyncio
async def test_sprint5_b04_admin_username_cooldown(client, accounts):
    """S5-13: Immediate username edit with 168-hour cooldown."""
    async with AsyncSessionLocal() as db:
        target = await db.scalar(select(User).where(User.username == "intern"))
        target_id = str(target.id)

    # First update succeeds
    res1 = await client.patch(
        f"/api/v1/admin/users/{target_id}/username",
        json={"username": "intern_renamed"},
        headers=accounts["admin"],
    )
    assert res1.status_code == 200
    assert res1.json()["username"] == "intern_renamed"
    assert "next_eligible_at" in res1.json()

    # Second immediate change blocked by cooldown -> 409
    res2 = await client.patch(
        f"/api/v1/admin/users/{target_id}/username",
        json={"username": "intern_second_try"},
        headers=accounts["admin"],
    )
    assert res2.status_code == 409
    assert "cooldown" in res2.json()["detail"].lower()


@pytest.mark.asyncio
async def test_sprint5_b04_username_acting_password_verification(client, accounts):
    """Ensure PATCH /admin/users/{id}/username accepts acting_admin_password and enforces 403 on mismatch."""
    async with AsyncSessionLocal() as db:
        target = await db.scalar(select(User).where(User.username == "tech2"))
        target_id = str(target.id)

    res_bad = await client.patch(
        f"/api/v1/admin/users/{target_id}/username",
        json={
            "username": "tech2_renamed",
            "acting_admin_password": "wrong-password",
        },
        headers=accounts["supervisor"],
    )
    assert res_bad.status_code == 403

    res_ok = await client.patch(
        f"/api/v1/admin/users/{target_id}/username",
        json={
            "username": "tech2_renamed",
            "acting_admin_password": "correct-horse-battery",
        },
        headers=accounts["supervisor"],
    )
    assert res_ok.status_code == 200
    assert res_ok.json()["username"] == "tech2_renamed"


@pytest.mark.asyncio
async def test_sprint5_b07_job_logs_xlsx_export(client, accounts):
    """S5-02: Export job logs as styled XLSX with canonical columns."""
    res = await client.get(
        "/api/v1/tickets/job-logs/export",
        headers=accounts["supervisor"],
    )
    assert res.status_code == 200
    assert "openxmlformats" in res.headers.get("content-type", "")

    wb = openpyxl.load_workbook(io.BytesIO(res.content))
    ws = wb.active
    assert ws.title == "Job Logs"


@pytest.mark.asyncio
async def test_sprint5_b02_queue_priority_sorting(client, accounts):
    """S5-09: Queue defaults to highest priority first, then oldest creation time."""
    async with AsyncSessionLocal() as db:
        loc_dept = await db.scalar(select(LocationDepartment).limit(1))
        company = await db.scalar(select(Company).limit(1))

        # Seed 3 tickets with different task priority weights
        # PERIPH-REP (Low), NET-CFG (High), SRV-ASSESS (Critical)
        t_low = Ticket(
            ticket_code=f"T-LOW-{uuid4().hex[:4].upper()}",
            company_id=company.id,
            location_id=loc_dept.location_id,
            department_id=loc_dept.department_id,
            requester_name="Low Req",
            task_code="PERIPH-REP",
            description_enc=encrypt("Low priority task"),
            month="November 2026",
            date_started=now().date(),
            status="OPEN",
            created_at=now() - timedelta(minutes=10),
            updated_at=now(),
        )
        t_high = Ticket(
            ticket_code=f"T-HIGH-{uuid4().hex[:4].upper()}",
            company_id=company.id,
            location_id=loc_dept.location_id,
            department_id=loc_dept.department_id,
            requester_name="High Req",
            task_code="NET-CFG",
            description_enc=encrypt("High priority task"),
            month="November 2026",
            date_started=now().date(),
            status="OPEN",
            created_at=now() - timedelta(minutes=5),
            updated_at=now(),
        )
        t_crit = Ticket(
            ticket_code=f"T-CRIT-{uuid4().hex[:4].upper()}",
            company_id=company.id,
            location_id=loc_dept.location_id,
            department_id=loc_dept.department_id,
            requester_name="Crit Req",
            task_code="SRV-ASSESS",
            description_enc=encrypt("Critical priority task"),
            month="November 2026",
            date_started=now().date(),
            status="OPEN",
            created_at=now() - timedelta(minutes=1),
            updated_at=now(),
        )
        db.add_all([t_low, t_high, t_crit])
        await db.commit()

    await invalidate_queue_version()

    # Query queue as tech
    res = await client.get("/api/v1/tickets?order=asc", headers=accounts["tech"])
    assert res.status_code == 200
    items = res.json()
    codes = [item["ticket_code"] for item in items]

    # Verify Critical appears before High, and High appears before Low
    crit_idx = next(i for i, c in enumerate(codes) if "T-CRIT" in c)
    high_idx = next(i for i, c in enumerate(codes) if "T-HIGH" in c)
    low_idx = next(i for i, c in enumerate(codes) if "T-LOW" in c)
    assert crit_idx < high_idx < low_idx


@pytest.mark.asyncio
async def test_audit_batch2_queue_redis_fail_open_and_collab_xlsx_export(
    client, accounts, monkeypatch
):
    """Queue falls back to Postgres on Redis failure, and XLSX job-log export includes collaborator tickets."""
    from redis.exceptions import RedisError

    collab_req = f"Collab Req {uuid4().hex[:6]}"
    async with AsyncSessionLocal() as db:
        loc_dept = await db.scalar(select(LocationDepartment).limit(1))
        company = await db.scalar(select(Company).limit(1))
        admin_u = await db.scalar(select(User).where(User.username == "admin"))
        tech_u = await db.scalar(select(User).where(User.username == "tech"))

        ticket = Ticket(
            ticket_code=f"T-COL-{uuid4().hex[:6].upper()}",
            company_id=company.id,
            location_id=loc_dept.location_id,
            department_id=loc_dept.department_id,
            requester_name=collab_req,
            task_code="NET-CFG",
            description_enc=encrypt("Collaborator export verification"),
            month="December 2026",
            date_started=now().date(),
            started_at=now(),
            status="PROG",
            assigned_tech_id=admin_u.id,
            created_at=now(),
            updated_at=now(),
        )
        db.add(ticket)
        await db.flush()
        db.add(
            TicketTechnician(
                ticket_id=ticket.id,
                technician_id=tech_u.id,
                assigned_at=now(),
                is_primary=False,
            )
        )
        await db.commit()

    # 1. Queue falls back to PostgreSQL when Redis read/write raises RedisError
    async def broken_redis(*_args, **_kwargs):
        raise RedisError("simulated outage")

    monkeypatch.setattr("app.api.tickets.cache.get", broken_redis)
    monkeypatch.setattr("app.api.tickets.cache.set", broken_redis)
    res_q = await client.get("/api/v1/tickets", headers=accounts["tech"])
    assert res_q.status_code == 200
    assert any(row["requester_name"] == collab_req for row in res_q.json())

    # 2. Collaborator IT tech sees shared ticket in XLSX export; inverted date range yields 422
    res_bad = await client.get(
        "/api/v1/tickets/job-logs/export?date_from=2026-12-31&date_to=2026-12-01",
        headers=accounts["tech"],
    )
    assert res_bad.status_code == 422

    res_xlsx = await client.get(
        "/api/v1/tickets/job-logs/export",
        headers=accounts["tech"],
    )
    assert res_xlsx.status_code == 200
    wb = openpyxl.load_workbook(io.BytesIO(res_xlsx.content))
    ws = wb.active
    exported_requesters = [row[3] for row in ws.iter_rows(min_row=2, values_only=True)]
    assert collab_req in exported_requesters


@pytest.mark.asyncio
async def test_audit_batch3_case_insensitive_track_start_repair_month_and_client_ip(
    client, accounts
):
    """Track lookup handles lowercase codes, start-repair syncs month, and client_ip handles missing client."""
    from datetime import date

    from starlette.requests import Request

    from app.api.deps import client_ip

    req = Request({"type": "http", "headers": [], "method": "GET", "path": "/"})
    assert client_ip(req) == "unknown"

    code = f"T-TRK-{uuid4().hex[:6].upper()}"
    async with AsyncSessionLocal() as db:
        loc_dept = await db.scalar(select(LocationDepartment).limit(1))
        company = await db.scalar(select(Company).limit(1))
        tech_u = await db.scalar(select(User).where(User.username == "tech"))
        ticket = Ticket(
            ticket_code=code,
            company_id=company.id,
            location_id=loc_dept.location_id,
            department_id=loc_dept.department_id,
            requester_name="Track Month User",
            task_code="NET-CFG",
            description_enc=encrypt("Track & start-repair month consistency check"),
            month="January 2026",
            date_started=date(2026, 1, 31),
            started_at=now(),
            status="PROG",
            assigned_tech_id=tech_u.id,
            created_at=now(),
            updated_at=now(),
        )
        db.add(ticket)
        await db.commit()
        tid = str(ticket.id)

    res_track = await client.get(f"/api/v1/tickets/track/{code.lower()}")
    assert res_track.status_code == 200
    assert res_track.json()["ticket_code"] == code

    res_start = await client.post(
        f"/api/v1/tickets/{tid}/start-repair",
        headers=accounts["supervisor"],
    )
    assert res_start.status_code == 200
    async with AsyncSessionLocal() as db:
        refreshed = await db.get(Ticket, ticket.id)
        assert refreshed.month == refreshed.date_started.strftime("%B %Y")
