import pytest


@pytest.mark.asyncio
async def test_c1_ticket_activity_atomic_paginated_and_safe(client, accounts):
    # 1. Create ticket via quick-intake
    create = await client.post(
        "/api/v1/tickets/quick-intake",
        json={
            "employee_id": "1042",
            "task_code": "PRN-TS",
            "description": "Printer paper jam on booth 2",
        },
        headers=accounts["tech"],
    )
    assert create.status_code == 201, create.text
    ticket_id = create.json()["id"]

    # 2. Claim ticket
    claim_res = await client.patch(
        f"/api/v1/tickets/{ticket_id}/claim", headers=accounts["tech"]
    )
    assert claim_res.status_code == 200

    # 3. Failed service-record write (invalid task_code) must leave NO event
    bad = await client.patch(
        f"/api/v1/tickets/{ticket_id}/service-record",
        json={"task_code": "DOES-NOT-EXIST"},
        headers=accounts["tech"],
    )
    assert bad.status_code == 422

    # 4. Valid service-record update + resolve
    upd = await client.patch(
        f"/api/v1/tickets/{ticket_id}/service-record",
        json={
            "diagnosis": "Secret repair detail",
            "resolution_notes": "Replaced roller",
        },
        headers=accounts["tech"],
    )
    assert upd.status_code == 200

    resl = await client.patch(
        f"/api/v1/tickets/{ticket_id}/status",
        json={"status": "RESL", "mode": "SITE"},
        headers=accounts["tech"],
    )
    assert resl.status_code == 200

    # 5. Unauthorized read by intern (unassigned) is rejected -> 403
    assert (
        await client.get(
            f"/api/v1/tickets/{ticket_id}/activity", headers=accounts["intern"]
        )
    ).status_code == 403

    # 6. History is immutable (no POST/PATCH/DELETE allowed)
    assert (
        await client.post(
            f"/api/v1/tickets/{ticket_id}/activity",
            json={"event_type": "fake"},
            headers=accounts["admin"],
        )
    ).status_code == 405

    # 7. Authorized paginated read returns 4 events without leaking raw diagnosis/tokens
    page1 = await client.get(
        f"/api/v1/tickets/{ticket_id}/activity?offset=0&limit=2",
        headers=accounts["supervisor"],
    )
    assert page1.status_code == 200, page1.text
    body1 = page1.json()
    assert body1["total"] == 4
    assert len(body1["items"]) == 2

    page2 = await client.get(
        f"/api/v1/tickets/{ticket_id}/activity?offset=2&limit=2",
        headers=accounts["supervisor"],
    )
    assert page2.status_code == 200
    all_items = body1["items"] + page2.json()["items"]
    assert [i["event_type"] for i in all_items] == [
        "status_changed",
        "service_record_updated",
        "claimed",
        "created",
    ]
    serialized = str(all_items)
    assert "Secret repair detail" not in serialized
    assert "closure_token" not in serialized
