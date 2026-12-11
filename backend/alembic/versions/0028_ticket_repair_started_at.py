"""Add repair_started_at column to tickets

Revision ID: 0028_ticket_repair_started_at
Revises: 0027_schedule_ticket_link
Create Date: 2026-12-11 09:05:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0028_ticket_repair_started_at"
down_revision: str | None = "0027_schedule_ticket_link"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "tickets",
        sa.Column("repair_started_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("tickets", "repair_started_at")
