"""failure diagnosis: monitor_results.diagnosis, incidents.root_cause/latest_cause, incident_events.data

Revision ID: e5f1c8d3a9b2
Revises: d4e9a7c2b1f0
Create Date: 2026-12-18 21:00:00
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "e5f1c8d3a9b2"
down_revision: Union[str, None] = "d4e9a7c2b1f0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column("monitor_results", sa.Column("diagnosis", postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.add_column("incidents", sa.Column("root_cause", postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.add_column("incidents", sa.Column("latest_cause", postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.add_column("incident_events", sa.Column("data", postgresql.JSONB(astext_type=sa.Text()), nullable=True))


def downgrade() -> None:
    op.drop_column("incident_events", "data")
    op.drop_column("incidents", "latest_cause")
    op.drop_column("incidents", "root_cause")
    op.drop_column("monitor_results", "diagnosis")
