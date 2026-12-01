from datetime import UTC, date, datetime

import pytest

from app.services.reports import build_report
from app.services.tickets import now


def test_b_a1_monthly_sla_sorted_newest_first_across_years():
    class Row:
        def __init__(self, month: str, started: date):
            dt = datetime(started.year, started.month, started.day, tzinfo=UTC)
            self.month = month
            self.date_started = started
            self.date_finished = started
            self.duration = 1.0
            self.status = "CLSD"
            self.mode = "SITE"
            self.created_at = dt
            self.resolved_at = dt

    rows = [
        Row("December 2025", date(2025, 12, 15)),
        Row("April 2026", date(2026, 4, 10)),
        Row("January 2026", date(2026, 1, 5)),
    ]
    out = build_report("monthly-sla", rows, now())
    assert [r["month"] for r in out] == [
        "April 2026",
        "January 2026",
        "December 2025",
    ]


@pytest.mark.asyncio
async def test_b_a1_hardware_vulnerability_blocks_exports_keeps_json(client, accounts):
    json_res = await client.get(
        "/api/v1/reports/hardware-vulnerability?all_time=true&format=json",
        headers=accounts["supervisor"],
    )
    assert json_res.status_code == 200

    for fmt in ("csv", "xlsx"):
        res = await client.get(
            f"/api/v1/reports/hardware-vulnerability?all_time=true&format={fmt}",
            headers=accounts["supervisor"],
        )
        assert res.status_code == 400
