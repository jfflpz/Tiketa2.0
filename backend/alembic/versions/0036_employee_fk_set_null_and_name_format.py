"""Set ON DELETE SET NULL on tickets employee FKs and standardize unformatted requester/employee names

Revision ID: 0036_employee_fk_set_null_and_name_format
Revises: 0035_employee_profile_requests
Create Date: 2026-12-16 15:55:00.000000
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

from app.core.names import format_person_name_last_first

revision: str = "0036_emp_fk_and_names"
down_revision: str | None = "0035_employee_profile_requests"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _replace_fk(
    table: str, column: str, ref_table: str, new_name: str, *, ondelete: str | None
) -> None:
    op.execute(
        sa.text(
            f"""
            DO $$
            DECLARE
                fk_name text;
            BEGIN
                SELECT con.conname INTO fk_name
                FROM pg_constraint con
                JOIN pg_class rel ON rel.oid = con.conrelid
                JOIN pg_attribute att ON att.attrelid = rel.oid AND att.attnum = ANY(con.conkey)
                WHERE rel.relname = '{table}'
                  AND con.contype = 'f'
                  AND att.attname = '{column}';
                IF fk_name IS NOT NULL THEN
                    EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', '{table}', fk_name);
                END IF;
            END $$;
            """
        )
    )
    op.create_foreign_key(
        new_name,
        table,
        ref_table,
        [column],
        ["id"],
        ondelete=ondelete,
    )


def upgrade() -> None:
    _replace_fk(
        "tickets",
        "employee_id",
        "employees",
        "fk_tickets_employee_id",
        ondelete="SET NULL",
    )
    _replace_fk(
        "tickets",
        "reporter_employee_id",
        "employees",
        "fk_tickets_reporter_employee_id",
        ondelete="SET NULL",
    )

    conn = op.get_bind()
    for table in ("employees", "requesters", "employee_requests"):
        rows = conn.execute(sa.text(f"SELECT id, full_name FROM {table}")).fetchall()
        for row_id, full_name in rows:
            formatted = format_person_name_last_first(full_name)
            if formatted and formatted != full_name:
                conn.execute(
                    sa.text(f"UPDATE {table} SET full_name = :val WHERE id = :id"),
                    {"val": formatted, "id": row_id},
                )

    ticket_rows = conn.execute(
        sa.text(
            "SELECT id, requester_name, reporter_name, confirmed_by_name FROM tickets"
        )
    ).fetchall()
    for row_id, req_name, rep_name, conf_name in ticket_rows:
        new_req = format_person_name_last_first(req_name) if req_name else req_name
        new_rep = format_person_name_last_first(rep_name) if rep_name else rep_name
        new_conf = format_person_name_last_first(conf_name) if conf_name else conf_name
        if new_req != req_name or new_rep != rep_name or new_conf != conf_name:
            conn.execute(
                sa.text(
                    """
                    UPDATE tickets
                    SET requester_name = :req_name,
                        reporter_name = :rep_name,
                        confirmed_by_name = :conf_name
                    WHERE id = :id
                    """
                ),
                {
                    "req_name": new_req,
                    "rep_name": new_rep,
                    "conf_name": new_conf,
                    "id": row_id,
                },
            )


def downgrade() -> None:
    _replace_fk(
        "tickets",
        "employee_id",
        "employees",
        "tickets_employee_id_fkey",
        ondelete=None,
    )
    _replace_fk(
        "tickets",
        "reporter_employee_id",
        "employees",
        "tickets_reporter_employee_id_fkey",
        ondelete=None,
    )
