import csv
import io
from collections import Counter, defaultdict
from datetime import date

from app.core.security import decrypt

COMPLETED = {"RESL", "CLSD"}
REPORT_COLUMNS = {
    "monthly-sla": [
        "month",
        "total_tickets",
        "active_tickets",
        "completed",
        "overdue_backlog",
        "avg_labor_minutes",
        "same_day_resolution_pct",
        "sla_compliance_pct",
        "completion_rate_pct",
        "remote",
        "site",
        "unknown_mode",
        "remote_pct",
        "site_pct",
        "avg_labor_hours",
    ],
    "staff-productivity": [
        "technician_id",
        "technician",
        "total_assigned",
        "completed",
        "pending",
        "total_hours",
        "avg_hours",
        "primary_location",
        "most_frequent_task",
    ],
    "department-demand": [
        "company",
        "department",
        "location",
        "total_tickets",
        "total_hours",
        "top_requester",
        "primary_issue",
    ],
    "backlog-exception": [
        "ticket_code",
        "date_started",
        "days_open",
        "company",
        "department",
        "requester",
        "task",
        "description",
        "location",
        "technician",
        "status",
    ],
    "transit-lag": [
        "location",
        "mode",
        "completed",
        "mean_labor_minutes",
        "mean_turnaround_days",
        "mean_transit_lag_days",
        "lag_to_labor_ratio",
        "data_review_required",
        "recommended_action",
    ],
    "hardware-vulnerability": [
        "location",
        "company",
        "task",
        "incidents",
        "labor_hours",
        "severity_score",
        "risk",
        "recommendation",
    ],
    "pms-compliance": [
        "location_id",
        "department_id",
        "task_code",
        "month",
        "expected_services",
        "completed_services",
        "missing_services",
        "coverage_pct",
        "excess_services",
        "due_date",
        "status",
        "last_completed",
        "serviced_by",
    ],
    "chronic-requestors": [
        "requester",
        "department",
        "location",
        "total_tickets",
        "repeat_incidents",
        "dominant_task",
        "remote_resolution_pct",
        "training_suggestion",
    ],
}
HARDWARE = {
    "NET-CFG",
    "PC-ASSESS",
    "SRV-ASSESS",
    "PRN-TS",
    "PRN-NET",
    "PC-HW-REP",
    "PERIPH-REP",
    "PC-TS",
}


def percentage(numerator, denominator):
    return round(numerator / denominator * 100, 2) if denominator else None


def mean(values):
    return round(sum(values) / len(values), 4) if values else None


def top(values):
    counts = Counter(values)
    return (
        min(counts, key=lambda value: (-counts[value], str(value))) if counts else None
    )


def hours(row):
    return float(row.duration or 0)


def completed(rows):
    return [row for row in rows if row.status in COMPLETED]


def metrics(rows, now):
    done = completed(rows)
    active = [row for row in rows if row.status in {"OPEN", "PROG"}]
    overdue = [
        row for row in active if (now - row.created_at).total_seconds() > 48 * 3600
    ]
    on_time = [
        row
        for row in done
        if (row.resolved_at - row.created_at).total_seconds() <= 48 * 3600
    ]
    return dict(
        total_tickets=len(rows),
        active_tickets=len(active),
        completed=len(done),
        overdue_backlog=len(overdue),
        avg_labor_minutes=mean([hours(row) * 60 for row in done]),
        same_day_resolution_pct=percentage(
            sum(row.date_started == row.date_finished for row in done), len(done)
        ),
        sla_compliance_pct=percentage(len(on_time), len(done) + len(overdue)),
    )


def groups(rows, fields):
    result = defaultdict(list)
    for row in rows:
        result[tuple(getattr(row, field) for field in fields)].append(row)
    return sorted(
        result.items(), key=lambda item: tuple(str(value) for value in item[0])
    )


def _period_sort_key(items) -> tuple[int, int]:
    dates = [r.date_started for r in items if getattr(r, "date_started", None)]
    if not dates:
        return (0, 0)
    latest = max(dates)
    return (latest.year, latest.month)


def build_report(name, rows, now):
    result = []
    if name == "monthly-sla":
        for (month,), items in sorted(
            groups(rows, ["month"]),
            key=lambda pair: _period_sort_key(pair[1]),
            reverse=True,
        ):
            summary = metrics(items, now)
            modes = Counter(row.mode or "unknown" for row in items)
            result.append(
                dict(
                    month=month,
                    **summary,
                    completion_rate_pct=percentage(summary["completed"], len(items)),
                    remote=modes["REM"],
                    site=modes["SITE"],
                    unknown_mode=modes["unknown"],
                    remote_pct=percentage(modes["REM"], len(items)),
                    site_pct=percentage(modes["SITE"], len(items)),
                    avg_labor_hours=mean([hours(row) for row in completed(items)]),
                )
            )
    elif name == "staff-productivity":
        by_tech = defaultdict(list)
        for row in rows:
            members = getattr(row, "collaborators", None) or (
                [(row.assigned_tech_id, row.technician)] if row.assigned_tech_id else []
            )
            for pair in dict.fromkeys(members):
                if pair[0]:
                    by_tech[pair].append(row)
        for (tech_id, tech), items in by_tech.items():
            done = completed(items)
            result.append(
                dict(
                    technician_id=str(tech_id),
                    technician=tech,
                    total_assigned=len(items),
                    completed=len(done),
                    pending=len(items) - len(done),
                    total_hours=round(sum(hours(row) for row in done), 4),
                    avg_hours=mean([hours(row) for row in done]),
                    primary_location=top(row.location for row in items),
                    most_frequent_task=top(row.task_code for row in items),
                )
            )
    elif name == "department-demand":
        for (company, department, location), items in groups(
            rows, ["company", "department", "location"]
        ):
            result.append(
                dict(
                    company=company,
                    department=department,
                    location=location,
                    total_tickets=len(items),
                    total_hours=round(sum(hours(row) for row in completed(items)), 4),
                    top_requester=top(row.requester_name for row in items),
                    primary_issue=top(row.task_code for row in items),
                )
            )
        result.sort(
            key=lambda item: (
                -item["total_tickets"],
                -item["total_hours"],
                str(item["company"]),
                str(item["department"]),
                str(item["location"]),
            )
        )
    elif name == "backlog-exception":
        for row in sorted(rows, key=lambda row: row.created_at):
            age = (now - row.created_at).total_seconds() / 86400
            if row.status in {"OPEN", "PROG"} and age > 2:
                result.append(
                    dict(
                        ticket_code=row.ticket_code,
                        date_started=row.date_started.isoformat(),
                        days_open=round(age, 2),
                        company=row.company,
                        department=row.department,
                        requester=row.requester_name,
                        task=row.task_code,
                        description=decrypt(row.description_enc),
                        location=row.location,
                        technician=row.technician,
                        status=row.status,
                    )
                )
    elif name == "transit-lag":
        for (location, mode), items in groups(completed(rows), ["location", "mode"]):
            labor = mean([hours(row) for row in items])
            turnaround = mean(
                [(row.date_finished - row.date_started).days + 1 for row in items]
            )
            lag = mean(
                [
                    (row.date_finished - row.date_started).days + 1 - hours(row) / 8
                    for row in items
                ]
            )
            ratio = round(lag * 24 / labor, 4) if labor else None
            action = "Continue monitoring"
            if ratio is not None and ratio >= 24:
                action = (
                    "Review travel scheduling"
                    if mode == "SITE"
                    else "Review queue waiting time"
                )
            result.append(
                dict(
                    location=location,
                    mode=mode,
                    completed=len(items),
                    mean_labor_minutes=round(labor * 60, 4),
                    mean_turnaround_days=turnaround,
                    mean_transit_lag_days=lag,
                    lag_to_labor_ratio=ratio,
                    data_review_required=any(
                        (row.date_finished - row.date_started).days + 1 - hours(row) / 8
                        < 0
                        for row in items
                    ),
                    recommended_action=action,
                )
            )
    elif name == "hardware-vulnerability":
        for (location, company, task), items in groups(
            [
                row
                for row in rows
                if row.task_code in HARDWARE
                or getattr(row, "parent_category_code", None) in HARDWARE
            ],
            ["location", "company", "task_code"],
        ):
            labor = sum(hours(row) for row in completed(items))
            score = round(min(10, len(items) * 0.2 + labor * 0.05), 1)
            risk = "High" if score >= 7 else "Medium" if score >= 4 else "Low"
            action = {
                "High": "Review spares and root cause",
                "Medium": "Inspect recurring faults",
                "Low": "Monitor",
            }[risk]
            result.append(
                dict(
                    location=location,
                    company=company,
                    task=task,
                    incidents=len(items),
                    labor_hours=round(labor, 4),
                    severity_score=score,
                    risk=risk,
                    recommendation=action,
                )
            )
    elif name == "chronic-requestors":
        for person in build_chronic_requester_drilldown(rows, min_tickets=3):
            top_group = person["location_departments"][0]
            result.append(
                dict(
                    requester=person["requester_name"],
                    department=top_group["department"],
                    location=top_group["location"],
                    total_tickets=person["total_tickets"],
                    repeat_incidents=person["repeat_incidents"],
                    dominant_task=person["dominant_task"],
                    remote_resolution_pct=person["remote_resolution_pct"],
                    training_suggestion=person["training_suggestion"],
                )
            )
    else:
        raise ValueError("Unknown report")
    return result


def requester_identity_group(
    row,
) -> tuple[str, str, bool, object | None, object | None]:
    """Return canonical identity key, kind, verification flag, requester_id, employee_id."""
    resolved_emp_id = getattr(row, "employee_id", None) or getattr(
        row, "requester_employee_record_id", None
    )
    req_id = getattr(row, "requester_id", None)
    if resolved_emp_id:
        return (
            f"emp:{resolved_emp_id}",
            "employee",
            True,
            req_id,
            resolved_emp_id,
        )
    if req_id:
        return (
            f"req:{req_id}",
            getattr(row, "requester_type", None) or "nonemployee",
            True,
            req_id,
            None,
        )
    norm_name = (getattr(row, "requester_name", "") or "").strip().casefold()
    comp_key = getattr(row, "company_id", None) or getattr(row, "company", "")
    loc_key = getattr(row, "location_id", None) or getattr(row, "location", "")
    dept_key = getattr(row, "department_id", None) or getattr(row, "department", "")
    return (
        f"legacy:{norm_name}:{comp_key}:{loc_key}:{dept_key}",
        "legacy_unverified",
        False,
        None,
        None,
    )


def _chronic_training_suggestion(task_code: str) -> str:
    return {
        "PRN": "Printer handling",
        "NET": "Connectivity checks",
        "SW": "Application basics",
        "PC": "Workstation care",
    }.get(task_code.split("-")[0], "Peripheral handling")


def build_chronic_requester_drilldown(
    rows,
    *,
    min_tickets: int = 3,
    include_legacy: bool = True,
) -> list[dict]:
    """Aggregate repeat requesters into canonical person -> location/department groups."""
    grouped: dict[str, dict] = {}
    for row in rows:
        key, kind, verified, req_id, emp_id = requester_identity_group(row)
        if not include_legacy and not verified:
            continue
        bucket = grouped.get(key)
        if bucket is None:
            bucket = {
                "identity_key": key,
                "identity_kind": kind,
                "is_verified_identity": verified,
                "requester_id": req_id,
                "employee_id": emp_id,
                "items": [],
            }
            grouped[key] = bucket
        else:
            if bucket["requester_id"] is None and req_id is not None:
                bucket["requester_id"] = req_id
            if bucket["employee_id"] is None and emp_id is not None:
                bucket["employee_id"] = emp_id
        bucket["items"].append(row)

    persons: list[dict] = []
    for bucket in grouped.values():
        items = bucket["items"]
        if len(items) < min_tickets:
            continue

        loc_dept_buckets = defaultdict(list)
        for item in items:
            loc_dept_buckets[
                (
                    getattr(item, "company_id", None),
                    item.company,
                    getattr(item, "location_id", None),
                    item.location,
                    getattr(item, "department_id", None),
                    item.department,
                )
            ].append(item)

        loc_dept_groups = []
        for (
            comp_id,
            comp_name,
            loc_id,
            loc_name,
            dept_id,
            dept_name,
        ), sub_items in loc_dept_buckets.items():
            sub_done = completed(sub_items)
            sub_task = top(i.task_code for i in sub_items) or ""
            loc_dept_groups.append(
                {
                    "company_id": comp_id,
                    "company": comp_name,
                    "location_id": loc_id,
                    "location": loc_name,
                    "department_id": dept_id,
                    "department": dept_name,
                    "total_tickets": len(sub_items),
                    "repeat_incidents": len(sub_items) - 1,
                    "completed_tickets": len(sub_done),
                    "dominant_task": sub_task,
                    "remote_resolution_pct": percentage(
                        sum(i.mode == "REM" for i in sub_done), len(sub_done)
                    ),
                }
            )
        loc_dept_groups.sort(
            key=lambda g: (
                -g["total_tickets"],
                g["location"].casefold(),
                g["department"].casefold(),
                g["company"].casefold(),
            )
        )

        done = completed(items)
        task = top(item.task_code for item in items) or ""
        display_name = items[0].requester_name
        persons.append(
            {
                "identity_key": bucket["identity_key"],
                "identity_kind": bucket["identity_kind"],
                "is_verified_identity": bucket["is_verified_identity"],
                "requester_id": bucket["requester_id"],
                "employee_id": bucket["employee_id"],
                "requester_name": display_name,
                "total_tickets": len(items),
                "repeat_incidents": len(items) - 1,
                "dominant_task": task,
                "remote_resolution_pct": percentage(
                    sum(item.mode == "REM" for item in done), len(done)
                ),
                "training_suggestion": _chronic_training_suggestion(task),
                "location_departments": loc_dept_groups,
            }
        )

    persons.sort(
        key=lambda p: (
            -p["total_tickets"],
            not p["is_verified_identity"],
            p["requester_name"].casefold(),
            p["identity_key"],
        )
    )
    return persons


def build_chronic_requester_tickets(
    rows,
    *,
    identity_key: str,
    min_tickets: int = 3,
    group_company_id=None,
    group_location_id=None,
    group_department_id=None,
) -> list[dict]:
    """Return matching ticket summaries for a chronic requester (and optional subgroup)."""
    matching = [row for row in rows if requester_identity_group(row)[0] == identity_key]
    if len(matching) < min_tickets:
        return []

    filtered = [
        row
        for row in matching
        if (group_company_id is None or row.company_id == group_company_id)
        and (group_location_id is None or row.location_id == group_location_id)
        and (group_department_id is None or row.department_id == group_department_id)
    ]
    filtered.sort(
        key=lambda r: (r.date_started, r.created_at, str(r.id)),
        reverse=True,
    )
    return [
        {
            "id": r.id,
            "ticket_code": r.ticket_code,
            "task_code": r.task_code,
            "status": r.status,
            "mode": r.mode,
            "date_started": r.date_started,
            "date_finished": r.date_finished,
            "duration": r.duration,
            "company_id": r.company_id,
            "company": r.company,
            "location_id": r.location_id,
            "location": r.location,
            "department_id": r.department_id,
            "department": r.department,
            "requester_id": getattr(r, "requester_id", None),
            "employee_id": getattr(r, "employee_id", None),
            "requester_name": r.requester_name,
            "reporter_name": getattr(r, "reporter_name", None),
            "technician": r.technician,
            "confirmed_by_name": getattr(r, "confirmed_by_name", None),
            "closure_reason": getattr(r, "closure_reason", None),
            "created_at": r.created_at,
        }
        for r in filtered
    ]


def pms_report(
    rows, plans, today: date, company_filter=False, locations=None, departments=None
):
    locations = locations or {}
    departments = departments or {}
    activity = defaultdict(list)
    for row in completed(rows):
        if row.task_code in {"PC-PMS", "PRN-PMS"}:
            activity[
                (
                    row.location_id,
                    row.department_id,
                    row.task_code,
                    row.date_finished.replace(day=1),
                )
            ].append(row)
    plan_map = {
        (row.location_id, row.department_id, row.task_code, row.month_start): row
        for row in plans
    }
    result = []
    for key in sorted(set(activity) | set(plan_map), key=str):
        items, plan = activity.get(key, []), plan_map.get(key)
        expected = plan.expected_services if plan and not company_filter else None
        missing = max(0, expected - len(items)) if expected is not None else None
        status = (
            "unplanned"
            if not plan
            else "company-filtered"
            if company_filter
            else "compliant"
            if not missing
            else "critical"
            if (today - plan.due_date).days >= 60
            else "overdue"
            if today > plan.due_date
            else "due"
        )
        loc_name = locations.get(key[0]) or (
            items[0].location if items else str(key[0])
        )
        dept_name = departments.get(key[1]) or (
            items[0].department if items else str(key[1])
        )
        result.append(
            dict(
                location_id=str(key[0]),
                location=loc_name,
                department_id=str(key[1]),
                department=dept_name,
                task_code=key[2],
                month=key[3].isoformat(),
                expected_services=expected,
                completed_services=len(items),
                missing_services=missing,
                coverage_pct=min(100, percentage(len(items), expected))
                if expected
                else None,
                excess_services=max(0, len(items) - expected) if expected else None,
                due_date=plan.due_date.isoformat() if plan else None,
                status=status,
                last_completed=max((row.date_finished for row in items), default=None),
                serviced_by=", ".join(
                    sorted({row.technician for row in items if row.technician})
                ),
            )
        )
    return result


def csv_chunks(rows, columns):
    stream = io.StringIO()
    writer = csv.DictWriter(stream, fieldnames=columns)
    writer.writeheader()
    yield stream.getvalue()
    for row in rows:
        stream.seek(0)
        stream.truncate(0)
        # Prevent spreadsheet formula execution when an exported name begins =,+,-,@.
        safe = {
            key: "'" + value
            if isinstance(value, str)
            and value.lstrip().startswith(("=", "+", "-", "@", "\t", "\r"))
            else value
            for key, value in row.items()
        }
        writer.writerow(safe)
        yield stream.getvalue()


def build_classification_risk_report(
    rows,
    category_names: dict[str, str],
    *,
    risk_filter: str | None = None,
    category_code_filter: str | None = None,
) -> dict:
    """Aggregate tickets by resolved risk and parent -> subcategory without double-counting."""
    clean_cat = category_code_filter.strip().upper() if category_code_filter else None
    filtered = []
    for row in rows:
        parent_code = getattr(row, "parent_category_code", None)
        if clean_cat and row.task_code != clean_cat and parent_code != clean_cat:
            continue
        ticket_risk = getattr(row, "resolved_risk", None) or "unknown"
        if risk_filter and ticket_risk != risk_filter:
            continue
        filtered.append(row)

    risk_keys = ("Low", "Medium", "High", "Critical", "unknown")

    def empty_risk_map() -> dict[str, int]:
        return {k: 0 for k in risk_keys}

    risk_totals = empty_risk_map()
    by_parent: dict[str, list] = defaultdict(list)
    overridden = 0

    for row in filtered:
        bucket = getattr(row, "resolved_risk", None)
        risk_totals[bucket if bucket in risk_totals else "unknown"] += 1
        if getattr(row, "risk_source", None) == "override":
            overridden += 1
        top_code = getattr(row, "parent_category_code", None) or row.task_code
        by_parent[top_code].append(row)

    categories = []
    for top_code, items in sorted(
        by_parent.items(), key=lambda pair: (-len(pair[1]), pair[0])
    ):
        cat_risks = empty_risk_map()
        direct_count = 0
        sub_buckets: dict[str, list] = defaultdict(list)

        for item in items:
            r_val = getattr(item, "resolved_risk", None)
            cat_risks[r_val if r_val in cat_risks else "unknown"] += 1
            if item.task_code == top_code:
                direct_count += 1
            else:
                sub_buckets[item.task_code].append(item)

        sub_rows = []
        for sub_code, sub_items in sorted(
            sub_buckets.items(), key=lambda pair: (-len(pair[1]), pair[0])
        ):
            sub_risks = empty_risk_map()
            for item in sub_items:
                r_val = getattr(item, "resolved_risk", None)
                sub_risks[r_val if r_val in sub_risks else "unknown"] += 1
            sub_rows.append(
                {
                    "code": sub_code,
                    "name": category_names.get(sub_code, sub_code),
                    "total_tickets": len(sub_items),
                    "risk_breakdown": sub_risks,
                }
            )

        categories.append(
            {
                "code": top_code,
                "name": category_names.get(top_code, top_code),
                "total_tickets": len(items),
                "direct_parent_tickets": direct_count,
                "subcategory_tickets": len(items) - direct_count,
                "risk_breakdown": cat_risks,
                "subcategories": sub_rows,
            }
        )

    return {
        "total_tickets": len(filtered),
        "overridden_tickets": overridden,
        "risk_totals": risk_totals,
        "categories": categories,
    }


def build_styled_xlsx(
    title: str,
    headers: list[str],
    rows: list[list],
    *,
    auto_fit_width: bool = False,
    default_width: int = 20,
) -> bytes:
    """Build a styled Excel workbook and escape spreadsheet formula prefixes."""
    import openpyxl
    from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

    wb = openpyxl.Workbook()
    ws = wb.active
    ws.title = title
    ws.append(headers)
    ws.row_dimensions[1].height = 24.0

    header_fill = PatternFill(
        start_color="1F4E78", end_color="1F4E78", fill_type="solid"
    )
    header_font = Font(name="Arial", size=11, bold=True, color="FFFFFF")
    header_align = Alignment(horizontal="center", vertical="center")
    for col_idx in range(1, len(headers) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.fill = header_fill
        cell.font = header_font
        cell.alignment = header_align

    thin_border = Border(
        left=Side(style="thin", color="BFBFBF"),
        right=Side(style="thin", color="BFBFBF"),
        top=Side(style="thin", color="BFBFBF"),
        bottom=Side(style="thin", color="BFBFBF"),
    )
    data_font = Font(name="Arial", size=10)
    data_align = Alignment(vertical="center")

    for raw_vals in rows:
        sanitized = []
        for val in raw_vals:
            if isinstance(val, str) and val.startswith(("=", "+", "-", "@")):
                val = f"'{val}"
            sanitized.append("" if val is None else val)
        ws.append(sanitized)
        row_idx = ws.max_row
        for col_idx in range(1, len(headers) + 1):
            c = ws.cell(row=row_idx, column=col_idx)
            c.font = data_font
            c.border = thin_border
            c.alignment = data_align

    if auto_fit_width:
        for col in ws.columns:
            max_len = max(len(str(cell.value or "")) for cell in col)
            col_letter = openpyxl.utils.get_column_letter(col[0].column)
            ws.column_dimensions[col_letter].width = min(max(max_len + 4, 12), 60)
    else:
        for col_idx in range(1, len(headers) + 1):
            col_letter = openpyxl.utils.get_column_letter(col_idx)
            ws.column_dimensions[col_letter].width = default_width

    ws.views.sheetView[0].showGridLines = True
    ws.freeze_panes = "A2"
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()
