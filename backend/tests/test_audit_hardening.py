import asyncio
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import select

from app.core.config import settings
from app.db.session import AsyncSessionLocal
from app.models import Employee, Ticket, User


@pytest.mark.asyncio
async def test_audit_1_new_session_cannot_bypass_matching_cooldown(client):
    async with AsyncSessionLocal() as db:
        emp = await db.scalar(select(Employee).where(Employee.employee_id == "1042"))
        emp2 = Employee(
            employee_id="2098",
            full_name="Terminal Peer",
            email="peer.2098@example.com",
            company_id=emp.company_id,
            location_id=emp.location_id,
            department_id=emp.department_id,
            is_active=True,
        )
        db.add(emp2)
        await db.commit()

    # Rotate X-Kiosk-Session-ID on every guess for employee 1042 -> 3rd attempt locks (429)
    for idx in range(2):
        res = await client.post(
            "/api/v1/employees/match",
            json={"employee_id": "1042", "email": "wrong@example.com"},
            headers={"X-Kiosk-Session-ID": f"rotating-session-{idx}"},
        )
        assert res.status_code == 404

    locked = await client.post(
        "/api/v1/employees/match",
        json={"employee_id": "1042", "email": "wrong@example.com"},
        headers={"X-Kiosk-Session-ID": "rotating-session-new-bypass"},
    )
    assert locked.status_code == 429

    # Unrelated shared-location employee still matches cleanly with their own ID/session
    peer_ok = await client.post(
        "/api/v1/employees/match",
        json={"employee_id": "2098", "email": "peer.2098@example.com"},
        headers={"X-Kiosk-Session-ID": "shared-terminal-peer"},
    )
    assert peer_ok.status_code == 200

    # Valid match clears ip:spray; 9 consecutive failures across distinct IDs/sessions trigger 429
    for idx in range(8):
        spray_miss = await client.post(
            "/api/v1/employees/match",
            json={"employee_id": f"90{idx}", "email": "wrong@example.com"},
            headers={"X-Kiosk-Session-ID": f"spray-session-{idx}"},
        )
        assert spray_miss.status_code == 404

    spray_locked = await client.post(
        "/api/v1/employees/match",
        json={"employee_id": "908", "email": "wrong@example.com"},
        headers={"X-Kiosk-Session-ID": "spray-session-8"},
    )
    assert spray_locked.status_code == 429


@pytest.mark.asyncio
async def test_audit_2_production_cookie_delete_uses_matching_samesite(
    client, accounts
):
    original_env = settings.ENVIRONMENT
    try:
        settings.ENVIRONMENT = "production"
        out = await client.post(
            "/api/v1/auth/logout",
            headers={**accounts["tech"], "origin": "http://localhost:5173"},
        )
        assert out.status_code == 204
        set_cookie_header = out.headers.get("set-cookie", "").lower()
        assert "refresh_token=" in set_cookie_header
        assert "samesite=none" in set_cookie_header
        assert "secure" in set_cookie_header
    finally:
        settings.ENVIRONMENT = original_env


@pytest.mark.asyncio
async def test_audit_3_4_5_7_service_record_status_reclass_reopen_and_delegated_resl(
    client, accounts
):
    # Unassigned ticket cannot be modified by intern -> 403
    t_open = (
        await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "employee_id": "1042",
                "task_code": "NET-CFG",
                "subcategory_code": "NET-CFG-WIFI",
                "description": "Wi-Fi check before status transition",
            },
            headers=accounts["tech"],
        )
    ).json()
    assert t_open["parent_category_code"] == "NET-CFG"

    assert (
        await client.patch(
            f"/api/v1/tickets/{t_open['id']}/service-record",
            json={"diagnosis": "Intern edit attempt on unassigned ticket"},
            headers=accounts["intern"],
        )
    ).status_code == 403

    # Claim & reassign -> resolves parent_category_code + allows admin status reclassification & audits risk
    claimed = await client.patch(
        f"/api/v1/tickets/{t_open['id']}/claim", headers=accounts["tech"]
    )
    assert claimed.status_code == 200
    assert claimed.json()["parent_category_code"] == "NET-CFG"

    async with AsyncSessionLocal() as db:
        tech2 = await db.scalar(select(User).where(User.username == "tech2"))
    assigned = await client.patch(
        f"/api/v1/tickets/{t_open['id']}/assign",
        json={"technician_id": str(tech2.id)},
        headers=accounts["supervisor"],
    )
    assert assigned.status_code == 200
    assert assigned.json()["parent_category_code"] == "NET-CFG"

    status_reclass = await client.patch(
        f"/api/v1/tickets/{t_open['id']}/status",
        json={
            "status": "RESL",
            "mode": "SITE",
            "task_code": "NET-CFG",
            "subcategory_code": "NET-CFG-OUT",
        },
        headers=accounts["admin"],
    )
    assert status_reclass.status_code == 200, status_reclass.text
    assert status_reclass.json()["resolved_risk"] == "Critical"
    assert status_reclass.json()["parent_category_code"] == "NET-CFG"

    act = (
        await client.get(
            f"/api/v1/tickets/{t_open['id']}/activity", headers=accounts["supervisor"]
        )
    ).json()
    status_ev = next(i for i in act["items"] if i["event_type"] == "status_changed")
    assert status_ev["changes"]["resolved_risk"] == {"from": "High", "to": "Critical"}

    # Nonemployee without email: rejected without delegate, allowed with confirming delegate, and cleared on reopen
    async with AsyncSessionLocal() as db:
        emp = await db.scalar(select(Employee).where(Employee.employee_id == "1042"))

    req = (
        await client.post(
            "/api/v1/requesters/nonemployees",
            json={
                "full_name": "No-Email Guest",
                "email": None,
                "external_ref": f"G-{uuid.uuid4().hex[:4]}",
                "company_id": str(emp.company_id),
                "location_id": str(emp.location_id),
                "department_id": str(emp.department_id),
            },
            headers=accounts["tech"],
        )
    ).json()

    t_nonemp = (
        await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "requester_id": req["id"],
                "task_code": "PRN-TS",
                "description": "Email-less nonemployee hardware ticket",
            },
            headers=accounts["tech"],
        )
    ).json()["id"]
    await client.patch(f"/api/v1/tickets/{t_nonemp}/claim", headers=accounts["tech"])

    resl_blocked = await client.patch(
        f"/api/v1/tickets/{t_nonemp}/status",
        json={"status": "RESL", "mode": "REM"},
        headers=accounts["tech"],
    )
    assert resl_blocked.status_code == 409

    await client.post(
        f"/api/v1/tickets/{t_nonemp}/delegations",
        json={
            "delegate_employee_number": emp.employee_id,
            "can_track": True,
            "can_confirm": True,
        },
        headers=accounts["tech"],
    )
    resl_ok = await client.patch(
        f"/api/v1/tickets/{t_nonemp}/status",
        json={"status": "RESL", "mode": "REM"},
        headers=accounts["tech"],
    )
    assert resl_ok.status_code == 200
    assert resl_ok.json()["status"] == "RESL"

    match_res = await client.post(
        "/api/v1/employees/match",
        json={"employee_id": emp.employee_id, "email": emp.email},
        headers={"X-Kiosk-Session-ID": "delegate-confirm-session"},
    )
    assert match_res.status_code == 200
    confirm_res = await client.post(
        f"/api/v1/tickets/{t_nonemp}/confirm-closure",
        json={},
        headers={
            "X-Employee-Token": match_res.json()["match_token"],
            "X-Kiosk-Session-ID": "delegate-confirm-session",
        },
    )
    assert confirm_res.status_code == 200
    assert confirm_res.json()["confirmed_via_delegation_id"] is not None

    reopen_via_status = await client.patch(
        f"/api/v1/tickets/{t_nonemp}/status",
        json={"status": "PROG"},
        headers=accounts["tech"],
    )
    assert reopen_via_status.status_code == 200
    reopen_body = reopen_via_status.json()
    assert reopen_body["status"] == "PROG"
    assert reopen_body["confirmed_by_employee_id"] is None
    assert reopen_body["confirmed_by_name"] is None
    assert reopen_body["confirmed_via_delegation_id"] is None


@pytest.mark.asyncio
async def test_audit_6_concurrent_username_requests_resolve_distinct_names(
    client, accounts
):
    tag = uuid.uuid4().hex[:6]
    r1, r2 = await asyncio.gather(
        client.post(
            "/api/v1/account-requests",
            json={
                "request_type": "create",
                "full_name": f"Concurrent User {tag}",
                "email": f"c1.{tag}@example.com",
                "role": "it",
            },
            headers=accounts["admin"],
        ),
        client.post(
            "/api/v1/account-requests",
            json={
                "request_type": "create",
                "full_name": f"Concurrent User {tag}",
                "email": f"c2.{tag}@example.com",
                "role": "it",
            },
            headers=accounts["admin"],
        ),
    )
    assert r1.status_code == 201 and r2.status_code == 201
    assert r1.json()["username"] != r2.json()["username"]


@pytest.mark.asyncio
async def test_ep3_r1_status_reopen_scope_closed_at_and_prod_loopback_spray(
    client, accounts, monkeypatch
):
    # 1. Production loopback (Tailscale Funnel) must not lock out unrelated employees via ip:spray
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    for idx in range(10):
        miss = await client.post(
            "/api/v1/employees/match",
            json={"employee_id": f"88{idx}", "email": "wrong@example.com"},
            headers={"X-Kiosk-Session-ID": f"prod-loopback-{idx}"},
        )
        assert miss.status_code == 404

    ok = await client.post(
        "/api/v1/employees/match",
        json={"employee_id": "1042", "email": "maria.santos@example.com"},
        headers={"X-Kiosk-Session-ID": "prod-loopback-ok"},
    )
    assert ok.status_code == 200
    monkeypatch.setattr(settings, "ENVIRONMENT", "test")

    # 2. Non-owner IT and Supervisor cannot reopen via PATCH /status
    created = (
        await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "employee_id": "1042",
                "task_code": "PRN-TS",
                "description": "Closed ticket reopen boundary check",
            },
            headers=accounts["tech"],
        )
    ).json()
    tid = created["id"]
    await client.patch(f"/api/v1/tickets/{tid}/claim", headers=accounts["tech"])
    await client.patch(
        f"/api/v1/tickets/{tid}/status",
        json={"status": "RESL", "mode": "REM"},
        headers=accounts["tech"],
    )

    for forbidden_role in ("intern", "supervisor", "tech2"):
        res = await client.patch(
            f"/api/v1/tickets/{tid}/status",
            json={"status": "PROG"},
            headers=accounts[forbidden_role],
        )
        assert res.status_code == 403

    # 3. Commenting on a ticket closed >72h ago must not shift closed_at or bypass reopen limit
    old_closed = datetime.now(UTC) - timedelta(hours=80)
    async with AsyncSessionLocal() as db:
        ticket = await db.get(Ticket, uuid.UUID(tid))
        ticket.status = "CLSD"
        ticket.closed_at = old_closed
        ticket.user_confirmed_at = old_closed
        ticket.updated_at = old_closed
        await db.commit()

    comment_res = await client.post(
        f"/api/v1/tickets/{tid}/comments",
        json={"body": "Post-closure note", "is_internal": True},
        headers=accounts["tech"],
    )
    assert comment_res.status_code == 201

    detail = (
        await client.get(f"/api/v1/tickets/{tid}", headers=accounts["tech"])
    ).json()
    assert detail["closed_at"].startswith(old_closed.strftime("%Y-%m-%d"))

    reopen_late = await client.patch(
        f"/api/v1/tickets/{tid}/status",
        json={"status": "PROG"},
        headers=accounts["admin"],
    )
    assert reopen_late.status_code == 409
