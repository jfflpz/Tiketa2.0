import asyncio
from datetime import timedelta

import pytest
from sqlalchemy import select

from app.core.security import issue_match_token
from app.db.session import AsyncSessionLocal
from app.models import Employee, TicketDelegation
from app.services.tickets import close_expired_resolved_tickets, now


async def _seed_employees():
    async with AsyncSessionLocal() as db:
        base = await db.scalar(select(Employee).where(Employee.employee_id == "1042"))
        created = []
        for emp_num, name, email in (
            ("2091", "Focal Delegate", "focal.2091@example.com"),
            ("2092", "Unrelated Emp", "unrelated.2092@example.com"),
        ):
            existing = await db.scalar(
                select(Employee).where(Employee.employee_id == emp_num)
            )
            if not existing:
                existing = Employee(
                    employee_id=emp_num,
                    full_name=name,
                    email=email,
                    company_id=base.company_id,
                    location_id=base.location_id,
                    department_id=base.department_id,
                    is_active=True,
                )
                db.add(existing)
                await db.flush()
            created.append(existing)
        await db.commit()
        return base, created[0], created[1]


@pytest.mark.asyncio
async def test_e2_scoped_tracking_delegation_revocation_expiry_and_guards(
    client, accounts
):
    owner, delegate_emp, unrelated_emp = await _seed_employees()

    # Nonemployee requester + focal reporter: submitting on someone's behalf MUST NOT grant blanket access
    req_res = await client.post(
        "/api/v1/requesters/nonemployees",
        json={
            "full_name": "Guest Vendor",
            "email": "guest.vendor@example.com",
            "external_ref": "VND-E2",
            "company_id": str(owner.company_id),
            "location_id": str(owner.location_id),
            "department_id": str(owner.department_id),
        },
        headers=accounts["tech"],
    )
    assert req_res.status_code == 201
    requester = req_res.json()

    t_res = await client.post(
        "/api/v1/tickets/quick-intake",
        json={
            "requester_id": requester["id"],
            "actual_requester_employee_id": None,
            "task_code": "PRN-TS",
            "description": "Delegated tracking and confirmation test",
        },
        headers=accounts["tech"],
    )
    assert t_res.status_code == 201
    ticket_id = t_res.json()["id"]
    ticket_code = t_res.json()["ticket_code"]

    await client.patch(f"/api/v1/tickets/{ticket_id}/claim", headers=accounts["tech"])
    await client.patch(
        f"/api/v1/tickets/{ticket_id}/status",
        json={"status": "RESL", "mode": "SITE"},
        headers=accounts["tech"],
    )

    # 1. Guessed code & name/employee_id alone without verification never authenticate
    assert (
        await client.post(
            "/api/v1/tickets/T-9999-9999/verify-access",
            json={"employee_id": delegate_emp.employee_id},
        )
    ).status_code == 404
    assert (
        await client.post(
            f"/api/v1/tickets/{ticket_code}/verify-access",
            json={"employee_id": delegate_emp.employee_id},
        )
    ).status_code == 401
    assert (
        await client.post(
            f"/api/v1/tickets/{ticket_id}/confirm-closure",
            json={"token": "guessed-closure-token-value"},
        )
    ).status_code == 400

    # 2. Unrelated verified employee cannot verify, track, comment, or confirm -> 403
    unrel_session = "e2-unrel-session"
    unrel_match = issue_match_token(unrelated_emp.employee_id, unrel_session)
    assert (
        await client.post(
            f"/api/v1/tickets/{ticket_code}/verify-access",
            json={"match_token": unrel_match},
            headers={"X-Kiosk-Session-ID": unrel_session},
        )
    ).status_code == 403
    my_unrel = await client.get(
        "/api/v1/tickets/my-tickets",
        headers={"X-Match-Token": unrel_match, "X-Kiosk-Session-ID": unrel_session},
    )
    assert my_unrel.status_code == 200
    assert all(t["id"] != ticket_id for t in my_unrel.json())
    assert (
        await client.post(
            f"/api/v1/tickets/{ticket_id}/delegations",
            json={"delegate_employee_number": delegate_emp.employee_id},
            headers={"X-Match-Token": unrel_match, "X-Kiosk-Session-ID": unrel_session},
        )
    ).status_code == 403

    # 3. Grant track-only delegation -> delegate can track & comment, CANNOT confirm (403)
    del_session = "e2-del-session"
    del_match = issue_match_token(delegate_emp.employee_id, del_session)

    grant1 = await client.post(
        f"/api/v1/tickets/{ticket_id}/delegations",
        json={
            "delegate_employee_number": delegate_emp.employee_id,
            "can_track": True,
            "can_confirm": False,
        },
        headers=accounts["tech"],
    )
    assert grant1.status_code == 201
    del1_id = grant1.json()["id"]

    my_del = await client.get(
        "/api/v1/tickets/my-tickets",
        headers={"X-Match-Token": del_match, "X-Kiosk-Session-ID": del_session},
    )
    assert my_del.status_code == 200
    assert any(t["id"] == ticket_id for t in my_del.json())

    verify1 = await client.post(
        f"/api/v1/tickets/{ticket_code}/verify-access",
        json={"match_token": del_match},
        headers={"X-Kiosk-Session-ID": del_session},
    )
    assert verify1.status_code == 200
    assert verify1.json()["can_close"] is False
    del1_access_token = verify1.json()["access_token"]

    comment_res = await client.post(
        f"/api/v1/tickets/{ticket_id}/comments",
        json={"body": "Checking repair status on vendor behalf", "is_internal": True},
        headers={"Authorization": f"Bearer {del1_access_token}"},
    )
    assert comment_res.status_code == 201
    assert comment_res.json()["author_role"] == "delegate"
    assert comment_res.json()["is_internal"] is False

    # Track-only delegate cannot confirm -> 403
    assert (
        await client.post(
            f"/api/v1/tickets/{ticket_id}/confirm-closure",
            json={"remarks": "Unauthorized confirmation attempt"},
            headers={"X-Match-Token": del_match, "X-Kiosk-Session-ID": del_session},
        )
    ).status_code == 403

    # 4. Revoking immediately invalidates even already-issued access_token
    rev1 = await client.delete(
        f"/api/v1/tickets/{ticket_id}/delegations/{del1_id}",
        headers=accounts["tech"],
    )
    assert rev1.status_code == 200
    assert rev1.json()["revoked_at"] is not None

    assert (
        await client.get(
            f"/api/v1/tickets/{ticket_id}/comments",
            headers={"Authorization": f"Bearer {del1_access_token}"},
        )
    ).status_code == 403
    assert (
        await client.post(
            f"/api/v1/tickets/{ticket_code}/verify-access",
            json={"match_token": del_match},
            headers={"X-Kiosk-Session-ID": del_session},
        )
    ).status_code == 403

    # 5. Expired delegation is rejected -> 403
    grant2 = await client.post(
        f"/api/v1/tickets/{ticket_id}/delegations",
        json={
            "delegate_employee_number": delegate_emp.employee_id,
            "can_track": True,
            "can_confirm": True,
            "expires_at": (now() + timedelta(hours=1)).isoformat(),
        },
        headers=accounts["admin"],
    )
    assert grant2.status_code == 201
    del2_id = grant2.json()["id"]
    async with AsyncSessionLocal() as db:
        d2 = await db.get(TicketDelegation, del2_id)
        d2.expires_at = now() - timedelta(minutes=1)
        await db.commit()

    assert (
        await client.post(
            f"/api/v1/tickets/{ticket_id}/confirm-closure",
            json={"remarks": "Expired delegation"},
            headers={"X-Match-Token": del_match, "X-Kiosk-Session-ID": del_session},
        )
    ).status_code == 403

    # 6. Fresh confirming delegation succeeds and attributes BOTH actor & represented requester
    grant3 = await client.post(
        f"/api/v1/tickets/{ticket_id}/delegations",
        json={
            "delegate_employee_number": delegate_emp.employee_id,
            "can_track": True,
            "can_confirm": True,
        },
        headers=accounts["admin"],
    )
    assert grant3.status_code == 201
    del3_id = grant3.json()["id"]

    verify3 = await client.post(
        f"/api/v1/tickets/{ticket_code}/verify-access",
        json={"match_token": del_match},
        headers={"X-Kiosk-Session-ID": del_session},
    )
    assert verify3.status_code == 200
    assert verify3.json()["can_close"] is True
    del3_access = verify3.json()["access_token"]

    conf_res = await client.post(
        f"/api/v1/tickets/{ticket_id}/confirm-closure",
        json={"remarks": "Confirmed by focal delegate"},
        headers={"Authorization": f"Bearer {del3_access}"},
    )
    assert conf_res.status_code == 200
    data = conf_res.json()
    assert data["status"] == "CLSD"
    assert data["closure_reason"] == "requester_confirmed"
    assert data["requester_id"] == requester["id"]
    assert data["requester_name"] == requester["full_name"]
    assert data["confirmed_by_employee_id"] == str(delegate_emp.id)
    assert data["confirmed_by_name"] == delegate_emp.full_name
    assert data["confirmed_via_delegation_id"] == del3_id

    act = (
        await client.get(
            f"/api/v1/tickets/{ticket_id}/activity", headers=accounts["supervisor"]
        )
    ).json()
    conf_event = next(i for i in act["items"] if i["event_type"] == "closure_confirmed")
    assert conf_event["actor_name"] == delegate_emp.full_name
    assert conf_event["actor_role"] == "delegate"
    assert conf_event["changes"]["confirmed_by"] == delegate_emp.full_name
    assert conf_event["changes"]["represented_requester"] == requester["full_name"]
    assert conf_event["changes"]["delegation_id"] == del3_id


@pytest.mark.asyncio
async def test_e2_confirmation_race_and_auto_closure(client, accounts):
    owner, delegate_emp, _ = await _seed_employees()

    # Ticket A: concurrent confirmation race
    ta = (
        await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "employee_id": owner.employee_id,
                "task_code": "PRN-TS",
                "description": "Concurrent confirmation race",
            },
            headers=accounts["tech"],
        )
    ).json()["id"]
    await client.patch(f"/api/v1/tickets/{ta}/claim", headers=accounts["tech"])
    await client.patch(
        f"/api/v1/tickets/{ta}/status",
        json={"status": "RESL", "mode": "REM"},
        headers=accounts["tech"],
    )
    assert (
        await client.post(
            f"/api/v1/tickets/{ta}/delegations",
            json={
                "delegate_employee_number": delegate_emp.employee_id,
                "can_track": True,
                "can_confirm": True,
            },
            headers=accounts["tech"],
        )
    ).status_code == 201

    race_session = "e2-race"
    race_match = issue_match_token(delegate_emp.employee_id, race_session)
    r1, r2 = await asyncio.gather(
        client.post(
            f"/api/v1/tickets/{ta}/confirm-closure",
            json={"remarks": "Race 1"},
            headers={"X-Match-Token": race_match, "X-Kiosk-Session-ID": race_session},
        ),
        client.post(
            f"/api/v1/tickets/{ta}/confirm-closure",
            json={"remarks": "Race 2"},
            headers={"X-Match-Token": race_match, "X-Kiosk-Session-ID": race_session},
        ),
    )
    assert sorted([r1.status_code, r2.status_code]) == [200, 400]

    # Ticket B: auto-closure prevents subsequent delegated confirmation
    tb = (
        await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "employee_id": owner.employee_id,
                "task_code": "PRN-TS",
                "description": "Auto-closure before confirmation",
            },
            headers=accounts["tech"],
        )
    ).json()["id"]
    await client.patch(f"/api/v1/tickets/{tb}/claim", headers=accounts["tech"])
    await client.patch(
        f"/api/v1/tickets/{tb}/status",
        json={"status": "RESL", "mode": "REM"},
        headers=accounts["tech"],
    )
    assert (
        await client.post(
            f"/api/v1/tickets/{tb}/delegations",
            json={
                "delegate_employee_number": delegate_emp.employee_id,
                "can_track": True,
                "can_confirm": True,
            },
            headers=accounts["tech"],
        )
    ).status_code == 201

    async with AsyncSessionLocal() as db:
        closed_count = await close_expired_resolved_tickets(
            db, now() + timedelta(hours=1, minutes=1)
        )
        assert closed_count >= 1

    late_confirm = await client.post(
        f"/api/v1/tickets/{tb}/confirm-closure",
        json={"remarks": "Late delegate confirmation"},
        headers={"X-Match-Token": race_match, "X-Kiosk-Session-ID": race_session},
    )
    assert late_confirm.status_code == 400

    detail_b = (
        await client.get(f"/api/v1/tickets/{tb}", headers=accounts["tech"])
    ).json()
    assert detail_b["closure_reason"] == "auto_closed_1h"
    assert detail_b["confirmed_by_employee_id"] is None
