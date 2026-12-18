from datetime import timedelta

import pytest
from sqlalchemy import select

from app.core.security import issue_match_token
from app.db.session import AsyncSessionLocal
from app.models import Employee, User
from app.services.tickets import local, now


@pytest.mark.asyncio
async def test_delegation_supports_recorded_nonemployee_by_external_ref(
    client, accounts
):
    async with AsyncSessionLocal() as db:
        owner = await db.scalar(select(Employee).where(Employee.employee_id == "1042"))

    # Create non-employee requester who will act as a delegate
    ne_res = await client.post(
        "/api/v1/requesters/nonemployees",
        json={
            "full_name": "Partner Liaison",
            "email": "liaison@partner.example.com",
            "external_ref": "NE-8801",
            "company_id": str(owner.company_id),
            "location_id": str(owner.location_id),
            "department_id": str(owner.department_id),
        },
        headers=accounts["tech"],
    )
    assert ne_res.status_code == 201
    ne_id = ne_res.json()["id"]

    # Create ticket for owner employee 1042
    t_res = await client.post(
        "/api/v1/tickets/quick-intake",
        json={
            "employee_id": "1042",
            "task_code": "PRN-TS",
            "mode": "SITE",
            "description": "Office printer paper feed error",
        },
        headers=accounts["tech"],
    )
    assert t_res.status_code == 201
    ticket = t_res.json()
    ticket_id = ticket["id"]
    ticket_code = ticket["ticket_code"]

    # Grant delegation to NE-8801 via external_ref
    del_res = await client.post(
        f"/api/v1/tickets/{ticket_id}/delegations",
        json={
            "delegate_external_ref": "NE-8801",
            "can_track": True,
            "can_confirm": True,
        },
        headers=accounts["tech"],
    )
    assert del_res.status_code == 201, del_res.text
    d_out = del_res.json()
    assert d_out["delegate_type"] == "nonemployee"
    assert d_out["delegate_requester_id"] == ne_id
    assert d_out["delegate_external_ref"] == "NE-8801"
    assert d_out["delegate_name"] == "Liaison, Partner"

    # Listed in delegations endpoint
    list_res = await client.get(
        f"/api/v1/tickets/{ticket_id}/delegations",
        headers=accounts["tech"],
    )
    assert list_res.status_code == 200
    assert any(row["delegate_external_ref"] == "NE-8801" for row in list_res.json())

    # Delegated ticket is excluded from My Tickets (strictly own tickets under name), while verify-access succeeds
    session_id = "ne-del-sess-1"
    ne_token = issue_match_token("NE-8801", session_id=session_id)
    my_res = await client.get(
        "/api/v1/tickets/my-tickets",
        headers={
            "Authorization": f"Bearer {ne_token}",
            "X-Kiosk-Session-ID": session_id,
        },
    )
    assert my_res.status_code == 200
    assert all(t["id"] != ticket_id for t in my_res.json())

    # Resolve ticket then confirm closure as non-employee delegate
    assert (
        await client.patch(
            f"/api/v1/tickets/{ticket_id}/claim",
            headers=accounts["tech"],
        )
    ).status_code == 200
    assert (
        await client.patch(
            f"/api/v1/tickets/{ticket_id}/status",
            json={"status": "RESL", "mode": "SITE", "task_code": "PRN-TS"},
            headers=accounts["tech"],
        )
    ).status_code == 200

    verify_res = await client.post(
        "/api/v1/tickets/verify-access",
        json={"ticket_code": ticket_code, "match_token": ne_token},
        headers={"X-Kiosk-Session-ID": session_id},
    )
    assert verify_res.status_code == 200
    v_data = verify_res.json()
    assert v_data["can_close"] is True

    confirm_res = await client.post(
        f"/api/v1/tickets/{ticket_id}/confirm-closure",
        json={"remarks": "Confirmed by vendor liaison"},
        headers={
            "Authorization": f"Bearer {v_data['access_token']}",
            "X-Kiosk-Session-ID": session_id,
        },
    )
    assert confirm_res.status_code == 200
    c_ticket = confirm_res.json()
    assert c_ticket["status"] == "CLSD"
    assert c_ticket["confirmed_by_name"] == "Liaison, Partner"


@pytest.mark.asyncio
async def test_past_job_log_accepts_all_optional_fields_and_service_record_edits_later(
    client, accounts
):
    async with AsyncSessionLocal() as db:
        sup = await db.scalar(select(User).where(User.username == "supervisor"))
        tech = await db.scalar(select(User).where(User.username == "tech"))
        tech2 = await db.scalar(select(User).where(User.username == "tech2"))

    # Supervisor creates valid CLSD placeholder past job log directly
    res = await client.post(
        "/api/v1/tickets/past-job",
        json={},
        headers=accounts["supervisor"],
    )
    assert res.status_code == 201, res.text
    created = res.json()
    assert created["status"] == "CLSD"
    assert created["requester_name"] == "Unspecified"
    assert created["mode"] == "SITE"
    assert created["assigned_tech_id"] == str(sup.id)
    assert float(created["duration"]) == 0.0

    # Non-lead technician cannot edit closed (CLSD) job logs
    assert (
        await client.patch(
            f"/api/v1/tickets/{created['id']}/service-record",
            json={"description": "Unauthorized edit on CLSD"},
            headers=accounts["tech"],
        )
    ).status_code == 403

    # Supervisor can fill/edit mode, description, assigned_tech_id, and start/finish dates/times later
    patch_res = await client.patch(
        f"/api/v1/tickets/{created['id']}/service-record",
        json={
            "mode": "REM",
            "description": "Completed remote printer driver install",
            "resolution_notes": "Verified test print",
            "assigned_tech_id": str(sup.id),
            "date_started": "2026-12-10",
            "time_started": "10:00:00",
            "date_finished": "2026-12-10",
            "time_finished": "10:45:30",
        },
        headers=accounts["supervisor"],
    )
    assert patch_res.status_code == 200, patch_res.text
    updated = patch_res.json()
    assert updated["mode"] == "REM"
    assert updated["description"] == "Completed remote printer driver install"
    assert updated["resolution_notes"] == "Verified test print"
    assert updated["assigned_tech_id"] == str(sup.id)
    assert updated["date_started"] == "2026-12-10"
    assert updated["date_finished"] == "2026-12-10"
    assert updated["active_labor_seconds"] == 2730
    assert float(updated["duration"]) == pytest.approx(2730 / 3600, abs=0.001)

    # Active labor duration can be overridden independently without overwriting elapsed time
    labor_res = await client.patch(
        f"/api/v1/tickets/{created['id']}/service-record",
        json={"active_labor_seconds": 900},
        headers=accounts["supervisor"],
    )
    assert labor_res.status_code == 200, labor_res.text
    labor_updated = labor_res.json()
    assert labor_updated["active_labor_seconds"] == 900
    assert labor_updated["elapsed_minutes"] == pytest.approx(45.5, abs=0.01)
    assert float(labor_updated["duration"]) == pytest.approx(0.25, abs=0.001)

    # Future start/finish dates and active labor > elapsed time are rejected with 422
    future_day = str(local(now()).date() + timedelta(days=2))
    fut_start = await client.patch(
        f"/api/v1/tickets/{created['id']}/service-record",
        json={"date_started": future_day},
        headers=accounts["supervisor"],
    )
    assert fut_start.status_code == 422

    fut_finish = await client.patch(
        f"/api/v1/tickets/{created['id']}/service-record",
        json={"date_finished": future_day},
        headers=accounts["supervisor"],
    )
    assert fut_finish.status_code == 422

    over_labor = await client.patch(
        f"/api/v1/tickets/{created['id']}/service-record",
        json={"active_labor_seconds": 3600},
        headers=accounts["supervisor"],
    )
    assert over_labor.status_code == 422

    # Active ticket: assigned tech cannot edit timestamps/labor, CAN add co-worker, CANNOT remove co-worker
    active_res = await client.post(
        "/api/v1/tickets/quick-intake",
        json={
            "employee_id": "1042",
            "task_code": "PRN-TS",
            "mode": "SITE",
            "description": "Co-worker test ticket",
        },
        headers=accounts["tech"],
    )
    assert active_res.status_code == 201
    active_id = active_res.json()["id"]
    assert (
        await client.patch(
            f"/api/v1/tickets/{active_id}/claim", headers=accounts["tech"]
        )
    ).status_code == 200

    assert (
        await client.patch(
            f"/api/v1/tickets/{active_id}/service-record",
            json={"date_started": "2026-12-10"},
            headers=accounts["tech"],
        )
    ).status_code == 403

    add_collab = await client.patch(
        f"/api/v1/tickets/{active_id}/service-record",
        json={"collaborator_ids": [str(tech2.id)]},
        headers=accounts["tech"],
    )
    assert add_collab.status_code == 200, add_collab.text
    assert set(add_collab.json()["collaborator_ids"]) == {str(tech.id), str(tech2.id)}

    # Non-lead cannot remove an existing co-worker
    assert (
        await client.patch(
            f"/api/v1/tickets/{active_id}/service-record",
            json={"collaborator_ids": []},
            headers=accounts["tech"],
        )
    ).status_code == 403

    # Supervisor can remove co-worker
    rem_collab = await client.patch(
        f"/api/v1/tickets/{active_id}/service-record",
        json={"collaborator_ids": []},
        headers=accounts["supervisor"],
    )
    assert rem_collab.status_code == 200
    assert rem_collab.json()["collaborator_ids"] == [str(tech.id)]
