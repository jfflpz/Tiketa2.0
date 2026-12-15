"""Add manual staff availability fields to users

Revision ID: 0019_staff_availability
Revises: 0018_ticket_auto_closure
Create Date: 2026-12-02 15:50:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0019_staff_availability"
down_revision: str | None = "0018_ticket_auto_closure"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column(
            "availability_status",
            sa.String(length=20),
            nullable=False,
            server_default="available",
        ),
    )
    op.add_column(
        "users",
        sa.Column("availability_note", sa.String(length=250), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column("availability_updated_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column(
        "users",
        sa.Column(
            "availability_updated_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_check_constraint(
        "ck_users_availability_status",
        "users",
        "availability_status IN ('available', 'busy', 'on_leave', 'off_duty')",
    )


def downgrade() -> None:
    op.drop_constraint("ck_users_availability_status", "users", type_="check")
    op.drop_column("users", "availability_updated_by_id")
    op.drop_column("users", "availability_updated_at")
    op.drop_column("users", "availability_note")
    op.drop_column("users", "availability_status")
