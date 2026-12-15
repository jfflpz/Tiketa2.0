"""Add assets catalog and additive ticket asset/service_cost links

Revision ID: 0023_assets_and_service_history
Revises: 0022_ticket_delegations
Create Date: 2026-12-03 10:45:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0023_assets_and_service_history"
down_revision: str | None = "0022_ticket_delegations"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "assets",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("asset_tag", sa.String(length=64), nullable=False, unique=True),
        sa.Column("serial_number", sa.String(length=100), nullable=True),
        sa.Column("name", sa.String(length=150), nullable=False),
        sa.Column("asset_type", sa.String(length=50), nullable=False),
        sa.Column("manufacturer", sa.String(length=100), nullable=True),
        sa.Column("model", sa.String(length=120), nullable=True),
        sa.Column(
            "company_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("companies.id"),
            nullable=False,
        ),
        sa.Column(
            "location_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("locations.id"),
            nullable=False,
        ),
        sa.Column(
            "department_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("departments.id"),
            nullable=False,
        ),
        sa.Column(
            "assigned_requester_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("requesters.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("acquired_at", sa.Date(), nullable=True),
        sa.Column("acquisition_cost", sa.Numeric(12, 2), nullable=True),
        sa.Column("warranty_expires_at", sa.Date(), nullable=True),
        sa.Column(
            "status",
            sa.String(length=20),
            nullable=False,
            server_default="active",
        ),
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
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
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.CheckConstraint(
            "status IN ('active', 'maintenance', 'retired')",
            name="ck_assets_status",
        ),
        sa.CheckConstraint(
            "acquisition_cost IS NULL OR acquisition_cost >= 0",
            name="ck_assets_acquisition_cost",
        ),
        sa.CheckConstraint(
            "warranty_expires_at IS NULL OR acquired_at IS NULL "
            "OR warranty_expires_at >= acquired_at",
            name="ck_assets_warranty_dates",
        ),
    )
    op.create_index(
        "ix_assets_scope", "assets", ["company_id", "location_id", "department_id"]
    )
    op.create_index("ix_assets_type_status", "assets", ["asset_type", "status"])
    op.create_index(
        "uq_assets_serial_number",
        "assets",
        ["serial_number"],
        unique=True,
        postgresql_where=sa.text("serial_number IS NOT NULL"),
    )

    op.add_column(
        "tickets",
        sa.Column(
            "asset_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("assets.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "tickets",
        sa.Column("service_cost", sa.Numeric(12, 2), nullable=True),
    )
    op.create_check_constraint(
        "ck_tickets_service_cost",
        "tickets",
        "service_cost IS NULL OR service_cost >= 0",
    )
    op.create_index("ix_tickets_asset_id", "tickets", ["asset_id"])


def downgrade() -> None:
    op.drop_index("ix_tickets_asset_id", table_name="tickets")
    op.drop_constraint("ck_tickets_service_cost", "tickets", type_="check")
    op.drop_column("tickets", "service_cost")
    op.drop_column("tickets", "asset_id")
    op.drop_index("uq_assets_serial_number", table_name="assets")
    op.drop_index("ix_assets_type_status", table_name="assets")
    op.drop_index("ix_assets_scope", table_name="assets")
    op.drop_table("assets")
