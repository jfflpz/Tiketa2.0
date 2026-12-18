"""Add tickets.site_location, remap Critical category defaults, and seed N/A department/category

Revision ID: 0033_pilot_site_na_and_severity
Revises: 0032_user_dept_ticket_cascades
Create Date: 2026-12-16 09:45:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0033_pilot_site_na_and_severity"
down_revision: str | None = "0032_user_dept_ticket_cascades"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "tickets", sa.Column("site_location", sa.String(length=150), nullable=True)
    )
    op.execute(
        sa.text(
            "UPDATE task_categories SET default_risk = 'High' WHERE default_risk = 'Critical'"
        )
    )
    op.execute(
        sa.text(
            """
            INSERT INTO task_categories (code, name, parent_code, default_risk, is_active)
            VALUES ('NA', 'N/A', NULL, NULL, true)
            ON CONFLICT (code) DO NOTHING
            """
        )
    )
    op.execute(
        sa.text(
            """
            INSERT INTO departments (id, code, name, is_active)
            VALUES (gen_random_uuid(), 'N/A', 'N/A', true)
            ON CONFLICT (code) DO NOTHING
            """
        )
    )
    op.execute(
        sa.text(
            """
            INSERT INTO location_departments (location_id, department_id, is_default, is_active)
            SELECT l.id, d.id, false, true
            FROM locations l
            CROSS JOIN departments d
            WHERE d.code = 'N/A'
            ON CONFLICT (location_id, department_id) DO NOTHING
            """
        )
    )


def downgrade() -> None:
    op.drop_column("tickets", "site_location")
