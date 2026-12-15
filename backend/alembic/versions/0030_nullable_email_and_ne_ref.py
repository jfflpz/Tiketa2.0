"""Make employee email nullable and index partial unique requester refs

Revision ID: 0030_nullable_email_and_ne_ref
Revises: 0029_ticket_closed_at
Create Date: 2026-12-12 11:00:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0030_nullable_email_and_ne_ref"
down_revision: str | None = "0029_ticket_closed_at"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_index("ix_employees_email", table_name="employees")
    op.alter_column(
        "employees",
        "email",
        existing_type=sa.String(length=150),
        nullable=True,
    )
    op.create_index(
        "uq_employees_email_not_null",
        "employees",
        ["email"],
        unique=True,
        postgresql_where=sa.text("email IS NOT NULL"),
    )
    op.create_index(
        "uq_requesters_external_ref_not_null",
        "requesters",
        ["external_ref"],
        unique=True,
        postgresql_where=sa.text("external_ref IS NOT NULL"),
    )
    op.create_index(
        "uq_requesters_nonemp_email_not_null",
        "requesters",
        ["email"],
        unique=True,
        postgresql_where=sa.text(
            "requester_type = 'nonemployee' AND email IS NOT NULL"
        ),
    )


def downgrade() -> None:
    op.drop_index("uq_requesters_nonemp_email_not_null", table_name="requesters")
    op.drop_index("uq_requesters_external_ref_not_null", table_name="requesters")
    op.drop_index("uq_employees_email_not_null", table_name="employees")
    op.alter_column(
        "employees",
        "email",
        existing_type=sa.String(length=150),
        nullable=False,
    )
    op.create_index("ix_employees_email", "employees", ["email"], unique=True)
