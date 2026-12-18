"""Add provisional employee ID-pending flags for requesters and employee proposals

Revision ID: 0038_provisional_emp_and_merge
Revises: 0037_past_job_requests
Create Date: 2026-12-18 10:40:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0038_provisional_emp_and_merge"
down_revision: str | None = "0037_past_job_requests"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "requesters",
        sa.Column(
            "is_id_pending",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )

    op.drop_constraint(
        "ck_employee_requests_numeric_id", "employee_requests", type_="check"
    )
    op.drop_index("uq_pending_emp_req_employee_id", table_name="employee_requests")

    op.alter_column(
        "employee_requests",
        "employee_id",
        existing_type=sa.String(length=50),
        nullable=True,
    )
    op.add_column(
        "employee_requests",
        sa.Column(
            "is_id_pending",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.add_column(
        "employee_requests",
        sa.Column(
            "approved_requester_id",
            postgresql.UUID(as_uuid=True),
            nullable=True,
        ),
    )
    op.create_foreign_key(
        "fk_employee_requests_approved_requester",
        "employee_requests",
        "requesters",
        ["approved_requester_id"],
        ["id"],
        ondelete="SET NULL",
    )
    op.create_check_constraint(
        "ck_employee_requests_numeric_id",
        "employee_requests",
        "(is_id_pending = true AND employee_id IS NULL) OR (is_id_pending = false AND employee_id ~ '^[0-9]{1,50}$')",
    )
    op.create_index(
        "uq_pending_emp_req_employee_id",
        "employee_requests",
        ["employee_id"],
        unique=True,
        postgresql_where=sa.text("status = 'pending' AND employee_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_pending_emp_req_employee_id", table_name="employee_requests")
    op.drop_constraint(
        "ck_employee_requests_numeric_id", "employee_requests", type_="check"
    )
    op.drop_constraint(
        "fk_employee_requests_approved_requester",
        "employee_requests",
        type_="foreignkey",
    )
    op.drop_column("employee_requests", "approved_requester_id")
    op.drop_column("employee_requests", "is_id_pending")
    op.execute("DELETE FROM employee_requests WHERE employee_id IS NULL")
    op.alter_column(
        "employee_requests",
        "employee_id",
        existing_type=sa.String(length=50),
        nullable=False,
    )
    op.create_check_constraint(
        "ck_employee_requests_numeric_id",
        "employee_requests",
        "employee_id ~ '^[0-9]{1,50}$'",
    )
    op.create_index(
        "uq_pending_emp_req_employee_id",
        "employee_requests",
        ["employee_id"],
        unique=True,
        postgresql_where=sa.text("status = 'pending'"),
    )
    op.drop_column("requesters", "is_id_pending")
