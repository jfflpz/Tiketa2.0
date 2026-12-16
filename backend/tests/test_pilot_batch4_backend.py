from sqlalchemy import delete, select

from app.core.names import format_person_name_last_first
from app.db.session import AsyncSessionLocal
from app.models import Employee, Ticket


def test_format_person_name_last_first_rules():
    assert (
        format_person_name_last_first("Renneth R. Magbanua") == "Magbanua, Renneth R."
    )
    assert format_person_name_last_first("Carol Calpito") == "Calpito, Carol"
    assert (
        format_person_name_last_first("Vincent John Gumila") == "Gumila, Vincent John"
    )
    assert format_person_name_last_first("Juan Dela Cruz Jr.") == "Dela Cruz, Juan Jr."
    assert (
        format_person_name_last_first("Maria R. De Los Santos")
        == "De Los Santos, Maria R."
    )
    assert format_person_name_last_first("Juan San Jose III") == "San Jose, Juan III"

    # Existing comma-formatted names stay intact
    assert format_person_name_last_first("Purganan, Darel") == "Purganan, Darel"
    assert (
        format_person_name_last_first("Gumila, Vincent John") == "Gumila, Vincent John"
    )
    assert format_person_name_last_first("Dela Cruz ,  Juan R.") == "Dela Cruz, Juan R."

    # System placeholders / numeric labels / single tokens unchanged
    assert format_person_name_last_first("Unspecified") == "Unspecified"
    assert format_person_name_last_first("Employee #9999") == "Employee #9999"
    assert format_person_name_last_first("Window 2") == "Window 2"
    assert format_person_name_last_first("Admin") == "Admin"


async def test_employee_delete_sets_ticket_fks_to_null_and_normalizes_writes(
    client, accounts
):
    async with AsyncSessionLocal() as db:
        emp_ref = await db.scalar(
            select(Employee).where(Employee.employee_id == "1042")
        )
        assert emp_ref is not None
        comp_id = emp_ref.company_id
        loc_id = emp_ref.location_id
        dept_id = emp_ref.department_id

    # Create employee & reporter via API -> names auto-formatted on save
    e1 = await client.post(
        "/api/v1/admin/employees",
        json={
            "employee_id": "550011",
            "full_name": "Renneth R. Magbanua",
            "email": "renneth.test@example.com",
            "company_id": str(comp_id),
            "location_id": str(loc_id),
            "department_id": str(dept_id),
        },
        headers=accounts["admin"],
    )
    assert e1.status_code == 201, e1.text
    assert e1.json()["full_name"] == "Magbanua, Renneth R."

    e2 = await client.post(
        "/api/v1/admin/employees",
        json={
            "employee_id": "550022",
            "full_name": "Jumawan, Heidi",
            "email": "heidi.test@example.com",
            "company_id": str(comp_id),
            "location_id": str(loc_id),
            "department_id": str(dept_id),
        },
        headers=accounts["admin"],
    )
    assert e2.status_code == 201, e2.text
    assert e2.json()["full_name"] == "Jumawan, Heidi"

    # File ticket with e1 as requester and e2 as focal reporter
    t_res = await client.post(
        "/api/v1/tickets/quick-intake",
        json={
            "employee_id": "550011",
            "reporter_employee_id": "550022",
            "task_code": "PRN-TS",
            "mode": "SITE",
            "description": "Printer test for FK ON DELETE SET NULL check",
        },
        headers=accounts["tech"],
    )
    assert t_res.status_code == 201, t_res.text
    t_id = t_res.json()["id"]
    assert t_res.json()["requester_name"] == "Magbanua, Renneth R."
    assert t_res.json()["reporter_name"] == "Jumawan, Heidi"

    # Hard-deleting both employee rows in DB succeeds automatically (ON DELETE SET NULL)
    async with AsyncSessionLocal() as db:
        await db.execute(delete(Employee).where(Employee.employee_id == "550011"))
        await db.execute(delete(Employee).where(Employee.employee_id == "550022"))
        await db.commit()

        preserved = await db.get(Ticket, t_id)
        assert preserved is not None
        assert preserved.employee_id is None
        assert preserved.reporter_employee_id is None
        assert preserved.requester_name == "Magbanua, Renneth R."
        assert preserved.reporter_name == "Jumawan, Heidi"
