"""real payment providers, TOTP 2FA, account/workspace soft delete

Revision ID: b2c6d8e0f1a3
Revises: e5f1c8d3a9b2
Create Date: 2026-12-18 23:00:00
"""
from typing import Sequence, Union

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision: str = "b2c6d8e0f1a3"
down_revision: Union[str, None] = "e5f1c8d3a9b2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TZ = sa.DateTime(timezone=True)


def upgrade() -> None:
    # users: 2FA + soft delete
    op.add_column("users", sa.Column("totp_secret_encrypted", sa.Text(), nullable=True))
    op.add_column("users", sa.Column("totp_enabled_at", TZ, nullable=True))
    op.add_column("users", sa.Column("totp_last_step", sa.BigInteger(), nullable=True))
    op.add_column("users", sa.Column("deleted_at", TZ, nullable=True))
    op.add_column("users", sa.Column("purge_after", TZ, nullable=True))
    op.create_table(
        "user_recovery_codes",
        sa.Column("id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("code_hash", sa.String(length=64), nullable=False),
        sa.Column("used_at", TZ, nullable=True),
        sa.Column("created_at", TZ, nullable=False),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], name=op.f("fk_user_recovery_codes_user_id_users"), ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id", name=op.f("pk_user_recovery_codes")),
    )
    op.create_index(op.f("ix_user_recovery_codes_user_id"), "user_recovery_codes", ["user_id"], unique=False)

    # workspaces: soft delete
    op.add_column("workspaces", sa.Column("deleted_at", TZ, nullable=True))
    op.add_column("workspaces", sa.Column("purge_after", TZ, nullable=True))

    # billing: real providers
    op.add_column("subscriptions", sa.Column("provider_customer_id", sa.String(length=120), nullable=True))
    op.add_column("subscriptions", sa.Column("last_event_at", TZ, nullable=True))
    # downgrades / annual->monthly are scheduled for the end of the paid period
    op.add_column("subscriptions", sa.Column("pending_plan_code", sa.String(length=32), nullable=True))
    op.add_column("subscriptions", sa.Column("pending_billing_cycle", sa.String(length=16), nullable=True))
    # billing profile (invoice recipient + GST/VAT id)
    op.add_column("subscriptions", sa.Column("billing_profile", postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.add_column("checkout_sessions", sa.Column("credit_amount", sa.Integer(), nullable=True))
    op.add_column("invoices", sa.Column("billing_details", postgresql.JSONB(astext_type=sa.Text()), nullable=True))
    op.add_column("invoices", sa.Column("receipt_url", sa.String(length=1000), nullable=True))
    op.add_column("checkout_sessions", sa.Column("provider", sa.String(length=32), nullable=True))
    op.add_column("checkout_sessions", sa.Column("provider_session_id", sa.String(length=200), nullable=True))
    op.add_column("invoices", sa.Column("provider_invoice_key", sa.String(length=160), nullable=True))
    op.create_unique_constraint(op.f("uq_invoices_provider_invoice_key"), "invoices", ["provider_invoice_key"])


def downgrade() -> None:
    op.drop_constraint(op.f("uq_invoices_provider_invoice_key"), "invoices", type_="unique")
    op.drop_column("invoices", "provider_invoice_key")
    op.drop_column("invoices", "receipt_url")
    op.drop_column("invoices", "billing_details")
    op.drop_column("checkout_sessions", "credit_amount")
    op.drop_column("subscriptions", "billing_profile")
    op.drop_column("subscriptions", "pending_billing_cycle")
    op.drop_column("subscriptions", "pending_plan_code")
    op.drop_column("checkout_sessions", "provider_session_id")
    op.drop_column("checkout_sessions", "provider")
    op.drop_column("subscriptions", "last_event_at")
    op.drop_column("subscriptions", "provider_customer_id")
    op.drop_column("workspaces", "purge_after")
    op.drop_column("workspaces", "deleted_at")
    op.drop_index(op.f("ix_user_recovery_codes_user_id"), table_name="user_recovery_codes")
    op.drop_table("user_recovery_codes")
    op.drop_column("users", "purge_after")
    op.drop_column("users", "deleted_at")
    op.drop_column("users", "totp_last_step")
    op.drop_column("users", "totp_enabled_at")
    op.drop_column("users", "totp_secret_encrypted")
