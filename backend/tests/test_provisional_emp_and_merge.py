from datetime import UTC, date, datetime
from decimal import Decimal

import pytest
from sqlalchemy import select

from app.core.security import encrypt, hash_password
from app.db.session import AsyncSessionLocal
from app.models import (
    Asset,
    Company,
    Department,
    Employee,
    Location,
    Requester,
    Ticket,
    TicketEvent,
    User,
)


@pytest.mark.asyncio
async def test_employee_profile_without_declared_id_flow(client, accounts):
    async with AsyncSessionLocal() as db:
        emp = await db.scalar(select(Employee).where(Employee.employee_id == "1042"))
        assert emp is not None
        company_id, loc_id, dept_id = (
            str(emp.company_id),
            str(emp.location_id),
            str(emp.department_id),
        )

    # Validation guard: cannot mix is_id_pending=True with employee_id or omit ID when False
    bad1 = await client.post(
        "/api/v1/employee-requests",
        json={
            "is_id_pending": True,
            "employee_id": "5555",
            "full_name": "Elena Bautista",
            "company_id": company_id,
            "location_id": loc_id,
            "department_id": dept_id,
        },
        headers=accounts["tech"],
    )
    assert bad1.status_code == 422

    bad2 = await client.post(
        "/api/v1/employee-requests",
        json={
            "is_id_pending": False,
            "full_name": "Elena Bautista",
            "company_id": company_id,
            "location_id": loc_id,
            "department_id": dept_id,
        },
        headers=accounts["tech"],
    )
    assert bad2.status_code == 422

    # IT Support submits pending-ID proposal -> enters validation queue
    prop = await client.post(
        "/api/v1/employee-requests",
        json={
            "is_id_pending": True,
            "full_name": "Elena Bautista",
            "email": "elena.pending@fivestarbus.com",
            "company_id": company_id,
            "location_id": loc_id,
            "department_id": dept_id,
        },
        headers=accounts["tech"],
    )
    assert prop.status_code == 201, prop.text
    prop_data = prop.json()
    assert prop_data["status"] == "pending"
    assert prop_data["is_id_pending"] is True
    assert prop_data["employee_id"] is None

    # Supervisor approves -> creates provisional NE-xxxx requester with is_id_pending=True
    app_res = await client.post(
        f"/api/v1/employee-requests/{prop_data['id']}/approve",
        headers=accounts["supervisor"],
    )
    assert app_res.status_code == 200, app_res.text
    app_data = app_res.json()
    assert app_data["status"] == "approved"
    assert app_data["approved_requester_id"] is not None

    async with AsyncSessionLocal() as db:
        req = await db.get(Requester, app_data["approved_requester_id"])
        assert req is not None
        assert req.requester_type == "nonemployee"
        assert req.is_id_pending is True
        assert (req.external_ref or "").startswith("NE-")

    # Duplicate check detects partial name / initials and ignores generic placeholders
    dup_res = await client.get(
        "/api/v1/directory/duplicate-check",
        params={"full_name": "Bautista, E.", "location_id": loc_id},
        headers=accounts["tech"],
    )
    assert dup_res.status_code == 200
    matches = dup_res.json()
    assert any(
        m["full_name"] == "Bautista, Elena" and m["is_id_pending"] is True
        for m in matches
    )

    placeholder_res = await client.get(
        "/api/v1/directory/duplicate-check",
        params={"full_name": "Cashier"},
        headers=accounts["tech"],
    )
    assert placeholder_res.status_code == 200
    assert placeholder_res.json() == []

    # Supervisor promotes provisional NE-xxxx to official numeric HR Employee ID
    prom = await client.post(
        f"/api/v1/admin/requesters/{app_data['approved_requester_id']}/promote",
        json={"employee_id": "8842"},
        headers=accounts["supervisor"],
    )
    assert prom.status_code == 200, prom.text
    assert prom.json()["employee_id_number"] == "8842"
    assert prom.json()["requester"]["requester_type"] == "employee"
    assert prom.json()["requester"]["is_id_pending"] is False


@pytest.mark.asyncio
async def test_auto_create_unlinked_and_transactional_merge(client, accounts):
    async with AsyncSessionLocal() as db:
        comp = await db.scalar(select(Company).limit(1))
        loc = await db.scalar(select(Location).limit(1))
        dept = await db.scalar(select(Department).limit(1))
        assert comp and loc and dept

        tech_user = await db.scalar(select(User).where(User.role == "it"))
        if not tech_user:
            tech_user = User(
                username="merge_test_tech",
                email="merge_test_tech@fivestarbus.com",
                full_name="Merge Test Tech",
                role="it",
                password_hash=hash_password("TestPass123456"),
                is_active=True,
            )
            db.add(tech_user)
            await db.flush()

        # Seed unlinked historical tickets: 2x 'John Doe', 1x 'Doe, John', 1x 'John', 1x 'Cashier'
        for idx, req_name in enumerate(
            ["John Doe", "John Doe", "Doe, John", "John", "Cashier"], start=1
        ):
            t = Ticket(
                ticket_code=f"T-2612-900{idx}",
                company_id=comp.id,
                location_id=loc.id,
                department_id=dept.id,
                task_code="PRN-TS",
                mode="SITE",
                status="CLSD",
                month="December 2026",
                date_started=date(2026, 12, 16),
                date_finished=date(2026, 12, 16),
                started_at=datetime(2026, 12, 16, 1, 0, tzinfo=UTC),
                resolved_at=datetime(2026, 12, 16, 2, 0, tzinfo=UTC),
                duration=Decimal("1.0000"),
                requester_id=None,
                employee_id=None,
                requester_name=req_name,
                description_enc=encrypt("Legacy unlinked ticket"),
                assigned_tech_id=tech_user.id,
            )
            db.add(t)
        await db.commit()

    # Non-supervisor IT cannot run legacy scan
    denied = await client.post(
        "/api/v1/directory/auto-create-unlinked", headers=accounts["tech"]
    )
    assert denied.status_code == 403

    # Supervisor runs scan -> creates provisional NE accounts for 'Doe, John' and 'John', skips 'Cashier'
    scan = await client.post(
        "/api/v1/directory/auto-create-unlinked", headers=accounts["supervisor"]
    )
    assert scan.status_code == 200, scan.text
    summary = scan.json()
    assert summary["created_requesters"] == 2
    assert summary["linked_tickets"] == 4
    assert summary["skipped_placeholders"] >= 1
    assert summary["duplicate_candidates_found"] >= 1

    # Verify duplicate candidates list flags 'John' <-> 'Doe, John'
    cands_res = await client.get(
        "/api/v1/directory/duplicate-candidates", headers=accounts["supervisor"]
    )
    assert cands_res.status_code == 200, cands_res.text
    pairs = cands_res.json()
    matching_pair = next(
        (
            p
            for p in pairs
            if {p["source"]["full_name"], p["target"]["full_name"]}
            == {"John", "Doe, John"}
        ),
        None,
    )
    assert matching_pair is not None
    assert matching_pair["source"]["full_name"] == "John"
    assert matching_pair["target"]["full_name"] == "Doe, John"
    assert "Partial" in matching_pair["reason"]

    john_req_id = matching_pair["source"]["requester_id"]
    john_doe_req_id = matching_pair["target"]["requester_id"]

    # Attach an Asset to 'John' so we verify FK transfer during merge
    async with AsyncSessionLocal() as db:
        comp = await db.scalar(select(Company).limit(1))
        loc = await db.scalar(select(Location).limit(1))
        dept = await db.scalar(select(Department).limit(1))
        asset = Asset(
            asset_tag="AST-MERGE-01",
            name="Test Cashier PC",
            asset_type="desktop",
            company_id=comp.id,
            location_id=loc.id,
            department_id=dept.id,
            assigned_requester_id=john_req_id,
        )
        db.add(asset)
        await db.commit()
        asset_id = asset.id

    # Execute 1-click Merge ('John' -> 'Doe, John')
    merge_res = await client.post(
        "/api/v1/directory/merge-requesters",
        json={
            "source_requester_id": john_req_id,
            "target_requester_id": john_doe_req_id,
        },
        headers=accounts["supervisor"],
    )
    assert merge_res.status_code == 200, merge_res.text
    merge_data = merge_res.json()
    assert merge_data["merged_tickets"] == 1
    assert merge_data["merged_assets"] == 1
    assert merge_data["target"]["full_name"] == "Doe, John"

    async with AsyncSessionLocal() as db:
        source_row = await db.get(Requester, john_req_id)
        assert source_row is not None and source_row.is_active is False

        moved_asset = await db.get(Asset, asset_id)
        assert moved_asset is not None
        assert str(moved_asset.assigned_requester_id) == john_doe_req_id

        john_doe_tickets = (
            await db.scalars(
                select(Ticket).where(Ticket.requester_id == john_doe_req_id)
            )
        ).all()
        assert len(john_doe_tickets) == 4

        merge_event = await db.scalar(
            select(TicketEvent).where(TicketEvent.event_type == "requester_merged")
        )
        assert merge_event is not None

        # Merging a verified numeric HR Employee into an NE-xxxx must be blocked
        emp_req = await db.scalar(
            select(Requester).where(Requester.requester_type == "employee").limit(1)
        )
        assert emp_req is not None
        blocked = await client.post(
            "/api/v1/directory/merge-requesters",
            json={
                "source_requester_id": str(emp_req.id),
                "target_requester_id": john_doe_req_id,
            },
            headers=accounts["admin"],
        )
        assert blocked.status_code == 409

    # Non-lead cannot view merge logs -> 403
    assert (
        await client.get("/api/v1/directory/merge-logs", headers=accounts["tech"])
    ).status_code == 403

    # Supervisor and Admin see merge history with transferred counts and search
    logs_res = await client.get(
        "/api/v1/directory/merge-logs", headers=accounts["supervisor"]
    )
    assert logs_res.status_code == 200, logs_res.text
    logs = logs_res.json()
    assert len(logs) >= 1
    entry = next(row for row in logs if row["source_requester_id"] == john_req_id)
    assert entry["source_full_name"] == "John"
    assert entry["target_full_name"] == "Doe, John"
    assert entry["merged_tickets"] == 1
    assert entry["merged_assets"] == 1
    assert entry["merged_by_name"]

    filtered_logs = await client.get(
        "/api/v1/directory/merge-logs?q=John", headers=accounts["admin"]
    )
    assert filtered_logs.status_code == 200
    assert any(
        row["source_requester_id"] == john_req_id for row in filtered_logs.json()
    )
    assert (
        await client.get(
            "/api/v1/directory/merge-logs?q=nomatch-xyz-999",
            headers=accounts["admin"],
        )
    ).json() == []


def test_duplicate_candidate_same_surname_and_initial_fuzzy_spelling():
    from app.core.names import classify_duplicate_candidate

    match = classify_duplicate_candidate("Jumawan, Haidee", "Jumawan, Heidi")
    assert match is not None
    reason, score = match
    assert reason == "Similar spelling"
    assert score >= 60

    # Dissimilar first names with the same surname/initial stay unmatched
    assert classify_duplicate_candidate("Santos, Juan", "Santos, Jose") is None
    assert classify_duplicate_candidate("Dela Cruz, Ana", "Dela Cruz, Albert") is None


def test_duplicate_candidate_reordered_and_fuzzy_tokens():
    from app.core.names import classify_duplicate_candidate

    exact_swap = classify_duplicate_candidate("Ipsioco, Olga", "Olga, Ipsioco")
    assert exact_swap == ("Reversed / reordered name match", 84)

    fuzzy_swap = classify_duplicate_candidate("Ipsioco, Olga", "Olga, Ipsico")
    assert fuzzy_swap is not None
    assert fuzzy_swap[0] == "Similar spelling"
    assert fuzzy_swap[1] >= 69

    compound_swap = classify_duplicate_candidate(
        "De Los Santos, Maria", "Maria, De Los Santos"
    )
    assert compound_swap == ("Reversed / reordered name match", 84)

    middle_initial_swap = classify_duplicate_candidate("Cruz, Juan A.", "Juan A., Cruz")
    assert middle_initial_swap == ("Reversed / reordered name match", 84)
