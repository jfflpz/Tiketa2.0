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

    # 1. Tech creates & claims a ticket -> scheduled_date defaults to Manila today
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
    await client.patch(f"/api/v1/tickets/{ticket_id}/claim", headers=accounts["tech"])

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

    # 3. Another user (even Admin) cannot reschedule tech's assignment -> 403
    assert (
        await client.post(
            f"/api/v1/calendar/assignments/{ticket_id}/reschedule",
            json={"proposed_date": str(next_day)},
            headers=accounts["admin"],
        )
    ).status_code == 403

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
