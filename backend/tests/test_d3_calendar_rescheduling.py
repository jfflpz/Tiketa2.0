from datetime import timedelta

import pytest

from app.db.session import AsyncSessionLocal
from app.models import Ticket
from app.services.tickets import local, now


@pytest.mark.asyncio
async def test_d3_calendar_visibility_own_moves_and_approval_races(client, accounts):
    today = local(now()).date()
    next_day = today + timedelta(days=1)
    later_day = today + timedelta(days=2)

    # 1. Tech creates & claims a ticket -> scheduled_date stays None (Needs Visit Date) until tech schedules it
    created = await client.post(
        "/api/v1/tickets/quick-intake",
        json={
            "employee_id": "1042",
            "task_code": "PRN-TS",
            "description": "Confidential description not exposed on calendar",
        },
        headers=accounts["tech"],
    )
    assert created.status_code == 201
    ticket_id = created.json()["id"]
    claimed = await client.patch(
        f"/api/v1/tickets/{ticket_id}/claim", headers=accounts["tech"]
    )
    assert claimed.status_code == 200
    assert claimed.json()["scheduled_date"] is None

    # Assigned tech explicitly sets initial planned visit date -> applied immediately without Supervisor approval
    init_sched = await client.post(
        f"/api/v1/calendar/assignments/{ticket_id}/reschedule",
        json={"proposed_date": str(today), "reason": "Scheduled site trip"},
        headers=accounts["tech"],
    )
    assert init_sched.status_code == 200, init_sched.text
    assert init_sched.json()["mode"] == "applied"
    assert init_sched.json()["scheduled_date"] == str(today)

    # 2. All roles (including intern) can view calendar without leaking description
    cal = await client.get(
        f"/api/v1/calendar?date_from={today}&date_to={later_day}",
        headers=accounts["intern"],
    )
    assert cal.status_code == 200, cal.text
    assert any(a["ticket_id"] == ticket_id for a in cal.json()["assignments"])
    assert "Confidential description" not in cal.text

    # Intern still cannot read full ticket detail directly -> 403
    assert (
        await client.get(f"/api/v1/tickets/{ticket_id}", headers=accounts["intern"])
    ).status_code == 403

    # 3. Another non-lead user (tech2) cannot reschedule tech's assignment -> 403
    assert (
        await client.post(
            f"/api/v1/calendar/assignments/{ticket_id}/reschedule",
            json={"proposed_date": str(next_day)},
            headers=accounts["tech2"],
        )
    ).status_code == 403

    # Supervisor/Admin CAN directly move an active scheduled ticket with optional reason -> mode="applied"
    move_day = today + timedelta(days=5)
    sup_move = await client.post(
        f"/api/v1/calendar/assignments/{ticket_id}/reschedule",
        json={"proposed_date": str(move_day), "reason": "Urgent branch coverage shift"},
        headers=accounts["supervisor"],
    )
    assert sup_move.status_code == 200, sup_move.text
    assert sup_move.json()["mode"] == "applied"
    assert sup_move.json()["scheduled_date"] == str(move_day)

    # Restore to today as Admin so subsequent owner-approval flow checks today -> next_day
    adm_move = await client.post(
        f"/api/v1/calendar/assignments/{ticket_id}/reschedule",
        json={"proposed_date": str(today)},
        headers=accounts["admin"],
    )
    assert adm_move.status_code == 200, adm_move.text
    assert adm_move.json()["mode"] == "applied"
    assert adm_move.json()["scheduled_date"] == str(today)

    # 4. Tech proposes reschedule -> pending, original date preserved
    prop = await client.post(
        f"/api/v1/calendar/assignments/{ticket_id}/reschedule",
        json={"proposed_date": str(next_day), "reason": "Waiting on parts"},
        headers=accounts["tech"],
    )
    assert prop.status_code == 200, prop.text
    assert prop.json()["mode"] == "pending"
    assert prop.json()["scheduled_date"] == str(today)
    req_id = prop.json()["request"]["id"]

    # Tech cannot approve own request -> 403
    assert (
        await client.post(
            f"/api/v1/calendar/reschedule-requests/{req_id}/decision",
            json={"decision": "approve"},
            headers=accounts["tech"],
        )
    ).status_code == 403

    # 5. Reject preserves original date; new request can then be approved
    rej = await client.post(
        f"/api/v1/calendar/reschedule-requests/{req_id}/decision",
        json={"decision": "reject", "note": "Keep today"},
        headers=accounts["supervisor"],
    )
    assert rej.status_code == 200
    assert rej.json()["status"] == "rejected"

    prop2 = await client.post(
        f"/api/v1/calendar/assignments/{ticket_id}/reschedule",
        json={"proposed_date": str(next_day), "reason": "Parts delayed"},
        headers=accounts["tech"],
    )
    req2_id = prop2.json()["request"]["id"]

    app = await client.post(
        f"/api/v1/calendar/reschedule-requests/{req2_id}/decision",
        json={"decision": "approve"},
        headers=accounts["supervisor"],
    )
    assert app.status_code == 200
    assert app.json()["status"] == "approved"

    # Retry / double decision is rejected -> 409
    assert (
        await client.post(
            f"/api/v1/calendar/reschedule-requests/{req2_id}/decision",
            json={"decision": "approve"},
            headers=accounts["admin"],
        )
    ).status_code == 409

    # Reload confirms new date persisted & B-C1 recorded rescheduled event
    detail = (
        await client.get(f"/api/v1/tickets/{ticket_id}", headers=accounts["tech"])
    ).json()
    assert detail["scheduled_date"] == str(next_day)
    act = (
        await client.get(
            f"/api/v1/tickets/{ticket_id}/activity", headers=accounts["tech"]
        )
    ).json()
    assert act["items"][0]["event_type"] == "rescheduled"

    # 6. Stale original_date check: if ticket schedule changed externally, approval returns 409
    prop3 = await client.post(
        f"/api/v1/calendar/assignments/{ticket_id}/reschedule",
        json={"proposed_date": str(later_day)},
        headers=accounts["tech"],
    )
    req3_id = prop3.json()["request"]["id"]
    async with AsyncSessionLocal() as db:
        t = await db.get(Ticket, ticket_id)
        t.scheduled_date = today
        await db.commit()
    assert (
        await client.post(
            f"/api/v1/calendar/reschedule-requests/{req3_id}/decision",
            json={"decision": "approve"},
            headers=accounts["supervisor"],
        )
    ).status_code == 409

    # 7. Undated work count is reported accurately
    async with AsyncSessionLocal() as db:
        t = await db.get(Ticket, ticket_id)
        t.scheduled_date = None
        await db.commit()
    cal_undated = await client.get(
        f"/api/v1/calendar?date_from={today}&date_to={later_day}&include_undated=true",
        headers=accounts["intern"],
    )
    assert cal_undated.status_code == 200
    assert cal_undated.json()["undated_count"] >= 1
    assert any(
        a["ticket_id"] == ticket_id and a["scheduled_date"] is None
        for a in cal_undated.json()["assignments"]
    )


@pytest.mark.asyncio
async def test_d3_branch_schedules_crud_and_permissions(client, accounts):
    from sqlalchemy import select

    from app.models import Location, User

    today = local(now()).date()
    visit_day = today + timedelta(days=3)
    moved_day = today + timedelta(days=5)

    async with AsyncSessionLocal() as db:
        tech_user = await db.scalar(select(User).where(User.role == "it").limit(1))
        loc = await db.scalar(select(Location).limit(1))
        assert tech_user is not None and loc is not None
        tech_id = str(tech_user.id)
        loc_id = str(loc.id)

    # 1. Non-lead IT cannot create standalone branch schedules -> 403
    forbidden = await client.post(
        "/api/v1/calendar/schedules",
        json={
            "technician_id": tech_id,
            "location_id": loc_id,
            "scheduled_date": str(visit_day),
            "visit_type": "PMS",
        },
        headers=accounts["tech"],
    )
    assert forbidden.status_code == 403

    # 2. Admin creates a branch schedule for the technician -> 201
    created = await client.post(
        "/api/v1/calendar/schedules",
        json={
            "technician_id": tech_id,
            "location_id": loc_id,
            "scheduled_date": str(visit_day),
            "visit_type": "Branch PMS",
            "notes": "Inspect counter POS & printer",
        },
        headers=accounts["admin"],
    )
    assert created.status_code == 201, created.text
    sched = created.json()
    sched_id = sched["id"]
    assert sched["status"] == "scheduled"
    assert sched["scheduled_date"] == str(visit_day)
    assert sched["ticket_id"] is not None
    assert sched["ticket_code"] is not None

    # Linked workbench ticket exists, is PROG, assigned to tech, and scheduled on visit_day
    linked_ticket = await client.get(
        f"/api/v1/tickets/{sched['ticket_id']}",
        headers=accounts["tech"],
    )
    assert linked_ticket.status_code == 200
    lt_data = linked_ticket.json()
    assert lt_data["status"] == "PROG"
    assert lt_data["assigned_tech_id"] == tech_id
    assert lt_data["scheduled_date"] == str(visit_day)
    assert lt_data["claimed_at"] is not None
    assert lt_data["closed_at"] is None

    # 3. Appears in GET /calendar for any staff role (including closed historical tickets)
    async with AsyncSessionLocal() as db:
        t = await db.get(Ticket, sched["ticket_id"])
        # Mark a separate clone or verify CLSD ticket appears in history
        closed_ts = now()
        closed_ticket = Ticket(
            ticket_code="T-9999-0001",
            company_id=t.company_id,
            location_id=t.location_id,
            department_id=t.department_id,
            requester_name="History Check",
            task_code=t.task_code,
            description_enc=t.description_enc,
            mode="SITE",
            date_started=today,
            date_finished=today,
            started_at=closed_ts,
            resolved_at=closed_ts,
            duration=1,
            month=t.month,
            status="CLSD",
            assigned_tech_id=tech_user.id,
        )
        db.add(closed_ticket)
        await db.commit()
        closed_id = str(closed_ticket.id)

    cal = await client.get(
        f"/api/v1/calendar?date_from={today}&date_to={moved_day}",
        headers=accounts["intern"],
    )
    assert cal.status_code == 200
    assert any(s["id"] == sched_id for s in cal.json()["schedules"])
    assert any(
        a["ticket_id"] == closed_id
        and a["status"] == "CLSD"
        and a["scheduled_date"] == str(today)
        for a in cal.json()["assignments"]
    )
    closed_detail = await client.get(
        f"/api/v1/tickets/{closed_id}",
        headers=accounts["tech"],
    )
    assert closed_detail.status_code == 200
    assert closed_detail.json()["closed_at"] is not None

    # 4. Assigned technician cannot reassign branch/date -> 403, but can mark completed
    assert (
        await client.patch(
            f"/api/v1/calendar/schedules/{sched_id}",
            json={"scheduled_date": str(moved_day)},
            headers=accounts["tech"],
        )
    ).status_code == 403

    completed = await client.patch(
        f"/api/v1/calendar/schedules/{sched_id}",
        json={"status": "completed", "notes": "Done with printer cleanup"},
        headers=accounts["tech"],
    )
    assert completed.status_code == 200
    assert completed.json()["status"] == "completed"

    # 5. Supervisor moves date & reopens (syncs linked ticket scheduled_date), then Admin deletes
    moved = await client.patch(
        f"/api/v1/calendar/schedules/{sched_id}",
        json={"scheduled_date": str(moved_day), "status": "scheduled"},
        headers=accounts["supervisor"],
    )
    assert moved.status_code == 200
    assert moved.json()["scheduled_date"] == str(moved_day)
    synced_ticket = await client.get(
        f"/api/v1/tickets/{sched['ticket_id']}",
        headers=accounts["tech"],
    )
    assert synced_ticket.status_code == 200
    assert synced_ticket.json()["scheduled_date"] == str(moved_day)

    deleted = await client.delete(
        f"/api/v1/calendar/schedules/{sched_id}",
        headers=accounts["admin"],
    )
    assert deleted.status_code == 200
    assert deleted.json()["ok"] is True
