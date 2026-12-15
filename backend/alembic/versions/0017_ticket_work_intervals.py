"""Add ticket_work_intervals and pause/active-labor columns on tickets

Revision ID: 0017_ticket_work_intervals
Revises: 0016_ticket_events
Create Date: 2026-12-02 08:40:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0017_ticket_work_intervals"
down_revision: str | None = "0016_ticket_events"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "tickets",
        sa.Column(
            "is_paused",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
    )
    op.add_column(
        "tickets",
        sa.Column("paused_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "tickets",
        sa.Column("active_labor_seconds", sa.Integer(), nullable=True),
    )
    op.add_column(
        "tickets",
        sa.Column("elapsed_seconds", sa.Integer(), nullable=True),
    )

    op.create_table(
        "ticket_work_intervals",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "ticket_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("tickets.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "technician_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("ended_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("pause_reason", sa.String(length=250), nullable=True),
    )
    op.create_index(
        "ix_ticket_work_intervals_ticket",
        "ticket_work_intervals",
        ["ticket_id", "started_at"],
    )
    op.create_index(
        "uq_ticket_open_interval",
        "ticket_work_intervals",
        ["ticket_id"],
        unique=True,
        postgresql_where=sa.text("ended_at IS NULL"),
    )


def downgrade() -> None:
    op.drop_index("uq_ticket_open_interval", table_name="ticket_work_intervals")
    op.drop_index("ix_ticket_work_intervals_ticket", table_name="ticket_work_intervals")
    op.drop_table("ticket_work_intervals")
    op.drop_column("tickets", "elapsed_seconds")
    op.drop_column("tickets", "active_labor_seconds")
    op.drop_column("tickets", "paused_at")
    op.drop_column("tickets", "is_paused")
