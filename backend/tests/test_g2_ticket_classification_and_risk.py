import pytest
from sqlalchemy import select

from app.core.security import encrypt, issue_match_token
from app.db.session import AsyncSessionLocal
from app.models import Employee, Ticket
from app.services.tickets import now


@pytest.mark.asyncio
async def test_g2_classification_fallback_risk_override_filters_and_reporting(
    client, accounts
):
    # Legacy ticket with NO resolved_risk must stay unknown (None)
    async with AsyncSessionLocal() as db:
        emp = await db.scalar(select(Employee).where(Employee.employee_id == "1042"))
        legacy = Ticket(
            ticket_code="T-2612-G2LEG",
            employee_id=emp.id,
            company_id=emp.company_id,
            location_id=emp.location_id,
            department_id=emp.department_id,
            requester_name=emp.full_name,
            task_code="PRN-TS",
            description_enc=encrypt("Legacy ticket before G2 risk persistence"),
            month="December 2026",
            date_started=now().date(),
            status="OPEN",
        )
        db.add(legacy)
        await db.commit()
        legacy_id = str(legacy.id)

    # 1. Forged risk rejected on intake (extra="forbid" -> 422)
    assert (
        await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "employee_id": emp.employee_id,
                "task_code": "NET-CFG",
                "description": "Attempt forged risk on intake",
                "resolved_risk": "Low",
            },
            headers=accounts["tech"],
        )
    ).status_code == 422

    # Wrong parent/child pair rejected (422)
    assert (
        await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "employee_id": emp.employee_id,
                "task_code": "NET-CFG",
                "subcategory_code": "PRN-TS-POS",
                "description": "Mismatched subcategory under NET-CFG",
            },
            headers=accounts["tech"],
        )
    ).status_code == 422

    # 2. Parent-only fallback + inherited child + overridden child + public leaf intake
    t_parent = (
        await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "employee_id": emp.employee_id,
                "task_code": "NET-CFG",
                "description": "Parent-only network ticket fallback",
            },
            headers=accounts["tech"],
        )
    ).json()
    assert t_parent["task_code"] == "NET-CFG"
    assert t_parent["parent_category_code"] is None
    assert t_parent["resolved_risk"] == "High"
    assert t_parent["risk_source"] == "explicit"

    t_inherited = (
        await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "employee_id": emp.employee_id,
                "task_code": "NET-CFG",
                "subcategory_code": "NET-CFG-WIFI",
                "description": "Wi-Fi subcategory inheriting parent risk",
            },
            headers=accounts["tech"],
        )
    ).json()
    assert t_inherited["task_code"] == "NET-CFG-WIFI"
    assert t_inherited["parent_category_code"] == "NET-CFG"
    assert t_inherited["resolved_risk"] == "High"
    assert t_inherited["risk_source"] == "inherited"

    t_child_crit = (
        await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "employee_id": emp.employee_id,
                "task_code": "NET-CFG",
                "subcategory_code": "NET-CFG-OUT",
                "description": "Outage subcategory overriding to Critical",
            },
            headers=accounts["tech"],
        )
    ).json()
    assert t_child_crit["task_code"] == "NET-CFG-OUT"
    assert t_child_crit["resolved_risk"] == "High"
    assert t_child_crit["risk_source"] == "explicit"

    # Public kiosk intake using active subcategory under PRN-TS
    sess = "g2-kiosk-session"
    pub_sub = await client.post(
        "/api/v1/tickets/submit",
        json={
            "match_token": issue_match_token(emp.employee_id, sess),
            "task_code": "PRN-TS",
            "subcategory_code": "PRN-TS-POS",
            "description": "Booth POS receipt printer down on kiosk submit",
        },
        headers={"X-Kiosk-Session-ID": sess},
    )
    assert pub_sub.status_code == 201, pub_sub.text
    pub_detail = (
        await client.get(
            f"/api/v1/tickets/{pub_sub.json()['id']}", headers=accounts["tech"]
        )
    ).json()
    assert pub_detail["task_code"] == "PRN-TS-POS"
    assert pub_detail["reported_issue_code"] == "PRN-TS-POS"
    assert pub_detail["parent_category_code"] == "PRN-TS"
    assert pub_detail["resolved_risk"] == "High"

    # 3. Editing catalog default_risk later does NOT retroactively rewrite historical tickets
    assert (
        await client.patch(
            "/api/v1/categories/NET-CFG",
            json={"default_risk": "Low"},
            headers=accounts["admin"],
        )
    ).status_code == 200
    reloaded_inherited = (
        await client.get(
            f"/api/v1/tickets/{t_inherited['id']}", headers=accounts["tech"]
        )
    ).json()
    assert reloaded_inherited["resolved_risk"] == "High"

    # Deactivating a category blocks new intake on it (422)
    assert (
        await client.patch(
            "/api/v1/categories/NET-CFG-WIFI",
            json={"is_active": False},
            headers=accounts["admin"],
        )
    ).status_code == 200
    assert (
        await client.post(
            "/api/v1/tickets/quick-intake",
            json={
                "employee_id": emp.employee_id,
                "task_code": "NET-CFG",
                "subcategory_code": "NET-CFG-WIFI",
                "description": "Attempt intake on deactivated subcategory",
            },
            headers=accounts["tech"],
        )
    ).status_code == 422

    # 4. Risk override permissions: intern forbidden (403); tech/supervisor/admin allowed & audited
    assert (
        await client.patch(
            f"/api/v1/tickets/{t_parent['id']}/service-record",
            json={"resolved_risk": "Critical"},
            headers=accounts["intern"],
        )
    ).status_code == 403

    ovr = await client.patch(
        f"/api/v1/tickets/{t_parent['id']}/service-record",
        json={"resolved_risk": "Critical"},
        headers=accounts["supervisor"],
    )
    assert ovr.status_code == 200
    assert ovr.json()["resolved_risk"] == "Critical"
    assert ovr.json()["risk_source"] == "override"
    assert ovr.json()["risk_overridden_by_id"] is not None

    # 5. Queue / history filters match parent + child cleanly without duplicates
    filtered_q = await client.get(
        "/api/v1/tickets?task_code=NET-CFG&risk=Critical", headers=accounts["tech"]
    )
    assert filtered_q.status_code == 200
    q_ids = {t["id"] for t in filtered_q.json()}
    assert t_parent["id"] in q_ids
    assert t_child_crit["id"] not in q_ids and t_inherited["id"] not in q_ids

    filtered_high = await client.get(
        "/api/v1/tickets?task_code=NET-CFG&risk=High", headers=accounts["tech"]
    )
    assert filtered_high.status_code == 200
    high_ids = {t["id"] for t in filtered_high.json()}
    assert t_child_crit["id"] in high_ids and t_inherited["id"] in high_ids

    # 6. Report aggregation counts every ticket once and keeps legacy risk as unknown
    rep = await client.get(
        "/api/v1/reports/classification-risk?all_time=true",
        headers=accounts["supervisor"],
    )
    assert rep.status_code == 200, rep.text
    rdata = rep.json()
    assert sum(rdata["risk_totals"].values()) == rdata["total_tickets"]
    assert (
        sum(c["total_tickets"] for c in rdata["categories"]) == rdata["total_tickets"]
    )
    assert rdata["risk_totals"]["unknown"] >= 1
    assert rdata["overridden_tickets"] >= 1

    net_row = next(c for c in rdata["categories"] if c["code"] == "NET-CFG")
    assert (
        net_row["direct_parent_tickets"] + net_row["subcategory_tickets"]
        == net_row["total_tickets"]
    )
    assert (
        net_row["direct_parent_tickets"]
        + sum(s["total_tickets"] for s in net_row["subcategories"])
        == net_row["total_tickets"]
    )

    # Legacy ticket remains unknown risk
    leg_detail = (
        await client.get(f"/api/v1/tickets/{legacy_id}", headers=accounts["tech"])
    ).json()
    assert leg_detail["resolved_risk"] is None
    assert leg_detail["risk_source"] is None
