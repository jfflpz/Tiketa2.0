"""Add requesters table and separate ticket requester/reporter columns

Revision ID: 0021_requester_identities
Revises: 0020_calendar_reschedule
Create Date: 2026-12-03 08:40:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0021_requester_identities"
down_revision: str | None = "0020_calendar_reschedule"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "requesters",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("requester_type", sa.String(length=20), nullable=False),
        sa.Column(
            "employee_record_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("employees.id", ondelete="SET NULL"),
            nullable=True,
            unique=True,
        ),
        sa.Column("external_ref", sa.String(length=80), nullable=True),
        sa.Column("full_name", sa.String(length=150), nullable=False),
        sa.Column("email", sa.String(length=150), nullable=True),
        sa.Column(
            "company_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("companies.id"),
            nullable=False,
        ),
        sa.Column(
            "location_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("locations.id"),
            nullable=False,
        ),
        sa.Column(
            "department_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("departments.id"),
            nullable=False,
        ),
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column(
            "created_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "requester_type IN ('employee', 'nonemployee')",
            name="ck_requesters_type",
        ),
    )
    op.create_index("ix_requesters_email", "requesters", ["email"])
    op.create_index("ix_requesters_full_name", "requesters", ["full_name"])

    op.add_column(
        "tickets",
        sa.Column(
            "requester_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("requesters.id"),
            nullable=True,
        ),
    )
    op.add_column(
        "tickets",
        sa.Column(
            "reporter_employee_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("employees.id"),
            nullable=True,
        ),
    )
    op.add_column(
        "tickets",
        sa.Column("reporter_name", sa.String(length=150), nullable=True),
    )
    op.create_index("ix_tickets_requester_id", "tickets", ["requester_id"])

    # Backfill verified employee requesters & employee-linked tickets only (never merge name-only history)
    op.execute(
        """
        INSERT INTO requesters (
            id, requester_type, employee_record_id, full_name, email,
            company_id, location_id, department_id, is_active, created_at, updated_at
        )
        SELECT
            gen_random_uuid(), 'employee', id, full_name, lower(email),
            company_id, location_id, department_id, is_active, created_at, updated_at
        FROM employees
        ON CONFLICT (employee_record_id) DO NOTHING
        """
    )
    op.execute(
        """
        UPDATE tickets t
        SET requester_id = r.id
        FROM requesters r
        WHERE t.employee_id IS NOT NULL AND r.employee_record_id = t.employee_id
        """
    )


def downgrade() -> None:
    op.drop_index("ix_tickets_requester_id", table_name="tickets")
    op.drop_column("tickets", "reporter_name")
    op.drop_column("tickets", "reporter_employee_id")
    op.drop_column("tickets", "requester_id")
    op.drop_index("ix_requesters_full_name", table_name="requesters")
    op.drop_index("ix_requesters_email", table_name="requesters")
    op.drop_table("requesters")
