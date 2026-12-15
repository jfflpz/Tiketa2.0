"""Add staff_title to users and account_requests

Revision ID: 0015_staff_title
Revises: 0014_users_custom_permissions
Create Date: 2026-12-01 15:15:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0015_staff_title"
down_revision: str | None = "0014_users_custom_permissions"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("staff_title", sa.String(length=80), nullable=True),
    )
    op.add_column(
        "account_requests",
        sa.Column("staff_title", sa.String(length=80), nullable=True),
    )


def downgrade() -> None:
    op.drop_column("account_requests", "staff_title")
    op.drop_column("users", "staff_title")
