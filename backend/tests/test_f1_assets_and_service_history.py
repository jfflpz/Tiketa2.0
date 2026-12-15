import uuid
from datetime import date, timedelta

import pytest
from sqlalchemy import select

from app.core.security import encrypt, issue_match_token
from app.db.session import AsyncSessionLocal
from app.models import Company, Employee, Ticket
from app.services.tickets import now


@pytest.mark.asyncio
async def test_f1_asset_identity_unknown_facts_validation_and_history(client, accounts):
    tag = uuid.uuid4().hex[:6].upper()
    async with AsyncSessionLocal() as db:
        emp = await db.scalar(select(Employee).where(Employee.employee_id == "1042"))
        other_company = Company(
            code=f"CF1-{tag}", name=f"Other Co {tag}", is_active=True
        )
        db.add(other_company)
        await db.flush()
        other_company_id = str(other_company.id)

        # Historical ticket with no asset and no service_cost remains untouched (no category inference)
        hist = Ticket(
            ticket_code=f"T-2612-{tag}-H1",
            employee_id=emp.id,
            company_id=emp.company_id,
            location_id=emp.location_id,
            department_id=emp.department_id,
            requester_name=emp.full_name,
            task_code="PRN-TS",
            description_enc=encrypt("Legacy printer ticket without asset"),
            month="December 2026",
            date_started=now().date(),
            status="OPEN",
        )
        db.add(hist)
        await db.commit()
        hist_id = str(hist.id)

    # 1. Role permissions: public -> 401, intern -> 403, supervisor -> 201
    base_payload = {
        "asset_tag": f"AST-{tag}-1",
        "serial_number": f"SN-{tag}-1",
        "name": "HP LaserJet M404dn",
        "asset_type": "printer",
        "manufacturer": "HP",
        "model": "LaserJet M404dn",
        "company_id": str(emp.company_id),
        "location_id": str(emp.location_id),
        "department_id": str(emp.department_id),
    }
    assert (await client.post("/api/v1/assets", json=base_payload)).status_code == 401
    assert (
        await client.post(
            "/api/v1/assets", json=base_payload, headers=accounts["intern"]
        )
    ).status_code == 403
    assert (
        await client.post(
            "/api/v1/assets",
            json={
                **base_payload,
                "asset_tag": f"AST-{tag}-SUP",
                "serial_number": f"SN-{tag}-SUP",
            },
            headers=accounts["supervisor"],
        )
    ).status_code == 201

    # 2. Same-model distinct physical units & unknown facts preserved as None
    a1 = (
        await client.post("/api/v1/assets", json=base_payload, headers=accounts["tech"])
    ).json()
    assert a1["acquired_at"] is None
    assert a1["acquisition_cost"] is None
    assert a1["warranty_expires_at"] is None

    # Identical model/name with distinct tag & no serial number succeeds (serial stays None)
    a2_res = await client.post(
        "/api/v1/assets",
        json={
            **base_payload,
            "asset_tag": f"AST-{tag}-2",
            "serial_number": None,
            "acquired_at": "2024-01-15",
            "acquisition_cost": "18500.00",
        },
        headers=accounts["admin"],
    )
    assert a2_res.status_code == 201, a2_res.text
    a2 = a2_res.json()
    assert a1["id"] != a2["id"]

    # Duplicate tag or duplicate non-null serial -> 409
    assert (
        await client.post("/api/v1/assets", json=base_payload, headers=accounts["tech"])
    ).status_code == 409
    assert (
        await client.post(
            "/api/v1/assets",
            json={**base_payload, "asset_tag": f"AST-{tag}-DUP"},
            headers=accounts["tech"],
        )
    ).status_code == 409

    # Invalid warranty < acquired_at or negative cost -> 422
    assert (
        await client.post(
            "/api/v1/assets",
            json={
                **base_payload,
                "asset_tag": f"AST-{tag}-BAD",
                "serial_number": None,
                "acquired_at": "2025-05-01",
                "warranty_expires_at": "2024-05-01",
            },
            headers=accounts["tech"],
        )
    ).status_code == 422
    assert (
        await client.post(
            "/api/v1/assets",
            json={
                **base_payload,
                "asset_tag": f"AST-{tag}-NEG",
                "serial_number": None,
                "acquisition_cost": "-10.00",
            },
            headers=accounts["tech"],
        )
    ).status_code == 422

    # 3. Hardware category WITHOUT asset_id does NOT infer an asset
    no_asset_t = await client.post(
        "/api/v1/tickets/quick-intake",
        json={
            "employee_id": emp.employee_id,
            "task_code": "PRN-TS",
            "description": "Printer ticket without asset selection",
        },
        headers=accounts["tech"],
    )
    assert no_asset_t.status_code == 201
    assert no_asset_t.json()["asset_id"] is None

    # 4. Link asset via quick-intake & public intake; reject cross-company & retired assets
    cross_co_asset = (
        await client.post(
            "/api/v1/assets",
            json={
                **base_payload,
                "asset_tag": f"AST-{tag}-XCO",
                "serial_number": None,
                "company_id": other_company_id,
            },
            headers=accounts["admin"],
        )
    ).json()
    assert (
        await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "employee_id": emp.employee_id,
                "task_code": "PRN-TS",
                "description": "Wrong company asset attempt",
                "asset_id": cross_co_asset["id"],
            },
            headers=accounts["tech"],
        )
    ).status_code == 422

    retired_asset = (
        await client.post(
            "/api/v1/assets",
            json={
                **base_payload,
                "asset_tag": f"AST-{tag}-RET",
                "serial_number": None,
                "status": "retired",
            },
            headers=accounts["admin"],
        )
    ).json()
    assert (
        await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "employee_id": emp.employee_id,
                "task_code": "PRN-TS",
                "description": "Retired asset attempt",
                "asset_id": retired_asset["id"],
            },
            headers=accounts["tech"],
        )
    ).status_code == 422

    # Link a1 via quick-intake and a1 via public kiosk intake
    t1 = (
        await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "employee_id": emp.employee_id,
                "task_code": "PRN-TS",
                "description": "Paper feed roller worn on printer 1",
                "asset_id": a1["id"],
            },
            headers=accounts["tech"],
        )
    ).json()
    assert t1["asset_id"] == a1["id"]

    sess = f"f1-sess-{tag}"
    t2_res = await client.post(
        "/api/v1/tickets/submit",
        json={
            "match_token": issue_match_token(emp.employee_id, sess),
            "task_code": "PRN-TS",
            "description": "Second incident on physical printer 1",
            "asset_id": a1["id"],
        },
        headers={"X-Kiosk-Session-ID": sess},
    )
    assert t2_res.status_code == 201, t2_res.text
    t2_detail = (
        await client.get(
            f"/api/v1/tickets/{t2_res.json()['id']}", headers=accounts["tech"]
        )
    ).json()
    assert t2_detail["asset_id"] == a1["id"]

    # History before service_cost is entered -> total_known_service_cost stays None (not 0!)
    assert (
        await client.get(
            f"/api/v1/assets/{a1['id']}/history", headers=accounts["intern"]
        )
    ).status_code == 403

    hist_unknown = (
        await client.get(
            f"/api/v1/assets/{a1['id']}/history", headers=accounts["supervisor"]
        )
    ).json()
    assert hist_unknown["total_tickets"] == 2
    assert hist_unknown["known_cost_ticket_count"] == 0
    assert hist_unknown["total_known_service_cost"] is None

    # Update service record to record cost on t1 and unlink/relink on hist ticket
    sr = await client.patch(
        f"/api/v1/tickets/{t1['id']}/service-record",
        json={"service_cost": "1250.50"},
        headers=accounts["tech"],
    )
    assert sr.status_code == 200
    assert sr.json()["service_cost"] == "1250.50"

    relink = await client.patch(
        f"/api/v1/tickets/{hist_id}/service-record",
        json={"asset_id": a1["id"]},
        headers=accounts["admin"],
    )
    assert relink.status_code == 200 and relink.json()["asset_id"] == a1["id"]

    unlink = await client.patch(
        f"/api/v1/tickets/{hist_id}/service-record",
        json={"asset_id": None},
        headers=accounts["admin"],
    )
    assert unlink.status_code == 200 and unlink.json()["asset_id"] is None

    # History now shows total_tickets=2, known_cost_ticket_count=1, cost=1250.50
    hist_after = (
        await client.get(f"/api/v1/assets/{a1['id']}/history", headers=accounts["tech"])
    ).json()
    assert hist_after["total_tickets"] == 2
    assert hist_after["known_cost_ticket_count"] == 1
    assert hist_after["total_known_service_cost"] == "1250.50"

    # Historical ticket survived migration and stays unlinked
    hist_detail = (
        await client.get(f"/api/v1/tickets/{hist_id}", headers=accounts["tech"])
    ).json()
    assert hist_detail["asset_id"] is None
    assert date.fromisoformat(hist_detail["date_started"]) <= now().date() + timedelta(
        days=1
    )
