import uuid
from datetime import timedelta

import pytest
from sqlalchemy import select

from app.db.session import AsyncSessionLocal
from app.models import Company, Employee
from app.services.tickets import local, now


@pytest.mark.asyncio
async def test_f2_asset_service_age_reconciliation_sparse_and_unknown_age(
    client, accounts
):
    tag = uuid.uuid4().hex[:6].upper()
    as_of = local(now()).date()
    known_acquired = as_of - timedelta(days=365)

    async with AsyncSessionLocal() as db:
        emp = await db.scalar(select(Employee).where(Employee.employee_id == "1042"))
        empty_co = Company(code=f"CF2-{tag}", name=f"Empty Co {tag}", is_active=True)
        db.add(empty_co)
        await db.commit()
        empty_co_id = str(empty_co.id)

    # 1. Auth checks: public -> 401, intern / it -> 403, supervisor / admin -> 200
    assert (
        await client.get("/api/v1/reports/asset-service-age?all_time=true")
    ).status_code == 401
    assert (
        await client.get(
            "/api/v1/reports/asset-service-age?all_time=true",
            headers=accounts["intern"],
        )
    ).status_code == 403
    assert (
        await client.get(
            "/api/v1/reports/asset-service-age?all_time=true",
            headers=accounts["tech"],
        )
    ).status_code == 403

    # 2. Empty cohort returns clean zeroes and None totals without crashing
    empty_res = await client.get(
        f"/api/v1/reports/asset-service-age?all_time=true&company_id={empty_co_id}",
        headers=accounts["supervisor"],
    )
    assert empty_res.status_code == 200
    empty_data = empty_res.json()
    assert empty_data["total"] == 0
    assert empty_data["summary"]["total_known_service_cost"] is None
    assert empty_data["summary"]["total_known_labor_hours"] is None

    # 3. Create 3 distinct assets:
    # A: known age + partial service costs
    # B: UNKNOWN acquisition date + 2 tickets (age MUST remain None, never inferred!)
    # C: sparse/unserviced asset (0 tickets)
    a_known = (
        await client.post(
            "/api/v1/assets",
            json={
                "asset_tag": f"F2-{tag}-A",
                "serial_number": f"SN-F2-{tag}-A",
                "name": f"F2 Known Age Printer {tag}",
                "asset_type": "printer",
                "company_id": str(emp.company_id),
                "location_id": str(emp.location_id),
                "department_id": str(emp.department_id),
                "acquired_at": known_acquired.isoformat(),
                "acquisition_cost": "22000.00",
            },
            headers=accounts["admin"],
        )
    ).json()

    b_unknown_age = (
        await client.post(
            "/api/v1/assets",
            json={
                "asset_tag": f"F2-{tag}-B",
                "serial_number": None,
                "name": f"F2 Unknown Age Switch {tag}",
                "asset_type": "network",
                "company_id": str(emp.company_id),
                "location_id": str(emp.location_id),
                "department_id": str(emp.department_id),
            },
            headers=accounts["tech"],
        )
    ).json()

    c_unserviced = (
        await client.post(
            "/api/v1/assets",
            json={
                "asset_tag": f"F2-{tag}-C",
                "serial_number": None,
                "name": f"F2 Spare Scanner {tag}",
                "asset_type": "peripheral",
                "company_id": str(emp.company_id),
                "location_id": str(emp.location_id),
                "department_id": str(emp.department_id),
                "acquired_at": (as_of - timedelta(days=90)).isoformat(),
            },
            headers=accounts["tech"],
        )
    ).json()

    # Link tickets: 2 for A (only 1 with service_cost + duration), 2 for B (no costs)
    ta1 = (
        await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "employee_id": emp.employee_id,
                "task_code": "PRN-TS",
                "description": "Asset A repair #1 with cost",
                "asset_id": a_known["id"],
            },
            headers=accounts["tech"],
        )
    ).json()
    await client.patch(f"/api/v1/tickets/{ta1['id']}/claim", headers=accounts["tech"])
    await client.patch(
        f"/api/v1/tickets/{ta1['id']}/service-record",
        json={"service_cost": "850.00"},
        headers=accounts["tech"],
    )
    await client.patch(
        f"/api/v1/tickets/{ta1['id']}/status",
        json={"status": "RESL", "mode": "SITE"},
        headers=accounts["tech"],
    )

    await client.post(
        "/api/v1/tickets/quick-intake",
        json={
            "employee_id": emp.employee_id,
            "task_code": "PRN-TS",
            "description": "Asset A repair #2 missing cost",
            "asset_id": a_known["id"],
        },
        headers=accounts["tech"],
    )

    for idx in range(2):
        await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "employee_id": emp.employee_id,
                "task_code": "NET-CFG",
                "description": f"Asset B incident #{idx}",
                "asset_id": b_unknown_age["id"],
            },
            headers=accounts["tech"],
        )

    # 4. Query report & reconcile against source asset history endpoint
    rep = await client.get(
        "/api/v1/reports/asset-service-age?all_time=true&limit=500",
        headers=accounts["supervisor"],
    )
    assert rep.status_code == 200, rep.text
    payload = rep.json()
    assert payload["units"] == {
        "age": "months",
        "age_days": "days",
        "service_count": "tickets",
        "labor": "hours",
        "service_cost": "currency",
        "acquisition_cost": "currency",
    }

    items = payload["items"]
    row_a = next(i for i in items if i["asset_id"] == a_known["id"])
    row_b = next(i for i in items if i["asset_id"] == b_unknown_age["id"])
    row_c = next(i for i in items if i["asset_id"] == c_unserviced["id"])

    # Age and gap checks (unknown acquisition date stays None despite 2 incidents)
    assert row_a["age_known"] is True
    assert row_a["age_days"] == 365
    assert row_a["age_months"] == round(365 / 30.4375, 1)
    assert row_a["known_cost_ticket_count"] == 1
    assert row_a["missing_cost_ticket_count"] == 1
    assert "partial_service_costs" in row_a["data_gaps"]

    assert row_b["age_known"] is False
    assert row_b["age_days"] is None
    assert row_b["age_months"] is None
    assert row_b["known_service_cost"] is None
    assert "missing_acquisition_date" in row_b["data_gaps"]
    assert "missing_all_service_costs" in row_b["data_gaps"]

    assert row_c["ticket_count"] == 0
    assert row_c["known_service_cost"] is None
    assert "no_service_history_in_window" in row_c["data_gaps"]
    assert "missing_acquisition_cost" in row_c["data_gaps"]

    # Confirm no speculative lifetime / worthiness fields exist
    for forbidden in (
        "remaining_lifetime",
        "estimated_lifespan",
        "repair_worthiness_score",
        "replacement_recommended",
    ):
        assert forbidden not in row_a and forbidden not in row_b

    # Direct source reconciliation vs /api/v1/assets/{id}/history
    hist_a = (
        await client.get(
            f"/api/v1/assets/{a_known['id']}/history", headers=accounts["admin"]
        )
    ).json()
    assert row_a["ticket_count"] == hist_a["total_tickets"]
    assert row_a["completed_ticket_count"] == hist_a["completed_tickets"]
    assert row_a["known_service_cost"] == hist_a["total_known_service_cost"]
    assert row_a["known_labor_hours"] == hist_a["total_labor_hours"]

    # Filters: asset_type + include_unserviced=false
    filtered = (
        await client.get(
            "/api/v1/reports/asset-service-age?all_time=true&asset_type=peripheral&include_unserviced=false",
            headers=accounts["admin"],
        )
    ).json()
    assert all(i["asset_id"] != c_unserviced["id"] for i in filtered["items"])

    # Invalid date range rejected -> 422
    assert (
        await client.get(
            "/api/v1/reports/asset-service-age?date_from=2026-12-10&date_to=2026-12-01",
            headers=accounts["supervisor"],
        )
    ).status_code == 422
