import pytest

from app.core.security import issue_match_token


@pytest.mark.asyncio
async def test_d1_supervisor_reads_active_tickets_and_conversations(client, accounts):
    # 1. Create, claim, and post both public + internal comments as assigned tech
    created = await client.post(
        "/api/v1/tickets/quick-intake",
        json={
            "employee_id": "1042",
            "task_code": "PRN-TS",
            "description": "Supervisor conversation visibility test",
        },
        headers=accounts["tech"],
    )
    assert created.status_code == 201
    ticket_id = created.json()["id"]
    ticket_code = created.json()["ticket_code"]

    await client.patch(f"/api/v1/tickets/{ticket_id}/claim", headers=accounts["tech"])
    assert (
        await client.post(
            f"/api/v1/tickets/{ticket_id}/comments",
            json={"body": "Public status update", "is_internal": False},
            headers=accounts["tech"],
        )
    ).status_code == 201
    assert (
        await client.post(
            f"/api/v1/tickets/{ticket_id}/comments",
            json={"body": "Internal IT diagnostic note", "is_internal": True},
            headers=accounts["tech"],
        )
    ).status_code == 201

    # 2. Supervisor & Admin can list active tickets, read detail, and read full paginated conversation
    for role in ("supervisor", "admin"):
        q_res = await client.get("/api/v1/tickets", headers=accounts[role])
        assert q_res.status_code == 200
        assert any(t["id"] == ticket_id for t in q_res.json())

        d_res = await client.get(f"/api/v1/tickets/{ticket_id}", headers=accounts[role])
        assert d_res.status_code == 200

        c_res = await client.get(
            f"/api/v1/tickets/{ticket_id}/comments?order=asc&offset=0&limit=10",
            headers=accounts[role],
        )
        assert c_res.status_code == 200
        bodies = [c["body"] for c in c_res.json()]
        assert bodies == ["Public status update", "Internal IT diagnostic note"]

    # 3. Employee verification token sees ONLY public messages (internal boundary preserved)
    session_id = "d1-test-kiosk-session"
    match_token = issue_match_token("1042", session_id)
    verify = await client.post(
        f"/api/v1/tickets/{ticket_code}/verify-access",
        json={"match_token": match_token},
        headers={"X-Kiosk-Session-ID": session_id},
    )
    assert verify.status_code == 200
    emp_headers = {"X-Employee-Token": verify.json()["access_token"]}
    emp_comments = await client.get(
        f"/api/v1/tickets/{ticket_id}/comments", headers=emp_headers
    )
    assert emp_comments.status_code == 200
    assert [c["body"] for c in emp_comments.json()] == ["Public status update"]

    # 4. Unassigned intern without tickets:view is denied direct ticket & comment reads -> 403
    assert (
        await client.get(f"/api/v1/tickets/{ticket_id}", headers=accounts["intern"])
    ).status_code == 403
    assert (
        await client.get(
            f"/api/v1/tickets/{ticket_id}/comments", headers=accounts["intern"]
        )
    ).status_code == 403

    # 5. Supervisor has same comment parity as Admin: 403 on another tech's claimed ticket,
    #    201 on unassigned/self-claimed tickets
    assert (
        await client.post(
            f"/api/v1/tickets/{ticket_id}/comments",
            json={
                "body": "Supervisor attempt on tech-owned ticket",
                "is_internal": True,
            },
            headers=accounts["supervisor"],
        )
    ).status_code == 403
    unassigned = await client.post(
        "/api/v1/tickets/quick-intake",
        json={
            "employee_id": "1042",
            "task_code": "PRN-TS",
            "description": "Supervisor unassigned ticket comment test",
        },
        headers=accounts["supervisor"],
    )
    assert unassigned.status_code == 201
    assert (
        await client.post(
            f"/api/v1/tickets/{unassigned.json()['id']}/comments",
            json={"body": "Supervisor operational note", "is_internal": True},
            headers=accounts["supervisor"],
        )
    ).status_code == 201
