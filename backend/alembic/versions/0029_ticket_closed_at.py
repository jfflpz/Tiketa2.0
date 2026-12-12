"""Add closed_at column to tickets

Revision ID: 0029_ticket_closed_at
Revises: 0028_ticket_repair_started_at
Create Date: 2026-12-12 10:05:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0029_ticket_closed_at"
down_revision: str | None = "0028_ticket_repair_started_at"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "tickets",
        sa.Column("closed_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.execute(
        "UPDATE tickets SET closed_at = COALESCE(user_confirmed_at, updated_at) "
        "WHERE status = 'CLSD' AND closed_at IS NULL"
    )


def downgrade() -> None:
    op.drop_column("tickets", "closed_at")
