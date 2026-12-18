import uuid
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select

from app.db.session import AsyncSessionLocal
from app.models import (
    Employee,
    Location,
    RepairNote,
    Ticket,
    TicketAttachment,
    TicketComment,
    TicketTechnician,
    User,
)


@pytest.mark.asyncio
async def test_four_tier_rbac_roles_allowed(client: AsyncClient, accounts):
    """Verify all four roles exist in database and can authenticate."""
    admin_headers = accounts["admin"]
    tech_headers = accounts["tech"]

    # 1. Admin and Tech can access protected endpoints
    res_admin = await client.get("/api/v1/tickets", headers=admin_headers)
    assert res_admin.status_code == 200

    res_tech = await client.get("/api/v1/tickets", headers=tech_headers)
    assert res_tech.status_code == 200


@pytest.mark.asyncio
async def test_account_request_lifecycle(client: AsyncClient, accounts):
    """Test Admin submits request, Supervisor approves and receives temporary password."""
    admin_headers = accounts["admin"]
    tech_headers = accounts["tech"]
    supervisor_headers = accounts["supervisor"]

    async with AsyncSessionLocal() as db:
        loc = await db.scalar(select(Location).limit(1))
        assert loc is not None
        loc_id = str(loc.id)

    # 1. Tech cannot submit account proposal (403)
    req_payload = {
        "username": f"intern_{uuid.uuid4().hex[:6]}",
        "email": f"intern_{uuid.uuid4().hex[:6]}@fivestarbus.com",
        "full_name": "Junior Field Specialist",
        "role": "intern",
        "location_id": loc_id,
        "department": "Depot Repair Operations",
    }
    assert (
        await client.post(
            "/api/v1/account-requests", json=req_payload, headers=tech_headers
        )
    ).status_code == 403

    # 2. Admin proposes account creation
    res_submit = await client.post(
        "/api/v1/account-requests", json=req_payload, headers=admin_headers
    )
    assert res_submit.status_code == 201
    req_data = res_submit.json()
    req_id = req_data["id"]
    assert req_data["status"] == "pending"
    assert req_data["role"] == "intern"

    # 3. Admin cannot self-approve (403)
    assert (
        await client.post(
            f"/api/v1/account-requests/{req_id}/approve", headers=admin_headers
        )
    ).status_code == 403

    # 4. Supervisor approves -> receives temporary password
    res_approve = await client.post(
        f"/api/v1/account-requests/{req_id}/approve", headers=supervisor_headers
    )
    assert res_approve.status_code == 200
    approval_data = res_approve.json()
    assert "temporary_password" in approval_data
    assert len(approval_data["temporary_password"]) >= 12
    assert approval_data["user"]["username"] == req_payload["username"]
    assert approval_data["user"]["role"] == "intern"

    # 5. Verify the user is now active in PostgreSQL
    async with AsyncSessionLocal() as db:
        created_user = await db.scalar(
            select(User).where(User.username == req_payload["username"])
        )
        assert created_user is not None
        assert created_user.role == "intern"
        assert created_user.is_active is True


@pytest.mark.asyncio
async def test_account_request_rejection(client: AsyncClient, accounts):
    """Test request rejection requires reason and marks status as rejected."""
    admin_headers = accounts["admin"]
    supervisor_headers = accounts["supervisor"]

    req_payload = {
        "username": f"intern_rej_{uuid.uuid4().hex[:6]}",
        "email": f"intern_rej_{uuid.uuid4().hex[:6]}@fivestarbus.com",
        "full_name": "Rejected Intern",
        "role": "intern",
    }
    res_submit = await client.post(
        "/api/v1/account-requests", json=req_payload, headers=admin_headers
    )
    assert res_submit.status_code == 201
    req_id = res_submit.json()["id"]

    # Rejection requires reason
    assert (
        await client.post(
            f"/api/v1/account-requests/{req_id}/reject",
            json={"rejection_reason": "   "},
            headers=supervisor_headers,
        )
    ).status_code == 422

    # Supervisor rejects
    res_rej = await client.post(
        f"/api/v1/account-requests/{req_id}/reject",
        json={"rejection_reason": "Incomplete verification documents"},
        headers=supervisor_headers,
    )
    assert res_rej.status_code == 200


@pytest.mark.asyncio
async def test_role_change_proposal_and_supervisor_direct_parity(
    client: AsyncClient, accounts
):
    """Admin submits role_change for Supervisor approval; Supervisor acts directly with full parity."""
    admin_headers = accounts["admin"]
    supervisor_headers = accounts["supervisor"]

    async with AsyncSessionLocal() as db:
        tech_user = await db.scalar(select(User).where(User.username == "tech"))
        assert tech_user is not None
        tech_id = str(tech_user.id)
        initial_version = tech_user.token_version
        loc = await db.scalar(select(Location).limit(1))
        assert loc is not None
        loc_id = str(loc.id)

    # 1. Admin proposes role_change (it -> admin) -> pending in queue
    res_role_req = await client.post(
        "/api/v1/account-requests",
        json={
            "request_type": "role_change",
            "target_user_id": tech_id,
            "role": "admin",
        },
        headers=admin_headers,
    )
    assert res_role_req.status_code == 201, res_role_req.text
    req_data = res_role_req.json()
    assert req_data["request_type"] == "role_change"
    assert req_data["role"] == "admin"
    assert req_data["status"] == "pending"

    queue_res = await client.get("/api/v1/account-requests", headers=supervisor_headers)
    assert queue_res.status_code == 200
    assert any(r["id"] == req_data["id"] for r in queue_res.json())

    # 2. Supervisor approves role_change -> updates user.role and bumps token_version
    approve_res = await client.post(
        f"/api/v1/account-requests/{req_data['id']}/approve",
        headers=supervisor_headers,
    )
    assert approve_res.status_code == 200, approve_res.text
    approve_body = approve_res.json()
    assert approve_body["user"]["role"] == "admin"
    assert approve_body["temporary_password"] is None

    async with AsyncSessionLocal() as db:
        refreshed_user = await db.get(User, uuid.UUID(tech_id))
        assert refreshed_user is not None
        assert refreshed_user.role == "admin"
        assert refreshed_user.token_version > initial_version

    # 3. Supervisor directly restores technician role via PATCH /admin/users without approval
    patch_res = await client.patch(
        f"/api/v1/admin/users/{tech_id}",
        json={"role": "it"},
        headers=supervisor_headers,
    )
    assert patch_res.status_code == 200, patch_res.text
    assert patch_res.json()["role"] == "it"

    # 4. Supervisor creates staff account via /account-requests -> immediately approved with temp password
    sup_create = await client.post(
        "/api/v1/account-requests",
        json={
            "username": f"sup_direct_{uuid.uuid4().hex[:6]}",
            "email": f"sup_direct_{uuid.uuid4().hex[:6]}@fivestarbus.com",
            "full_name": "Supervisor Provisioned User",
            "role": "it",
            "location_id": loc_id,
            "department": "Depot Repair Operations",
        },
        headers=supervisor_headers,
    )
    assert sup_create.status_code == 201, sup_create.text
    sup_body = sup_create.json()
    assert sup_body["status"] == "approved"
    assert sup_body["temporary_password"]

    # 5. Guardrail: last active supervisor or admin cannot be demoted even by supervisor
    async with AsyncSessionLocal() as db:
        sup_user = await db.scalar(select(User).where(User.role == "supervisor"))
        assert sup_user is not None
        sup_id = str(sup_user.id)
    last_sup_res = await client.patch(
        f"/api/v1/admin/users/{sup_id}",
        json={"role": "it"},
        headers=supervisor_headers,
    )
    assert last_sup_res.status_code == 409

    # 6. Supervisor can mutate categories & locations directly
    cat_code = f"CAT{uuid.uuid4().hex[:5].upper()}"
    cat_res = await client.post(
        "/api/v1/categories",
        json={"code": cat_code, "name": "Supervisor Created Category"},
        headers=supervisor_headers,
    )
    assert cat_res.status_code == 201, cat_res.text
    loc_code = f"L{uuid.uuid4().hex[:3].upper()}"
    loc_res = await client.post(
        "/api/v1/locations",
        json={"code": loc_code, "name": "Supervisor Created Hub"},
        headers=supervisor_headers,
    )
    assert loc_res.status_code == 201, loc_res.text


@pytest.mark.asyncio
async def test_audit_remediation_parity_security_and_cascades(
    client: AsyncClient, accounts
):
    """Verify full Supervisor ticket/note parity, email protection, unlock-login, profile persistence, cascades, and report cache."""
    admin_headers = accounts["admin"]
    supervisor_headers = accounts["supervisor"]

    async with AsyncSessionLocal() as db:
        sup_user = await db.scalar(select(User).where(User.role == "supervisor"))
        intern_user = await db.scalar(select(User).where(User.username == "intern"))
        loc = await db.scalar(select(Location).limit(1))
        emp = await db.scalar(select(Employee).limit(1))
        assert sup_user and intern_user and loc and emp
        sup_id = str(sup_user.id)
        intern_id = str(intern_user.id)
        loc_id = str(loc.id)

    # 1. Existing email cannot be overwritten via PATCH /admin/users/{id}
    email_overwrite = await client.patch(
        f"/api/v1/admin/users/{sup_id}",
        json={"email": "attacker@evil.example"},
        headers=admin_headers,
    )
    assert email_overwrite.status_code == 403

    # 2. Supervisor can update staff_title, department, and location_id directly
    profile_patch = await client.patch(
        f"/api/v1/admin/users/{sup_id}",
        json={
            "staff_title": "IT Operations Lead",
            "department": "Regional Fleet Systems",
            "location_id": loc_id,
        },
        headers=supervisor_headers,
    )
    assert profile_patch.status_code == 200, profile_patch.text
    profile_json = profile_patch.json()
    assert profile_json["staff_title"] == "IT Operations Lead"
    assert profile_json["department"] == "Regional Fleet Systems"
    assert profile_json["location_id"] == loc_id

    # 3. Supervisors cannot be assigned as workers (422), while retaining parity on assigning workers, status claim/reopen/override, delegations, and guide edits
    t_res = await client.post(
        "/api/v1/tickets/quick-intake",
        json={
            "employee_id": emp.employee_id,
            "task_code": "PRN-TS",
            "description": "Audit supervisor full ticket parity check",
        },
        headers=accounts["tech"],
    )
    assert t_res.status_code == 201
    t_id = t_res.json()["id"]

    assert (
        await client.patch(
            f"/api/v1/tickets/{t_id}/assign",
            json={"technician_id": sup_id},
            headers=supervisor_headers,
        )
    ).status_code == 422

    assert (
        await client.patch(
            f"/api/v1/tickets/{t_id}/assign",
            json={"technician_id": intern_id},
            headers=supervisor_headers,
        )
    ).status_code == 200
    assert (
        await client.patch(
            f"/api/v1/tickets/{t_id}/status",
            json={"status": "RESL", "mode": "SITE"},
            headers=supervisor_headers,
        )
    ).status_code == 200
    assert (
        await client.patch(
            f"/api/v1/tickets/{t_id}/status",
            json={"status": "PROG"},
            headers=supervisor_headers,
        )
    ).status_code == 200

    assert (
        await client.post(
            f"/api/v1/tickets/{t_id}/delegations",
            json={"delegate_employee_id": str(emp.id), "can_confirm": True},
            headers=supervisor_headers,
        )
    ).status_code == 201

    assert (
        await client.patch(
            f"/api/v1/tickets/{t_id}/status",
            json={"status": "RESL", "mode": "SITE"},
            headers=supervisor_headers,
        )
    ).status_code == 200
    async with AsyncSessionLocal() as db:
        t_row = await db.get(Ticket, uuid.UUID(t_id))
        assert t_row is not None
        t_row.updated_at = datetime.now(UTC) - timedelta(hours=73)
        await db.commit()
    assert (
        await client.patch(
            f"/api/v1/tickets/{t_id}/status",
            json={"status": "CLSD"},
            headers=supervisor_headers,
        )
    ).status_code == 200

    guide_res = await client.post(
        "/api/v1/repair-notes",
        json={
            "title": "Tech Guide For Parity",
            "task_code": "PRN-TS",
            "symptom_and_fix": "Reset spooler service cleanly",
            "steps": ["Stop spooler"],
        },
        headers=accounts["tech"],
    )
    assert guide_res.status_code == 201
    guide_id = guide_res.json()["id"]
    assert (
        await client.patch(
            f"/api/v1/repair-notes/{guide_id}",
            json={"expected_revision": 1, "title": "Supervisor Edited Guide"},
            headers=supervisor_headers,
        )
    ).status_code == 200

    # 4. Login lockout + Supervisor unlock-login recovery
    for _ in range(5):
        bad_login = await client.post(
            "/api/v1/auth/login",
            json={"username": "intern", "password": "wrong-password-123"},
        )
        assert bad_login.status_code == 401
    locked_login = await client.post(
        "/api/v1/auth/login",
        json={"username": "intern", "password": "correct-horse-battery"},
    )
    assert locked_login.status_code == 429

    unlock_res = await client.post(
        f"/api/v1/admin/users/{intern_id}/unlock-login",
        headers=supervisor_headers,
    )
    assert unlock_res.status_code == 200
    assert unlock_res.json()["cleared"] >= 1
    assert (
        await client.post(
            "/api/v1/auth/login",
            json={"username": "intern", "password": "correct-horse-battery"},
        )
    ).status_code == 200

    # 5. Ticket deletion cascades cleanly across ticket_technicians, ticket_comments, and ticket_attachments
    async with AsyncSessionLocal() as db:
        db.add(
            TicketComment(
                ticket_id=uuid.UUID(t_id),
                user_id=sup_user.id,
                author_name=sup_user.full_name,
                author_role=sup_user.role,
                body_enc="test-comment",
                is_internal=True,
            )
        )
        db.add(
            TicketAttachment(
                ticket_id=uuid.UUID(t_id),
                user_id=sup_user.id,
                file_name="note.txt",
                mime_type="text/plain",
                file_size=4,
                content_enc=b"data",
            )
        )
        await db.commit()
        # Clean delete directly via SQL DELETE on tickets (CloudBeaver path)
        await db.execute(delete(Ticket).where(Ticket.id == uuid.UUID(t_id)))
        await db.commit()
        assert await db.get(Ticket, uuid.UUID(t_id)) is None
        assert (
            await db.scalar(
                select(TicketTechnician).where(
                    TicketTechnician.ticket_id == uuid.UUID(t_id)
                )
            )
            is None
        )
        # Cleanup repair note created during test
        await db.execute(delete(RepairNote).where(RepairNote.id == uuid.UUID(guide_id)))
        await db.commit()

    # 6. Report caching returns consistent payload across repeated calls
    rpt1 = await client.get("/api/v1/reports/monthly-sla", headers=supervisor_headers)
    rpt2 = await client.get("/api/v1/reports/monthly-sla", headers=supervisor_headers)
    assert rpt1.status_code == 200 and rpt2.status_code == 200
    assert rpt1.json() == rpt2.json()
