"""Add scheduled_date to tickets and reschedule_requests table

Revision ID: 0020_calendar_reschedule
Revises: 0019_staff_availability
Create Date: 2026-12-03 08:10:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0020_calendar_reschedule"
down_revision: str | None = "0019_staff_availability"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column("tickets", sa.Column("scheduled_date", sa.Date(), nullable=True))
    op.create_index("ix_tickets_scheduled_date", "tickets", ["scheduled_date"])

    op.create_table(
        "reschedule_requests",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "ticket_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("tickets.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "requester_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "assignee_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("original_date", sa.Date(), nullable=True),
        sa.Column("proposed_date", sa.Date(), nullable=False),
        sa.Column("reason", sa.String(length=250), nullable=True),
        sa.Column(
            "status",
            sa.String(length=20),
            nullable=False,
            server_default="pending",
        ),
        sa.Column(
            "decision_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("decision_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("decision_note", sa.String(length=250), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "status IN ('pending', 'approved', 'rejected', 'cancelled')",
            name="ck_reschedule_requests_status",
        ),
    )
    op.create_index(
        "ix_reschedule_requests_status_created",
        "reschedule_requests",
        ["status", "created_at"],
    )
    op.create_index(
        "uq_reschedule_pending_ticket",
        "reschedule_requests",
        ["ticket_id"],
        unique=True,
        postgresql_where=sa.text("status = 'pending'"),
    )


def downgrade() -> None:
    op.drop_index("uq_reschedule_pending_ticket", table_name="reschedule_requests")
    op.drop_index(
        "ix_reschedule_requests_status_created", table_name="reschedule_requests"
    )
    op.drop_table("reschedule_requests")
    op.drop_index("ix_tickets_scheduled_date", table_name="tickets")
    op.drop_column("tickets", "scheduled_date")
