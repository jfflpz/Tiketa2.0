"""Add past_job_requests validation table for IT Support & Intern past job proposals

Revision ID: 0037_past_job_requests
Revises: 0036_emp_fk_and_names
Create Date: 2026-12-18 09:10:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0037_past_job_requests"
down_revision: str | None = "0036_emp_fk_and_names"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "past_job_requests",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("employee_id", sa.String(length=50), nullable=True),
        sa.Column("requester_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("requester_name", sa.String(length=150), nullable=True),
        sa.Column("location_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("department_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("site_location", sa.String(length=150), nullable=True),
        sa.Column("task_code", sa.String(length=50), nullable=True),
        sa.Column("subcategory_code", sa.String(length=50), nullable=True),
        sa.Column("mode", sa.String(length=20), nullable=True),
        sa.Column("assigned_tech_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("date_started", sa.Date(), nullable=True),
        sa.Column("time_started", sa.Time(), nullable=True),
        sa.Column("date_finished", sa.Date(), nullable=True),
        sa.Column("time_finished", sa.Time(), nullable=True),
        sa.Column("description_enc", sa.Text(), nullable=False),
        sa.Column("resolution_notes_enc", sa.Text(), nullable=True),
        sa.Column(
            "status",
            sa.String(length=20),
            server_default="pending",
            nullable=False,
        ),
        sa.Column("rejection_reason", sa.Text(), nullable=True),
        sa.Column("submitted_by_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("reviewed_by_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("reviewed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("approved_ticket_id", postgresql.UUID(as_uuid=True), nullable=True),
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
            "status IN ('pending', 'approved', 'rejected')",
            name="ck_past_job_requests_status",
        ),
        sa.ForeignKeyConstraint(
            ["requester_id"], ["requesters.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(["location_id"], ["locations.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(
            ["department_id"], ["departments.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(
            ["assigned_tech_id"], ["users.id"], ondelete="SET NULL"
        ),
        sa.ForeignKeyConstraint(["submitted_by_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["reviewed_by_id"], ["users.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(
            ["approved_ticket_id"], ["tickets.id"], ondelete="SET NULL"
        ),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_past_job_requests_status",
        "past_job_requests",
        ["status"],
        unique=False,
    )
    op.create_index(
        "ix_past_job_requests_submitted_by",
        "past_job_requests",
        ["submitted_by_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_past_job_requests_submitted_by", table_name="past_job_requests")
    op.drop_index("ix_past_job_requests_status", table_name="past_job_requests")
    op.drop_table("past_job_requests")
