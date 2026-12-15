"""Add ticket delegations and confirming actor attribution

Revision ID: 0022_ticket_delegations
Revises: 0021_requester_identities
Create Date: 2026-12-03 10:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0022_ticket_delegations"
down_revision: str | None = "0021_requester_identities"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.create_table(
        "ticket_delegations",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "ticket_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("tickets.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "requester_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("requesters.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "delegate_employee_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("employees.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "can_track",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
        sa.Column(
            "can_confirm",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("false"),
        ),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column(
            "granted_by_user_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "granted_by_employee_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("employees.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "can_track = true OR can_confirm = true",
            name="ck_ticket_delegations_permission",
        ),
    )
    op.create_index(
        "ix_ticket_delegations_ticket_delegate",
        "ticket_delegations",
        ["ticket_id", "delegate_employee_id"],
    )
    op.create_index(
        "ix_ticket_delegations_delegate",
        "ticket_delegations",
        ["delegate_employee_id", "revoked_at"],
    )

    op.add_column(
        "tickets",
        sa.Column(
            "confirmed_by_employee_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("employees.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "tickets",
        sa.Column("confirmed_by_name", sa.String(length=150), nullable=True),
    )
    op.add_column(
        "tickets",
        sa.Column(
            "confirmed_via_delegation_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("ticket_delegations.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )


def downgrade() -> None:
    op.drop_column("tickets", "confirmed_via_delegation_id")
    op.drop_column("tickets", "confirmed_by_name")
    op.drop_column("tickets", "confirmed_by_employee_id")
    op.drop_index("ix_ticket_delegations_delegate", table_name="ticket_delegations")
    op.drop_index(
        "ix_ticket_delegations_ticket_delegate", table_name="ticket_delegations"
    )
    op.drop_table("ticket_delegations")
