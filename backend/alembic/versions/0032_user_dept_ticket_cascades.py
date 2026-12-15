"""Add users.department and cascade ticket child foreign keys

Revision ID: 0032_user_dept_ticket_cascades
Revises: 0031_account_request_role_change
Create Date: 2026-12-15 13:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0032_user_dept_ticket_cascades"
down_revision: str | None = "0031_account_request_role_change"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

CASCADE_TABLES = ("ticket_technicians", "ticket_comments", "ticket_attachments")


def _replace_ticket_fk(table_name: str, *, ondelete: str | None) -> None:
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    for fk in inspector.get_foreign_keys(table_name):
        if fk.get("referred_table") == "tickets" and fk.get("constrained_columns") == [
            "ticket_id"
        ]:
            name = fk.get("name")
            if name:
                op.drop_constraint(name, table_name, type_="foreignkey")
    op.create_foreign_key(
        f"fk_{table_name}_ticket_id_tickets",
        table_name,
        "tickets",
        ["ticket_id"],
        ["id"],
        ondelete=ondelete,
    )


def upgrade() -> None:
    op.add_column(
        "users", sa.Column("department", sa.String(length=100), nullable=True)
    )
    for table_name in CASCADE_TABLES:
        _replace_ticket_fk(table_name, ondelete="CASCADE")


def downgrade() -> None:
    for table_name in reversed(CASCADE_TABLES):
        _replace_ticket_fk(table_name, ondelete=None)
    op.drop_column("users", "department")
