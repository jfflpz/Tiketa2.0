"""Move Hero Pharma from Departments to Companies and remap references

Revision ID: 0041_hero_pharma_company
Revises: 0040_pilot_12_19_fixes
Create Date: 2026-12-19 09:10:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0041_hero_pharma_company"
down_revision: str | None = "0040_pilot_12_19_fixes"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    conn = op.get_bind()

    # 1. Ensure HERO / Hero Pharma exists in companies
    hero_comp_id = conn.execute(
        sa.text(
            "SELECT id FROM companies WHERE UPPER(code) = 'HERO' OR LOWER(name) = 'hero pharma' LIMIT 1"
        )
    ).scalar()
    if hero_comp_id is None:
        hero_comp_id = conn.execute(
            sa.text(
                """
                INSERT INTO companies (id, code, name, is_active)
                VALUES (gen_random_uuid(), 'HERO', 'Hero Pharma', true)
                RETURNING id
                """
            )
        ).scalar()

    # 2. If HERO department exists, migrate references to company HERO + department N/A and delete it
    hero_dept_id = conn.execute(
        sa.text(
            "SELECT id FROM departments WHERE UPPER(code) = 'HERO' OR LOWER(name) = 'hero pharma' LIMIT 1"
        )
    ).scalar()
    if hero_dept_id is None:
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

    # Ensure composite FK (location_id, department_id) targets exist for N/A
    conn.execute(
        sa.text(
            """
            INSERT INTO location_departments (location_id, department_id, is_default, is_active)
            SELECT DISTINCT loc_id, CAST(:na_id AS uuid), false, true
            FROM (
                SELECT location_id AS loc_id FROM location_departments WHERE department_id = CAST(:hero_dept_id AS uuid)
                UNION
                SELECT location_id AS loc_id FROM tickets WHERE department_id = CAST(:hero_dept_id AS uuid)
                UNION
                SELECT location_id AS loc_id FROM maintenance_plans WHERE department_id = CAST(:hero_dept_id AS uuid)
            ) refs
            WHERE loc_id IS NOT NULL
            ON CONFLICT (location_id, department_id) DO NOTHING
            """
        ),
        {"na_id": na_dept_id, "hero_dept_id": hero_dept_id},
    )

    # Deduplicate maintenance_plans rows that would violate uq_maintenance_scope after remap
    conn.execute(
        sa.text(
            """
            DELETE FROM maintenance_plans mp_hero
            WHERE mp_hero.department_id = CAST(:hero_dept_id AS uuid)
              AND EXISTS (
                  SELECT 1 FROM maintenance_plans mp_na
                  WHERE mp_na.location_id = mp_hero.location_id
                    AND mp_na.department_id = CAST(:na_id AS uuid)
                    AND mp_na.task_code = mp_hero.task_code
                    AND mp_na.month_start = mp_hero.month_start
              )
            """
        ),
        {"na_id": na_dept_id, "hero_dept_id": hero_dept_id},
    )

    # Move records with company_id to company HERO and department N/A
    for table in (
        "tickets",
        "employees",
        "requesters",
        "employee_requests",
        "assets",
    ):
        conn.execute(
            sa.text(
                f"""
                UPDATE {table}
                SET company_id = CAST(:hero_comp_id AS uuid),
                    department_id = CAST(:na_id AS uuid)
                WHERE department_id = CAST(:hero_dept_id AS uuid)
                """
            ),
            {
                "hero_comp_id": hero_comp_id,
                "na_id": na_dept_id,
                "hero_dept_id": hero_dept_id,
            },
        )

    for table in ("maintenance_plans", "past_job_requests"):
        conn.execute(
            sa.text(
                f"UPDATE {table} SET department_id = CAST(:na_id AS uuid) WHERE department_id = CAST(:hero_dept_id AS uuid)"
            ),
            {"na_id": na_dept_id, "hero_dept_id": hero_dept_id},
        )

    conn.execute(
        sa.text(
            "DELETE FROM location_departments WHERE department_id = CAST(:hero_dept_id AS uuid)"
        ),
        {"hero_dept_id": hero_dept_id},
    )
    conn.execute(
        sa.text("DELETE FROM departments WHERE id = CAST(:hero_dept_id AS uuid)"),
        {"hero_dept_id": hero_dept_id},
    )


def downgrade() -> None:
    # Intentionally non-destructive; do not recreate the erroneous HERO department.
    pass
