"""analytics: hourly rollups + partial indexes for sparse result queries

Revision ID: b7c1e2a9d3f4
Revises: 4411fbf5581e
Create Date: 2026-12-18 12:00:00
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "b7c1e2a9d3f4"
down_revision: Union[str, None] = "4411fbf5581e"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

NBINS = 79  # must match app.services.rollups.NBINS
UUID = postgresql.UUID(as_uuid=True)


def upgrade() -> None:
    cols = [
        sa.Column("workspace_id", UUID, sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False),
        sa.Column("monitor_id", UUID, sa.ForeignKey("monitors.id", ondelete="CASCADE"), nullable=False),
        sa.Column("client_id", UUID, nullable=False),
        sa.Column("project_id", UUID, nullable=False),
        sa.Column("bucket", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status_code", sa.Integer(), nullable=False),  # -1 = no response
        sa.Column("cause", sa.String(40), nullable=False),        # '' unless outcome = down
    ]
    for name in ("checks", "up", "degraded", "failed", "lat_n", "apdex_s", "apdex_t", "bytes_n",
                 "dns_n", "conn_n", "tls_n", "ttfb_n", "xfer_n"):
        cols.append(sa.Column(name, sa.Integer(), nullable=False, server_default="0"))
    for name in ("lat_sum", "bytes_sum", "dns_sum", "conn_sum", "tls_sum", "ttfb_sum", "xfer_sum"):
        cols.append(sa.Column(name, sa.BigInteger(), nullable=False, server_default="0"))
    cols += [
        sa.Column("lat_min", sa.Integer()), sa.Column("lat_max", sa.Integer()),
        sa.Column("bytes_min", sa.BigInteger()), sa.Column("bytes_max", sa.BigInteger()),
    ]
    cols += [sa.Column(f"h{i}", sa.Integer(), nullable=False, server_default="0") for i in range(NBINS)]
    op.create_table(
        "monitor_rollups_hourly", *cols,
        sa.PrimaryKeyConstraint("monitor_id", "bucket", "status_code", "cause", name="pk_monitor_rollups_hourly"),
    )
    op.create_index("ix_rollups_ws_bucket", "monitor_rollups_hourly", ["workspace_id", "bucket"])
    op.create_index("ix_rollups_client_bucket", "monitor_rollups_hourly", ["client_id", "bucket"])
    # sparse raw-row queries: failed checks (SLA spans), change events, failure details
    op.create_index("ix_results_down", "monitor_results", ["workspace_id", "checked_at"],
                    postgresql_where=sa.text("outcome = 'down'"))
    op.create_index("ix_results_changes", "monitor_results", ["workspace_id", "checked_at"],
                    postgresql_where=sa.text("change_severity IN ('warning', 'breaking')"))
    op.create_index("ix_results_failures", "monitor_results", ["monitor_id", "checked_at"],
                    postgresql_where=sa.text("jsonb_array_length(failures) > 0"))
    # backfill from existing results
    from app.services.rollups import rebuild

    rebuild(op.get_bind())  # works with a Connection as well as a Session


def downgrade() -> None:
    op.drop_index("ix_results_failures", table_name="monitor_results")
    op.drop_index("ix_results_changes", table_name="monitor_results")
    op.drop_index("ix_results_down", table_name="monitor_results")
    op.drop_table("monitor_rollups_hourly")
