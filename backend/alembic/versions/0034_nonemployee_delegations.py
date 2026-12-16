"""Allow delegating tickets to recorded non-employee requesters

Revision ID: 0034_nonemployee_delegations
Revises: 0033_pilot_site_na_and_severity
Create Date: 2026-12-16 11:45:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0034_nonemployee_delegations"
down_revision: str | None = "0033_pilot_site_na_and_severity"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.alter_column(
        "ticket_delegations",
        "delegate_employee_id",
        existing_type=sa.UUID(),
        nullable=True,
    )
    op.add_column(
        "ticket_delegations",
        sa.Column(
            "delegate_requester_id",
            sa.UUID(),
            sa.ForeignKey("requesters.id", ondelete="CASCADE"),
            nullable=True,
        ),
    )
    op.create_index(
        "ix_ticket_delegations_delegate_requester",
        "ticket_delegations",
        ["delegate_requester_id", "revoked_at"],
    )
    op.create_check_constraint(
        "ck_ticket_delegations_target",
        "ticket_delegations",
        "delegate_employee_id IS NOT NULL OR delegate_requester_id IS NOT NULL",
    )


def downgrade() -> None:
    op.drop_constraint(
        "ck_ticket_delegations_target",
        "ticket_delegations",
        type_="check",
    )
    op.drop_index(
        "ix_ticket_delegations_delegate_requester",
        table_name="ticket_delegations",
    )
    op.drop_column("ticket_delegations", "delegate_requester_id")
    op.alter_column(
        "ticket_delegations",
        "delegate_employee_id",
        existing_type=sa.UUID(),
        nullable=False,
    )
