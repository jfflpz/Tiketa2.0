import pytest
from sqlalchemy import select

from app.core.security import encrypt
from app.db.session import AsyncSessionLocal
from app.models import Employee, Ticket
from app.services.tickets import now


@pytest.mark.asyncio
async def test_g1_category_catalog_hierarchy_inheritance_deactivation_and_audit(
    client, accounts
):
    # 1. Public & tree endpoints expose seeded 14 parents + 10 subcategories with resolved risks
    pub = await client.get("/api/v1/categories/public")
    assert pub.status_code == 200
    pub_nodes = {n["code"]: n for n in pub.json()}
    assert "NET-CFG" in pub_nodes and "PRN-TS" in pub_nodes
    net_children = {c["code"]: c for c in pub_nodes["NET-CFG"]["children"]}
    assert net_children["NET-CFG-WIFI"]["default_risk"] is None
    assert net_children["NET-CFG-WIFI"]["effective_risk"] == "High"
    assert net_children["NET-CFG-WIFI"]["risk_source"] == "inherited"
    assert net_children["NET-CFG-OUT"]["default_risk"] == "Critical"
    assert net_children["NET-CFG-OUT"]["effective_risk"] == "Critical"
    assert net_children["NET-CFG-OUT"]["risk_source"] == "explicit"

    tree = await client.get("/api/v1/categories/tree", headers=accounts["tech"])
    assert tree.status_code == 200
    assert len(tree.json()) == 14

    dicts = (await client.get("/api/v1/dictionaries", headers=accounts["tech"])).json()
    assert len(dicts["tasks"]) == 24

    # 2. Only Admin and Supervisor can create, update, deactivate, or read category audit
    new_cat = {
        "code": "SEC-OPS",
        "name": "Security Operations",
        "default_risk": None,
    }
    assert (await client.post("/api/v1/categories", json=new_cat)).status_code == 401
    for role in ("intern", "tech"):
        assert (
            await client.post(
                "/api/v1/categories", json=new_cat, headers=accounts[role]
            )
        ).status_code == 403
    sup_cat = await client.post(
        "/api/v1/categories",
        json={"code": "SUP-OPS", "name": "Supervisor Operations", "default_risk": None},
        headers=accounts["supervisor"],
    )
    assert sup_cat.status_code == 201

    # Parent created with missing risk stays None (never silently Low)
    created_parent = await client.post(
        "/api/v1/categories", json=new_cat, headers=accounts["admin"]
    )
    assert created_parent.status_code == 201
    assert created_parent.json()["effective_risk"] is None
    assert created_parent.json()["risk_source"] == "missing"

    # Child without default_risk inherits missing -> then Medium once parent is updated
    child_res = await client.post(
        "/api/v1/categories",
        json={
            "code": "SEC-OPS-CAM",
            "name": "CCTV & Access Camera",
            "parent_code": "SEC-OPS",
            "default_risk": None,
        },
        headers=accounts["admin"],
    )
    assert child_res.status_code == 201
    assert child_res.json()["effective_risk"] is None
    assert child_res.json()["risk_source"] == "missing"

    assert (
        await client.patch(
            "/api/v1/categories/SEC-OPS",
            json={"default_risk": "Medium"},
            headers=accounts["admin"],
        )
    ).status_code == 200
    cats = {
        c["code"]: c
        for c in (
            await client.get("/api/v1/categories", headers=accounts["tech"])
        ).json()
    }
    assert cats["SEC-OPS-CAM"]["effective_risk"] == "Medium"
    assert cats["SEC-OPS-CAM"]["risk_source"] == "inherited"

    # 3. Validation guards: depth > 1, self-parent, cycle (parent with children -> child), invalid risk, code edit
    assert (
        await client.post(
            "/api/v1/categories",
            json={
                "code": "SEC-OPS-CAM-LENS",
                "name": "Depth 2 Invalid",
                "parent_code": "SEC-OPS-CAM",
            },
            headers=accounts["admin"],
        )
    ).status_code == 422
    assert (
        await client.patch(
            "/api/v1/categories/SEC-OPS-CAM",
            json={"parent_code": "SEC-OPS-CAM"},
            headers=accounts["admin"],
        )
    ).status_code == 422
    assert (
        await client.patch(
            "/api/v1/categories/SEC-OPS",
            json={"parent_code": "NET-CFG"},
            headers=accounts["admin"],
        )
    ).status_code == 422
    assert (
        await client.post(
            "/api/v1/categories",
            json={"code": "BAD-RISK", "name": "Bad Risk", "default_risk": "Urgent"},
            headers=accounts["admin"],
        )
    ).status_code == 422
    assert (
        await client.patch(
            "/api/v1/categories/SEC-OPS",
            json={"code": "RENAMED"},
            headers=accounts["admin"],
        )
    ).status_code == 422

    # 4. Deactivation preserves historical ticket references and records audit trail
    async with AsyncSessionLocal() as db:
        emp = await db.scalar(select(Employee).where(Employee.employee_id == "1042"))
        t = Ticket(
            ticket_code="T-2612-G1HIST",
            employee_id=emp.id,
            company_id=emp.company_id,
            location_id=emp.location_id,
            department_id=emp.department_id,
            requester_name=emp.full_name,
            task_code="SEC-OPS-CAM",
            description_enc=encrypt("Camera offline before category deactivation"),
            month="December 2026",
            date_started=now().date(),
            status="OPEN",
        )
        db.add(t)
        await db.commit()
        ticket_id = str(t.id)

    deact = await client.patch(
        "/api/v1/categories/SEC-OPS-CAM",
        json={"is_active": False},
        headers=accounts["admin"],
    )
    assert deact.status_code == 200 and deact.json()["is_active"] is False

    # Active listing omits deactivated; include_inactive=true is admin-only
    active_codes = {
        c["code"]
        for c in (
            await client.get("/api/v1/categories", headers=accounts["tech"])
        ).json()
    }
    assert "SEC-OPS-CAM" not in active_codes
    assert (
        await client.get(
            "/api/v1/categories?include_inactive=true", headers=accounts["tech"]
        )
    ).status_code == 403
    admin_codes = {
        c["code"]
        for c in (
            await client.get(
                "/api/v1/categories?include_inactive=true", headers=accounts["admin"]
            )
        ).json()
    }
    assert "SEC-OPS-CAM" in admin_codes

    # Existing historical ticket still reads cleanly with preserved code
    t_detail = (
        await client.get(f"/api/v1/tickets/{ticket_id}", headers=accounts["tech"])
    ).json()
    assert t_detail["task_code"] == "SEC-OPS-CAM"

    # Audit log captures creation and deactivation
    audit = await client.get(
        "/api/v1/categories/SEC-OPS-CAM/audit", headers=accounts["admin"]
    )
    assert audit.status_code == 200
    events = [e["event_type"] for e in audit.json()]
    assert events == ["deactivated", "created"]
