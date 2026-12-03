"""Extend task_categories with parent_code, default_risk, is_active, and audit events

Revision ID: 0024_category_catalog_risk
Revises: 0023_assets_and_service_history
Create Date: 2026-12-03 11:30:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "0024_category_catalog_risk"
down_revision: str | None = "0023_assets_and_service_history"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

PARENT_RISK_DEFAULTS = (
    ("SRV-ASSESS", "Critical"),
    ("NET-CFG", "High"),
    ("PRN-TS", "High"),
    ("PC-HW-REP", "High"),
    ("PC-TS", "Medium"),
    ("SW-ASST", "Medium"),
    ("PRN-NET", "Medium"),
    ("PC-SETUP", "Medium"),
    ("PRN-SETUP", "Medium"),
    ("PC-ASSESS", "Low"),
    ("PERIPH-REP", "Low"),
    ("PC-PMS", "Low"),
    ("PRN-PMS", "Low"),
    ("TAB-SETUP", "Low"),
)

SUBCATEGORIES = (
    ("NET-CFG-OUT", "Network Outage / Down Link", "NET-CFG", "Critical"),
    ("NET-CFG-WIFI", "Wi-Fi / Access Point Issue", "NET-CFG", None),
    ("SRV-ASSESS-DOWN", "Critical Server Unreachable", "SRV-ASSESS", None),
    ("SRV-ASSESS-BACKUP", "Backup & Storage Check", "SRV-ASSESS", "High"),
    ("PRN-TS-JAM", "Paper Jam / Roller Issue", "PRN-TS", "Medium"),
    ("PRN-TS-POS", "Booth / POS Receipt Printer Down", "PRN-TS", "Critical"),
    ("PC-TS-BOOT", "OS / Boot Failure", "PC-TS", "High"),
    ("PC-TS-PERF", "Slow Performance / Hang", "PC-TS", None),
    ("SW-ASST-ACC", "Line-of-Business App Access / Error", "SW-ASST", "High"),
    ("SW-ASST-OFF", "Office / Productivity App Help", "SW-ASST", "Low"),
)


def upgrade() -> None:
    op.add_column(
        "task_categories",
        sa.Column(
            "parent_code",
            sa.String(length=50),
            sa.ForeignKey("task_categories.code", ondelete="RESTRICT"),
            nullable=True,
        ),
    )
    op.add_column(
        "task_categories",
        sa.Column("default_risk", sa.String(length=20), nullable=True),
    )
    op.add_column(
        "task_categories",
        sa.Column(
            "is_active",
            sa.Boolean(),
            nullable=False,
            server_default=sa.text("true"),
        ),
    )
    op.add_column(
        "task_categories",
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    op.add_column(
        "task_categories",
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    op.create_check_constraint(
        "ck_task_categories_default_risk",
        "task_categories",
        "default_risk IS NULL OR default_risk IN ('Low', 'Medium', 'High', 'Critical')",
    )
    op.create_check_constraint(
        "ck_task_categories_not_self_parent",
        "task_categories",
        "parent_code IS NULL OR parent_code <> code",
    )
    op.create_index(
        "ix_task_categories_parent_code", "task_categories", ["parent_code"]
    )

    op.create_table(
        "task_category_events",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "category_code",
            sa.String(length=50),
            sa.ForeignKey("task_categories.code", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "actor_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("actor_name", sa.String(length=150), nullable=False),
        sa.Column("actor_role", sa.String(length=30), nullable=False),
        sa.Column("event_type", sa.String(length=50), nullable=False),
        sa.Column(
            "changes",
            sa.JSON().with_variant(postgresql.JSONB(), "postgresql"),
            nullable=False,
            server_default=sa.text("'{}'"),
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_task_category_events_code_created",
        "task_category_events",
        ["category_code", "created_at", "id"],
    )

    conn = op.get_bind()
    for code, risk in PARENT_RISK_DEFAULTS:
        conn.execute(
            sa.text(
                "UPDATE task_categories SET default_risk = :risk "
                "WHERE code = :code AND default_risk IS NULL"
            ),
            {"code": code, "risk": risk},
        )
        existing_codes = {
            row[0]
            for row in conn.execute(sa.text("SELECT code FROM task_categories")).all()
        }
    for code, name, parent_code, risk in SUBCATEGORIES:
        if parent_code in existing_codes:
            conn.execute(
                sa.text(
                    "INSERT INTO task_categories "
                    "(code, name, parent_code, default_risk, is_active) "
                    "VALUES (:code, :name, :parent_code, :risk, true) "
                    "ON CONFLICT (code) DO NOTHING"
                ),
                {
                    "code": code,
                    "name": name,
                    "parent_code": parent_code,
                    "risk": risk,
                },
            )


def downgrade() -> None:
    op.drop_index(
        "ix_task_category_events_code_created", table_name="task_category_events"
    )
    op.drop_table("task_category_events")
    op.drop_index("ix_task_categories_parent_code", table_name="task_categories")
    op.drop_constraint(
        "ck_task_categories_not_self_parent", "task_categories", type_="check"
    )
    op.drop_constraint(
        "ck_task_categories_default_risk", "task_categories", type_="check"
    )
    op.drop_column("task_categories", "updated_at")
    op.drop_column("task_categories", "created_at")
    op.drop_column("task_categories", "is_active")
    op.drop_column("task_categories", "default_risk")
    op.drop_column("task_categories", "parent_code")
