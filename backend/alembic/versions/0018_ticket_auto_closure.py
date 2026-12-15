"""Add auto_close_at and closure_reason to tickets

Revision ID: 0018_ticket_auto_closure
Revises: 0017_ticket_work_intervals
Create Date: 2026-12-02 11:40:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0018_ticket_auto_closure"
down_revision: str | None = "0017_ticket_work_intervals"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "tickets",
        sa.Column("auto_close_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "tickets",
        sa.Column("closure_reason", sa.String(length=50), nullable=True),
    )
    op.create_index(
        "ix_tickets_auto_close_pending",
        "tickets",
        ["auto_close_at"],
        postgresql_where=sa.text("status = 'RESL' AND auto_close_at IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_index("ix_tickets_auto_close_pending", table_name="tickets")
    op.drop_column("tickets", "closure_reason")
    op.drop_column("tickets", "auto_close_at")
