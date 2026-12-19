"""Add pause reminder timestamps on tickets and push_subscriptions table

Revision ID: 0042_pause_reminders_and_push
Revises: 0041_hero_pharma_company
Create Date: 2026-12-19 10:05:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0042_pause_reminders_and_push"
down_revision: str | None = "0041_hero_pharma_company"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "tickets",
        sa.Column(
            "pause_reminder_30m_sent_at", sa.DateTime(timezone=True), nullable=True
        ),
    )
    op.add_column(
        "tickets",
        sa.Column(
            "pause_reminder_60m_sent_at", sa.DateTime(timezone=True), nullable=True
        ),
    )

    op.create_table(
        "push_subscriptions",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("endpoint", sa.Text(), nullable=False),
        sa.Column("p256dh", sa.String(length=255), nullable=False),
        sa.Column("auth", sa.String(length=255), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.text("now()"),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint("endpoint"),
    )
    op.create_index(
        "ix_push_subscriptions_user_id",
        "push_subscriptions",
        ["user_id"],
        unique=False,
    )


def downgrade() -> None:
    op.drop_index("ix_push_subscriptions_user_id", table_name="push_subscriptions")
    op.drop_table("push_subscriptions")
    op.drop_column("tickets", "pause_reminder_60m_sent_at")
    op.drop_column("tickets", "pause_reminder_30m_sent_at")
