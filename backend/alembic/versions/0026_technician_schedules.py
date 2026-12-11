"""Add technician_schedules table for standalone branch visits

Revision ID: 0026_technician_schedules
Revises: 0025_ticket_classification_risk
Create Date: 2026-12-10 16:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0026_technician_schedules"
down_revision: str | None = "0025_ticket_classification_risk"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "technician_schedules",
        sa.Column(
            "id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False
        ),
        sa.Column(
            "technician_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "location_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("locations.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("scheduled_date", sa.Date(), nullable=False),
        sa.Column(
            "visit_type",
            sa.String(length=40),
            nullable=False,
            server_default="Branch Visit",
        ),
        sa.Column("notes", sa.String(length=500), nullable=True),
        sa.Column(
            "status",
            sa.String(length=20),
            nullable=False,
            server_default="scheduled",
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
            "status IN ('scheduled', 'completed', 'cancelled')",
            name="ck_technician_schedules_status",
        ),
    )
    op.create_index(
        "ix_technician_schedules_date_status",
        "technician_schedules",
        ["scheduled_date", "status"],
    )
    op.create_index(
        "ix_technician_schedules_tech_date",
        "technician_schedules",
        ["technician_id", "scheduled_date"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_technician_schedules_tech_date", table_name="technician_schedules"
    )
    op.drop_index(
        "ix_technician_schedules_date_status", table_name="technician_schedules"
    )
    op.drop_table("technician_schedules")
