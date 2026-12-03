"""Add persisted ticket classification risk and override provenance

Revision ID: 0025_ticket_classification_risk
Revises: 0024_category_catalog_risk
Create Date: 2026-12-03 11:55:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0025_ticket_classification_risk"
down_revision: str | None = "0024_category_catalog_risk"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "tickets",
        sa.Column("resolved_risk", sa.String(length=20), nullable=True),
    )
    op.add_column(
        "tickets",
        sa.Column("risk_source", sa.String(length=20), nullable=True),
    )
    op.add_column(
        "tickets",
        sa.Column(
            "risk_overridden_by_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "tickets",
        sa.Column("risk_overridden_at", sa.DateTime(timezone=True), nullable=True),
    )
    op.create_check_constraint(
        "ck_tickets_resolved_risk",
        "tickets",
        "resolved_risk IS NULL OR resolved_risk IN ('Low', 'Medium', 'High', 'Critical')",
    )
    op.create_check_constraint(
        "ck_tickets_risk_source",
        "tickets",
        "risk_source IS NULL OR risk_source IN ('explicit', 'inherited', 'missing', 'override')",
    )
    op.create_index("ix_tickets_resolved_risk", "tickets", ["resolved_risk"])


def downgrade() -> None:
    op.drop_index("ix_tickets_resolved_risk", table_name="tickets")
    op.drop_constraint("ck_tickets_risk_source", "tickets", type_="check")
    op.drop_constraint("ck_tickets_resolved_risk", "tickets", type_="check")
    op.drop_column("tickets", "risk_overridden_at")
    op.drop_column("tickets", "risk_overridden_by_id")
    op.drop_column("tickets", "risk_source")
    op.drop_column("tickets", "resolved_risk")
