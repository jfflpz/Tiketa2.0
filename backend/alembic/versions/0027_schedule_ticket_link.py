"""Link technician_schedules to created workbench ticket

Revision ID: 0027_schedule_ticket_link
Revises: 0026_technician_schedules
Create Date: 2026-12-11 08:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0027_schedule_ticket_link"
down_revision: str | None = "0026_technician_schedules"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "technician_schedules",
        sa.Column(
            "ticket_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("tickets.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.create_index(
        "ix_technician_schedules_ticket_id",
        "technician_schedules",
        ["ticket_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_technician_schedules_ticket_id", table_name="technician_schedules"
    )
    op.drop_column("technician_schedules", "ticket_id")
