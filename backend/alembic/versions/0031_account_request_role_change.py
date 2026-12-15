"""Allow role_change account requests and admin target role

Revision ID: 0031_account_request_role_change
Revises: 0030_nullable_email_and_ne_ref
Create Date: 2026-12-15 10:45:00.000000
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0031_account_request_role_change"
down_revision: str | None = "0030_nullable_email_and_ne_ref"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.drop_constraint("ck_account_requests_role", "account_requests", type_="check")
    op.create_check_constraint(
        "ck_account_requests_role",
        "account_requests",
        "role IN ('intern', 'it', 'supervisor', 'admin')",
    )
    op.drop_constraint("ck_account_requests_type", "account_requests", type_="check")
    op.create_check_constraint(
        "ck_account_requests_type",
        "account_requests",
        "request_type IN ('create', 'deactivate', 'role_change')",
    )


def downgrade() -> None:
    op.drop_constraint("ck_account_requests_type", "account_requests", type_="check")
    op.create_check_constraint(
        "ck_account_requests_type",
        "account_requests",
        "request_type IN ('create', 'deactivate')",
    )
    op.drop_constraint("ck_account_requests_role", "account_requests", type_="check")
    op.create_check_constraint(
        "ck_account_requests_role",
        "account_requests",
        "role IN ('intern', 'it', 'supervisor')",
    )
