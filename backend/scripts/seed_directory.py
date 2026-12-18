"""Idempotent XLSX/CSV employee directory import with reconciliation report."""

import argparse
import asyncio
import csv
import json
import re
import sys
from pathlib import Path

import pandas as pd
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert

from app.core.names import format_person_name_last_first
from app.db.session import AsyncSessionLocal
from app.models import Company, Department, Employee, Location, LocationDepartment
from app.services.tickets import ensure_employee_requester
from scripts.seed_historical_logs import (
    COMPANY_ALIASES,
    DEPT_ALIASES,
    LOCATION_ALIASES,
    normalize,
)

PREFERRED_SHEETS = ("Office ID Latest", "Office ID", "Bus Crew ID Monitoring")

COL_ALIASES = {
    "employee id": "employee_id",
    "emp id": "employee_id",
    "id no": "employee_id",
    "id no.": "employee_id",
    "id number": "employee_id",
    "badge no": "employee_id",
    "employee_id": "employee_id",
    "id": "employee_id",
    "full name": "full_name",
    "fullname": "full_name",
    "employee name": "full_name",
    "crew name": "full_name",
    "name": "full_name",
    "full_name": "full_name",
    "email": "email",
    "email address": "email",
    "e-mail": "email",
    "registered email": "email",
    "company": "company",
    "comp": "company",
    "location": "location",
    "terminal": "location",
    "branch": "location",
    "hub": "location",
    "site": "location",
    "department": "department",
    "dept": "department",
    "status": "is_active",
    "active": "is_active",
    "is_active": "is_active",
}

EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
ID_RE = re.compile(r"^[0-9]{1,50}$")


def _clean_id(val) -> str:
    if val is None or pd.isna(val):
        return ""
    s = str(val).strip()
    if s.endswith(".0") and s[:-2].isdigit():
        s = s[:-2]
    return s


def _clean_text(val) -> str:
    if val is None or pd.isna(val):
        return ""
    s = str(val).strip()
    if s.lower() in {"nan", "none"}:
        return ""
    return s


def _clean_email(val) -> str | None:
    if val is None or pd.isna(val):
        return None
    s = str(val).strip().lower()
    if s in {"", "nan", "none", "n/a", "na", "-"}:
        return None
    return s


def _parse_active(val) -> bool:
    if val is None or pd.isna(val):
        return True
    s = normalize(val)
    if s in {"inactive", "resigned", "terminated", "false", "0", "no"}:
        return False
    return True


def read_directory_frame(path: Path, sheet: str | None = None) -> pd.DataFrame:
    suffix = path.suffix.lower()
    if suffix not in {".xlsx", ".csv"}:
        raise ValueError("Only .xlsx and .csv files are supported")
    if suffix == ".xlsx":
        xl = pd.ExcelFile(path)
        target_sheet: str | int = 0
        if sheet:
            if sheet not in xl.sheet_names:
                raise ValueError(f"Sheet '{sheet}' not found in workbook")
            target_sheet = sheet
        else:
            for candidate in PREFERRED_SHEETS:
                if candidate in xl.sheet_names:
                    target_sheet = candidate
                    break
        frame = pd.read_excel(path, sheet_name=target_sheet, dtype=str)
    else:
        frame = pd.read_csv(path, dtype=str)

    mapped = [COL_ALIASES.get(normalize(c), normalize(c)) for c in frame.columns]
    # Keep first column if aliases map two non-core columns identically; fail on duplicate core keys.
    core_seen = [c for c in mapped if c in {"employee_id", "full_name", "email"}]
    if len(set(core_seen)) != len(core_seen):
        raise ValueError(
            "Duplicate core columns (employee_id/full_name/email) after normalization"
        )
    frame.columns = mapped

    if "employee_id" not in frame.columns or "full_name" not in frame.columns:
        raise ValueError("Missing required columns: employee_id and full_name")
    return frame.astype(object).where(pd.notna(frame), None)


def _write_report(report_out: Path | None, rows: list[dict]) -> None:
    if not report_out:
        return
    report_out.parent.mkdir(parents=True, exist_ok=True)
    if report_out.suffix.lower() == ".json":
        report_out.write_text(json.dumps(rows, indent=2), encoding="utf-8")
        return
    with report_out.open("w", newline="", encoding="utf-8") as fh:
        writer = csv.DictWriter(
            fh,
            fieldnames=["row", "issue", "employee_id", "full_name", "email", "detail"],
        )
        writer.writeheader()
        writer.writerows(rows)


async def import_directory(
    path: Path,
    *,
    sheet: str | None = None,
    dry_run: bool = False,
    report_out: Path | None = None,
) -> dict:
    frame = read_directory_frame(Path(path), sheet=sheet)

    async with AsyncSessionLocal() as db:
        comp_map: dict[str, object] = {}
        loc_map: dict[str, object] = {}
        dept_map: dict[str, object] = {}

        for label, model, target in (
            ("company", Company, comp_map),
            ("location", Location, loc_map),
            ("department", Department, dept_map),
        ):
            for row in (await db.scalars(select(model))).all():
                target[normalize(row.code)] = row.id
                target[normalize(row.name)] = row.id

        for alias, code in COMPANY_ALIASES.items():
            comp_map.setdefault(alias, comp_map.get(code))
        for alias, code in LOCATION_ALIASES.items():
            loc_map.setdefault(alias, loc_map.get(code))
        for alias, code in DEPT_ALIASES.items():
            dept_map.setdefault(alias, dept_map.get(code))

        existing_by_id = {
            e.employee_id: e for e in (await db.scalars(select(Employee))).all()
        }
        existing_email_owner = {
            e.email.lower(): e.employee_id for e in existing_by_id.values() if e.email
        }

        seen_ids: set[str] = set()
        seen_emails: dict[str, str] = {}
        reconciliation: list[dict] = []
        valid_rows: list[dict] = []

        for row_num, row in enumerate(frame.to_dict("records"), 2):
            emp_id = _clean_id(row.get("employee_id"))
            full_name = format_person_name_last_first(_clean_text(row.get("full_name")))
            email = _clean_email(row.get("email"))
            if not emp_id and not full_name:
                continue

            if not ID_RE.match(emp_id):
                reconciliation.append(
                    {
                        "row": row_num,
                        "issue": "invalid_employee_id",
                        "employee_id": emp_id,
                        "full_name": full_name,
                        "email": email or "",
                        "detail": "Employee ID must be 1-50 ASCII digits",
                    }
                )
                continue

            if emp_id in seen_ids:
                reconciliation.append(
                    {
                        "row": row_num,
                        "issue": "duplicate_employee_id_in_file",
                        "employee_id": emp_id,
                        "full_name": full_name,
                        "email": email or "",
                        "detail": "Duplicate employee_id in sheet",
                    }
                )
                continue
            seen_ids.add(emp_id)

            if len(full_name) < 2:
                reconciliation.append(
                    {
                        "row": row_num,
                        "issue": "invalid_full_name",
                        "employee_id": emp_id,
                        "full_name": full_name,
                        "email": email or "",
                        "detail": "full_name must be at least 2 characters",
                    }
                )
                continue

            if email is None:
                reconciliation.append(
                    {
                        "row": row_num,
                        "issue": "missing_email",
                        "employee_id": emp_id,
                        "full_name": full_name,
                        "email": "",
                        "detail": "Imported without email; self-service /report disabled until completed",
                    }
                )
            elif not EMAIL_RE.match(email):
                reconciliation.append(
                    {
                        "row": row_num,
                        "issue": "invalid_email_cleared",
                        "employee_id": emp_id,
                        "full_name": full_name,
                        "email": email,
                        "detail": "Invalid email format; cleared to NULL for IT review",
                    }
                )
                email = None
            else:
                file_owner = seen_emails.get(email)
                db_owner = existing_email_owner.get(email)
                if (file_owner and file_owner != emp_id) or (
                    db_owner and db_owner != emp_id
                ):
                    reconciliation.append(
                        {
                            "row": row_num,
                            "issue": "duplicate_email_cleared",
                            "employee_id": emp_id,
                            "full_name": full_name,
                            "email": email,
                            "detail": f"Email already assigned to {file_owner or db_owner}; cleared to NULL",
                        }
                    )
                    email = None
                else:
                    seen_emails[email] = emp_id

            comp_raw = _clean_text(row.get("company"))
            comp_id = (
                comp_map.get(normalize(comp_raw)) if comp_raw else comp_map.get("fs")
            )
            loc_raw = _clean_text(row.get("location"))
            loc_id = loc_map.get(normalize(loc_raw)) if loc_raw else loc_map.get("tbd")
            dept_raw = _clean_text(row.get("department"))
            dept_id = (
                dept_map.get(normalize(dept_raw)) if dept_raw else dept_map.get("ops")
            )
            if not comp_id or not loc_id or not dept_id:
                reconciliation.append(
                    {
                        "row": row_num,
                        "issue": "unknown_scope",
                        "employee_id": emp_id,
                        "full_name": full_name,
                        "email": email or "",
                        "detail": f"Unknown company/location/department ({comp_raw}/{loc_raw}/{dept_raw})",
                    }
                )
                continue

            valid_rows.append(
                {
                    "employee_id": emp_id,
                    "full_name": full_name,
                    "email": email,
                    "company_id": comp_id,
                    "location_id": loc_id,
                    "department_id": dept_id,
                    "is_active": _parse_active(row.get("is_active")),
                }
            )

        inserted = 0
        updated = 0
        if not dry_run and valid_rows:
            scope_pairs = {(r["location_id"], r["department_id"]) for r in valid_rows}
            for loc_id, dept_id in scope_pairs:
                await db.execute(
                    insert(LocationDepartment)
                    .values(location_id=loc_id, department_id=dept_id, is_active=True)
                    .on_conflict_do_nothing()
                )
            await db.flush()

            for item in valid_rows:
                existing = existing_by_id.get(item["employee_id"])
                if existing:
                    existing.full_name = item["full_name"]
                    # Preserve existing DB email if the spreadsheet cell is blank.
                    if item["email"] is not None:
                        existing.email = item["email"]
                    existing.company_id = item["company_id"]
                    existing.location_id = item["location_id"]
                    existing.department_id = item["department_id"]
                    existing.is_active = item["is_active"]
                    await ensure_employee_requester(db, existing)
                    updated += 1
                else:
                    emp = Employee(**item)
                    db.add(emp)
                    await db.flush()
                    await ensure_employee_requester(db, emp)
                    inserted += 1
            await db.commit()
        elif dry_run:
            for item in valid_rows:
                if item["employee_id"] in existing_by_id:
                    updated += 1
                else:
                    inserted += 1

    _write_report(report_out, reconciliation)
    return {
        "inserted": 0 if dry_run else inserted,
        "updated": 0 if dry_run else updated,
        "would_insert": inserted if dry_run else 0,
        "would_update": updated if dry_run else 0,
        "missing_email": sum(
            1 for r in reconciliation if r["issue"] == "missing_email"
        ),
        "issues": len(reconciliation),
        "dry_run": dry_run,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--file", required=True, type=Path)
    parser.add_argument("--sheet", default=None)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--report-out", default=None, type=Path)
    args = parser.parse_args()
    try:
        result = asyncio.run(
            import_directory(
                args.file,
                sheet=args.sheet,
                dry_run=args.dry_run,
                report_out=args.report_out,
            )
        )
    except (ValueError, OSError) as exc:
        parser.error(str(exc))
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
