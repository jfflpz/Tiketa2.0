from uuid import UUID

import pytest
from sqlalchemy import select

from app.db.session import AsyncSessionLocal
from app.models import Ticket, User


@pytest.mark.asyncio
async def test_past_job_log_creates_closed_ticket_with_computed_duration(
    client, accounts
):
    async with AsyncSessionLocal() as db:
        tech = await db.scalar(select(User).where(User.username == "tech"))
        tech2 = await db.scalar(select(User).where(User.username == "tech2"))

    # Technician cannot log past job for another technician
    assert (
        await client.post(
            "/api/v1/tickets/past-job",
            json={
                "employee_id": "1042",
                "task_code": "PRN-TS",
                "mode": "SITE",
                "assigned_tech_id": str(tech2.id),
                "date_started": "2026-12-15",
                "time_started": "09:00:00",
                "date_finished": "2026-12-15",
                "time_finished": "09:15:30",
                "description": "Replaced thermal paper roll",
                "site_location": "Pasay Booth 1",
            },
            headers=accounts["tech"],
        )
    ).status_code == 403

    res = await client.post(
        "/api/v1/tickets/past-job",
        json={
            "employee_id": "1042",
            "task_code": "PRN-TS",
            "mode": "SITE",
            "assigned_tech_id": str(tech.id),
            "date_started": "2026-12-15",
            "time_started": "09:00:00",
            "date_finished": "2026-12-15",
            "time_finished": "09:15:30",
            "description": "Replaced thermal paper roll",
            "resolution_notes": "Tested receipt print",
            "site_location": "Pasay Booth 1",
        },
        headers=accounts["tech"],
    )
    assert res.status_code == 201, res.text
    data = res.json()
    assert data["status"] == "CLSD"
    assert data["closure_reason"] == "past_job_manual"
    assert data["site_location"] == "Pasay Booth 1"
    assert data["active_labor_minutes"] == 15.5
    assert float(data["duration"]) == pytest.approx(930 / 3600, abs=0.0002)

    async with AsyncSessionLocal() as db:
        saved = await db.get(Ticket, UUID(data["id"]))
        assert saved is not None and saved.status == "CLSD"
