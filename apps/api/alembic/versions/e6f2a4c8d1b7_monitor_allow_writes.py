"""write-method monitors need an explicit confirmation (allow_writes); pause unconfirmed imported ones

Revision ID: e6f2a4c8d1b7
Revises: e5f1c8d3a9b2
Create Date: 2026-12-18 23:30:00
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op

revision: str = "e6f2a4c8d1b7"
down_revision: Union[str, None] = "e5f1c8d3a9b2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

WRITE = "('POST','PUT','PATCH','DELETE')"
NOTE = ("This request changes data (creates/updates/deletes). We won't run it automatically unless you turn it on.")

# A write monitor counts as imported when it was created by the import commit: it carries import
# chaining data, or it was created by the same user just before a "monitors.imported" audit entry.
IMPORTED = f"""
    m.method IN {WRITE} AND (
      m.setup_step IS NOT NULL
      OR (m.setup_auth IS NOT NULL AND m.setup_auth ? 'import_id')
      OR EXISTS (
        SELECT 1 FROM audit_logs a
        WHERE a.workspace_id = m.workspace_id AND a.action = 'monitors.imported'
          AND (a.user_id IS NULL OR m.created_by IS NULL OR a.user_id = m.created_by)
          AND m.created_at BETWEEN a.created_at - interval '10 minutes' AND a.created_at + interval '5 seconds'
      )
    )
"""


def upgrade() -> None:
    op.add_column("monitors", sa.Column("allow_writes", sa.Boolean(), server_default=sa.text("false"), nullable=False))
    # Monitors built by hand in the wizard: the user picked the method and wrote the body themselves,
    # and they have been running that way. Keep them running (confirmed).
    op.execute(f"UPDATE monitors m SET allow_writes = true WHERE m.method IN {WRITE} AND NOT ({IMPORTED})")
    # Imported write monitors were never confirmed: pause them so they stop changing data.
    op.execute(
        sa.text(
            f"""
            UPDATE monitors m SET is_paused = true, status = 'paused', next_check_at = NULL,
                   setup_note = :note
            WHERE {IMPORTED} AND m.archived_at IS NULL
            """
        ).bindparams(note=NOTE)
    )
    op.execute(
        "DELETE FROM scheduled_jobs j USING monitors m WHERE j.monitor_id = m.id AND j.status = 'queued' "
        f"AND m.method IN {WRITE} AND m.allow_writes = false"
    )


def downgrade() -> None:
    op.drop_column("monitors", "allow_writes")
