"""Add employee_requests validation table for IT Support & Intern employee profile proposals

Revision ID: 0035_employee_profile_requests
Revises: 0034_nonemployee_delegations
Create Date: 2026-12-16 13:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0035_employee_profile_requests"
down_revision: str | None = "0034_nonemployee_delegations"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "employee_requests",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("employee_id", sa.String(length=50), nullable=False),
        sa.Column("full_name", sa.String(length=150), nullable=False),
        sa.Column("email", sa.String(length=150), nullable=True),
        sa.Column("company_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("location_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("department_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "status",
            sa.String(length=20),
            server_default="pending",
            nullable=False,
        ),
        sa.Column("rejection_reason", sa.Text(), nullable=True),
        sa.Column("requested_by_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("reviewed_by_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("approved_employee_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.CheckConstraint(
            "employee_id ~ '^[0-9]{1,50}$'",
            name="ck_employee_requests_numeric_id",
        ),
        sa.CheckConstraint(
            "status IN ('pending', 'approved', 'rejected')",
            name="ck_employee_requests_status",
        ),
        sa.ForeignKeyConstraint(["company_id"], ["companies.id"]),
        sa.ForeignKeyConstraint(["location_id"], ["locations.id"]),
        sa.ForeignKeyConstraint(["department_id"], ["departments.id"]),
        sa.ForeignKeyConstraint(
            ["location_id", "department_id"],
            ["location_departments.location_id", "location_departments.department_id"],
        ),
        sa.ForeignKeyConstraint(["requested_by_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["reviewed_by_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(
            ["approved_employee_id"], ["employees.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_employee_requests_employee_id",
        "employee_requests",
        ["employee_id"],
        unique=False,
    )
    op.create_index(
        "ix_employee_requests_email",
        "employee_requests",
        ["email"],
        unique=False,
    )
    op.create_index(
        "ix_employee_requests_status",
        "employee_requests",
        ["status"],
        unique=False,
    )
    op.create_index(
        "uq_pending_emp_req_employee_id",
        "employee_requests",
        ["employee_id"],
        unique=True,
        postgresql_where=sa.text("status = 'pending'"),
    )
    op.create_index(
        "uq_pending_emp_req_email",
        "employee_requests",
        [sa.text("lower(email)")],
        unique=True,
        postgresql_where=sa.text("status = 'pending' AND email IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_pending_emp_req_email", table_name="employee_requests")
    op.drop_index("uq_pending_emp_req_employee_id", table_name="employee_requests")
    op.drop_index("ix_employee_requests_status", table_name="employee_requests")
    op.drop_index("ix_employee_requests_email", table_name="employee_requests")
    op.drop_index("ix_employee_requests_employee_id", table_name="employee_requests")
    op.drop_table("employee_requests")
