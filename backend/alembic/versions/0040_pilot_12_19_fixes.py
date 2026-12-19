"""Standardize IT user names to Last, First MI. and remove ATTI department globally

Revision ID: 0040_pilot_12_19_fixes
Revises: 0039_requester_merge_logs
Create Date: 2026-12-19 08:55:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from app.core.names import format_person_name_last_first

revision: str = "0040_pilot_12_19_fixes"
down_revision: str | None = "0039_requester_merge_logs"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    conn = op.get_bind()

    # 0. Track whether a planned site visit was completed even if ticket repair continues
    op.add_column(
        "tickets",
        sa.Column("visit_completed_at", sa.DateTime(timezone=True), nullable=True),
    )

    # 1. Standardize IT personnel names in users and account_requests (skipping system placeholders)
    for table in ("users", "account_requests"):
        rows = conn.execute(sa.text(f"SELECT id, full_name FROM {table}")).fetchall()
        for row_id, full_name in rows:
            if not full_name:
                continue
            formatted = format_person_name_last_first(full_name)
            if formatted and formatted != full_name:
                conn.execute(
                    sa.text(f"UPDATE {table} SET full_name = :val WHERE id = :id"),
                    {"val": formatted, "id": row_id},
                )

    # 2. Remove erroneous 'ATTI' department globally (ATTI is a Company, not a Department)
    atti_dept_id = conn.execute(
        sa.text("SELECT id FROM departments WHERE UPPER(code) = 'ATTI' LIMIT 1")
    ).scalar()
    if atti_dept_id is None:
        return

    na_dept_id = conn.execute(
        sa.text("SELECT id FROM departments WHERE UPPER(code) IN ('N/A', 'NA') LIMIT 1")
    ).scalar()
    if na_dept_id is None:
        na_dept_id = conn.execute(
            sa.text(
                """
                INSERT INTO departments (id, code, name, is_active)
                VALUES (gen_random_uuid(), 'N/A', 'N/A', true)
                RETURNING id
                """
            )
        ).scalar()

    # Ensure every location referencing ATTI also has an active N/A mapping for composite FKs
    conn.execute(
        sa.text(
            """
            INSERT INTO location_departments (location_id, department_id, is_default, is_active)
            SELECT DISTINCT loc_id, CAST(:na_id AS uuid), false, true
            FROM (
                SELECT location_id AS loc_id FROM location_departments WHERE department_id = CAST(:atti_id AS uuid)
                UNION
                SELECT location_id AS loc_id FROM tickets WHERE department_id = CAST(:atti_id AS uuid)
                UNION
                SELECT location_id AS loc_id FROM maintenance_plans WHERE department_id = CAST(:atti_id AS uuid)
            ) refs
            WHERE loc_id IS NOT NULL
            ON CONFLICT (location_id, department_id) DO NOTHING
            """
        ),
        {"na_id": na_dept_id, "atti_id": atti_dept_id},
    )

    # Deduplicate maintenance_plans rows that would violate uq_maintenance_scope after remap
    conn.execute(
        sa.text(
            """
            DELETE FROM maintenance_plans mp_atti
            WHERE mp_atti.department_id = CAST(:atti_id AS uuid)
              AND EXISTS (
                  SELECT 1 FROM maintenance_plans mp_na
                  WHERE mp_na.location_id = mp_atti.location_id
                    AND mp_na.department_id = CAST(:na_id AS uuid)
                    AND mp_na.task_code = mp_atti.task_code
                    AND mp_na.month_start = mp_atti.month_start
              )
            """
        ),
        {"na_id": na_dept_id, "atti_id": atti_dept_id},
    )

    for table in (
        "tickets",
        "maintenance_plans",
        "employees",
        "requesters",
        "employee_requests",
        "assets",
        "past_job_requests",
    ):
        conn.execute(
            sa.text(
                f"UPDATE {table} SET department_id = CAST(:na_id AS uuid) WHERE department_id = CAST(:atti_id AS uuid)"
            ),
            {"na_id": na_dept_id, "atti_id": atti_dept_id},
        )

    conn.execute(
        sa.text(
            "DELETE FROM location_departments WHERE department_id = CAST(:atti_id AS uuid)"
        ),
        {"atti_id": atti_dept_id},
    )
    conn.execute(
        sa.text("DELETE FROM departments WHERE id = CAST(:atti_id AS uuid)"),
        {"atti_id": atti_dept_id},
    )


def downgrade() -> None:
    op.drop_column("tickets", "visit_completed_at")
    # Name formatting and department reassignment are intentionally non-destructive;
    # do not recreate the erroneous ATTI department on downgrade.
