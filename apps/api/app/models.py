"""SQLAlchemy models. Every tenant-owned table carries workspace_id."""
from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.database import Base, IdMixin, TimestampMixin, utcnow

UUIDT = UUID(as_uuid=True)


def ws_fk() -> Mapped[uuid.UUID]:
    return mapped_column(UUIDT, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False, index=True)


# ============================== auth ==============================
class User(IdMixin, TimestampMixin, Base):
    __tablename__ = "users"
    email: Mapped[str] = mapped_column(String(320), unique=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(200), nullable=False)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    email_verified_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    timezone: Mapped[str] = mapped_column(String(64), default="UTC", nullable=False)
    last_workspace_id: Mapped[uuid.UUID | None] = mapped_column(UUIDT)


class UserSession(IdMixin, TimestampMixin, Base):
    __tablename__ = "sessions"
    user_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    user_agent: Mapped[str | None] = mapped_column(String(300))
    ip: Mapped[str | None] = mapped_column(String(64))


class EmailToken(IdMixin, TimestampMixin, Base):
    __tablename__ = "email_tokens"
    user_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    purpose: Mapped[str] = mapped_column(String(32), nullable=False)  # verify_email | reset_password
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class EmailOutbox(IdMixin, TimestampMixin, Base):
    """Every outgoing email is recorded. Delivered via SMTP when configured, otherwise kept for the dev mailbox."""

    __tablename__ = "email_outbox"
    to_address: Mapped[str] = mapped_column(String(320), nullable=False, index=True)
    subject: Mapped[str] = mapped_column(String(300), nullable=False)
    body_text: Mapped[str] = mapped_column(Text, nullable=False)
    body_html: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(16), default="queued", nullable=False)  # queued|sent|failed|logged
    category: Mapped[str] = mapped_column(String(32), default="system", nullable=False)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    error: Mapped[str | None] = mapped_column(Text)


# ============================== workspaces ==============================
class Workspace(IdMixin, TimestampMixin, Base):
    __tablename__ = "workspaces"
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    slug: Mapped[str] = mapped_column(String(140), unique=True, nullable=False)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC", nullable=False)
    brand_color: Mapped[str | None] = mapped_column(String(16))
    logo_url: Mapped[str | None] = mapped_column(String(500))
    # Privacy default: keep only status, timings and JSON shape. Bodies are retained only when enabled.
    retain_response_bodies: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUIDT, ForeignKey("users.id", ondelete="SET NULL"))


class WorkspaceMember(IdMixin, TimestampMixin, Base):
    __tablename__ = "workspace_members"
    __table_args__ = (UniqueConstraint("workspace_id", "user_id", name="uq_member_ws_user"),)
    workspace_id: Mapped[uuid.UUID] = ws_fk()
    user_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("users.id", ondelete="CASCADE"), index=True)
    role: Mapped[str] = mapped_column(String(16), nullable=False)  # owner|admin|member|viewer
    all_clients: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    user: Mapped[User] = relationship(lazy="joined")


class MemberClientAccess(Base):
    __tablename__ = "member_client_access"
    member_id: Mapped[uuid.UUID] = mapped_column(
        UUIDT, ForeignKey("workspace_members.id", ondelete="CASCADE"), primary_key=True
    )
    client_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("clients.id", ondelete="CASCADE"), primary_key=True)
    workspace_id: Mapped[uuid.UUID] = ws_fk()


class WorkspaceInvitation(IdMixin, TimestampMixin, Base):
    __tablename__ = "workspace_invitations"
    workspace_id: Mapped[uuid.UUID] = ws_fk()
    email: Mapped[str] = mapped_column(String(320), nullable=False)
    role: Mapped[str] = mapped_column(String(16), nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    invited_by: Mapped[uuid.UUID | None] = mapped_column(UUIDT, ForeignKey("users.id", ondelete="SET NULL"))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    accepted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


# ============================== agency hierarchy ==============================
class Client(IdMixin, TimestampMixin, Base):
    __tablename__ = "clients"
    __table_args__ = (Index("ix_clients_ws_name", "workspace_id", "name"),)
    workspace_id: Mapped[uuid.UUID] = ws_fk()
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    website: Mapped[str | None] = mapped_column(String(500))
    logo_url: Mapped[str | None] = mapped_column(String(500))
    contact_name: Mapped[str | None] = mapped_column(String(160))
    contact_email: Mapped[str | None] = mapped_column(String(320))
    notes: Mapped[str | None] = mapped_column(Text)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC", nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="active", nullable=False)  # active|archived
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Project(IdMixin, TimestampMixin, Base):
    __tablename__ = "projects"
    workspace_id: Mapped[uuid.UUID] = ws_fk()
    client_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("clients.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    environment: Mapped[str] = mapped_column(String(32), default="production", nullable=False)
    base_url: Mapped[str | None] = mapped_column(String(500))
    description: Mapped[str | None] = mapped_column(Text)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC", nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="active", nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


# ============================== monitoring ==============================
class Monitor(IdMixin, TimestampMixin, Base):
    __tablename__ = "monitors"
    __table_args__ = (
        Index("ix_monitors_due", "next_check_at", postgresql_where=text("is_paused = false AND archived_at IS NULL")),
    )
    workspace_id: Mapped[uuid.UUID] = ws_fk()
    client_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("clients.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    kind: Mapped[str] = mapped_column(String(16), default="api", nullable=False)  # api|dependency
    url: Mapped[str] = mapped_column(String(2000), nullable=False)
    method: Mapped[str] = mapped_column(String(8), default="GET", nullable=False)
    headers: Mapped[list[dict[str, str]]] = mapped_column(JSONB, default=list, nullable=False)
    query_params: Mapped[list[dict[str, str]]] = mapped_column(JSONB, default=list, nullable=False)
    body: Mapped[str | None] = mapped_column(Text)
    body_content_type: Mapped[str | None] = mapped_column(String(100))
    auth_type: Mapped[str] = mapped_column(String(16), default="none", nullable=False)
    timeout_ms: Mapped[int] = mapped_column(Integer, default=10000, nullable=False)
    interval_seconds: Mapped[int] = mapped_column(Integer, default=300, nullable=False)
    # expectations
    expected_statuses: Mapped[list[int]] = mapped_column(JSONB, default=list, nullable=False)  # empty = any 2xx
    expected_content_type: Mapped[str | None] = mapped_column(String(100))
    max_response_ms: Mapped[int | None] = mapped_column(Integer)
    json_schema: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    baseline_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    change_policy: Mapped[str] = mapped_column(String(16), default="warn", nullable=False)  # ignore|warn|fail
    # incident policy
    failure_threshold: Mapped[int] = mapped_column(Integer, default=2, nullable=False)
    degraded_creates_incident: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    notification_channel_ids: Mapped[list[str]] = mapped_column(JSONB, default=list, nullable=False)
    # live state
    status: Mapped[str] = mapped_column(String(16), default="pending", nullable=False)
    is_paused: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    consecutive_failures: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    consecutive_successes: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_checked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    next_check_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_latency_ms: Mapped[int | None] = mapped_column(Integer)
    last_status_code: Mapped[int | None] = mapped_column(Integer)
    last_error: Mapped[str | None] = mapped_column(Text)
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUIDT, ForeignKey("users.id", ondelete="SET NULL"))
    # setup: "ready" monitors can run; "needs_credentials" monitors are never scheduled until a developer adds them
    setup_state: Mapped[str] = mapped_column(String(24), default="ready", server_default="ready", nullable=False)
    setup_note: Mapped[str | None] = mapped_column(Text)
    # which sign-in is missing: {"type", "header_name", "label", "scheme_key", "requested_to", "requested_at"}
    setup_auth: Mapped[dict[str, Any] | None] = mapped_column(JSONB)


class MonitorCredential(IdMixin, TimestampMixin, Base):
    __tablename__ = "monitor_auth_credentials"
    workspace_id: Mapped[uuid.UUID] = ws_fk()
    monitor_id: Mapped[uuid.UUID] = mapped_column(
        UUIDT, ForeignKey("monitors.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    auth_type: Mapped[str] = mapped_column(String(16), nullable=False)  # bearer|basic|api_key
    encrypted_payload: Mapped[str] = mapped_column(Text, nullable=False)
    hint: Mapped[str] = mapped_column(String(80), default="", nullable=False)  # masked display value
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class MonitorAssertion(IdMixin, TimestampMixin, Base):
    __tablename__ = "monitor_assertions"
    workspace_id: Mapped[uuid.UUID] = ws_fk()
    monitor_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("monitors.id", ondelete="CASCADE"), index=True)
    source: Mapped[str] = mapped_column(String(16), default="body", nullable=False)  # body|header
    path: Mapped[str] = mapped_column(String(300), nullable=False)
    operator: Mapped[str] = mapped_column(String(24), nullable=False)
    expected: Mapped[Any] = mapped_column(JSONB)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    position: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


class MonitorBaseline(IdMixin, TimestampMixin, Base):
    __tablename__ = "monitor_baselines"
    workspace_id: Mapped[uuid.UUID] = ws_fk()
    monitor_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("monitors.id", ondelete="CASCADE"), index=True)
    shape: Mapped[dict[str, str]] = mapped_column(JSONB, nullable=False)  # json path -> type
    source_result_id: Mapped[uuid.UUID | None] = mapped_column(UUIDT)
    approved_by: Mapped[uuid.UUID | None] = mapped_column(UUIDT, ForeignKey("users.id", ondelete="SET NULL"))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    note: Mapped[str | None] = mapped_column(String(300))


class MonitorResult(IdMixin, Base):
    __tablename__ = "monitor_results"
    __table_args__ = (
        Index("ix_results_monitor_time", "monitor_id", "checked_at"),
        Index("ix_results_ws_time", "workspace_id", "checked_at"),
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    monitor_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("monitors.id", ondelete="CASCADE"), nullable=False)
    client_id: Mapped[uuid.UUID] = mapped_column(UUIDT, nullable=False)
    project_id: Mapped[uuid.UUID] = mapped_column(UUIDT, nullable=False)
    checked_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    trigger: Mapped[str] = mapped_column(String(16), default="scheduled", nullable=False)
    outcome: Mapped[str] = mapped_column(String(16), nullable=False)  # up|degraded|down
    status_code: Mapped[int | None] = mapped_column(Integer)
    latency_ms: Mapped[int | None] = mapped_column(Integer)
    dns_ms: Mapped[int | None] = mapped_column(Integer)
    connect_ms: Mapped[int | None] = mapped_column(Integer)
    tls_ms: Mapped[int | None] = mapped_column(Integer)
    ttfb_ms: Mapped[int | None] = mapped_column(Integer)
    response_bytes: Mapped[int | None] = mapped_column(BigInteger)
    error_type: Mapped[str | None] = mapped_column(String(40))
    error_message: Mapped[str | None] = mapped_column(Text)
    validation_passed: Mapped[bool | None] = mapped_column(Boolean)
    failures: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list, nullable=False)
    change_severity: Mapped[str | None] = mapped_column(String(16))  # none|informational|warning|breaking
    changes: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list, nullable=False)
    region: Mapped[str] = mapped_column(String(64), default="primary", nullable=False)


class MonitorResponseSample(IdMixin, Base):
    __tablename__ = "monitor_response_samples"
    workspace_id: Mapped[uuid.UUID] = ws_fk()
    monitor_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("monitors.id", ondelete="CASCADE"), index=True)
    result_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("monitor_results.id", ondelete="CASCADE"), unique=True)
    captured_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    content_type: Mapped[str | None] = mapped_column(String(200))
    headers: Mapped[dict[str, str]] = mapped_column(JSONB, default=dict, nullable=False)
    body_excerpt: Mapped[str | None] = mapped_column(Text)
    shape: Mapped[dict[str, str] | None] = mapped_column(JSONB)
    truncated: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


# ============================== jobs ==============================
class ScheduledJob(IdMixin, TimestampMixin, Base):
    __tablename__ = "scheduled_jobs"
    __table_args__ = (
        # At most one pending/running check per monitor: prevents duplicate jobs.
        Index(
            "uq_jobs_active_monitor",
            "monitor_id",
            unique=True,
            postgresql_where=text("status IN ('queued','running')"),
        ),
        Index("ix_jobs_claim", "status", "run_at"),
    )
    workspace_id: Mapped[uuid.UUID] = ws_fk()
    monitor_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("monitors.id", ondelete="CASCADE"), nullable=False)
    kind: Mapped[str] = mapped_column(String(24), default="check", nullable=False)
    run_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="queued", nullable=False)  # queued|running|done|failed
    locked_by: Mapped[str | None] = mapped_column(String(80))
    lease_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    error: Mapped[str | None] = mapped_column(Text)


class WorkerHeartbeat(Base):
    __tablename__ = "worker_heartbeats"
    worker_id: Mapped[str] = mapped_column(String(80), primary_key=True)
    role: Mapped[str] = mapped_column(String(24), nullable=False)
    last_seen: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    jobs_processed: Mapped[int] = mapped_column(Integer, default=0, nullable=False)


# ============================== incidents ==============================
class Incident(IdMixin, TimestampMixin, Base):
    __tablename__ = "incidents"
    __table_args__ = (
        # Deduplication: one active incident per monitor.
        Index(
            "uq_incident_active_monitor",
            "monitor_id",
            unique=True,
            postgresql_where=text("status IN ('open','acknowledged','investigating')"),
        ),
        Index("ix_incidents_ws_started", "workspace_id", "started_at"),
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False)
    client_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("clients.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("projects.id", ondelete="CASCADE"))
    monitor_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("monitors.id", ondelete="CASCADE"), index=True)
    title: Mapped[str] = mapped_column(String(300), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="open", nullable=False)
    severity: Mapped[str] = mapped_column(String(16), default="major", nullable=False)  # major|minor
    cause: Mapped[str] = mapped_column(String(40), nullable=False)
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    acknowledged_by: Mapped[uuid.UUID | None] = mapped_column(UUIDT, ForeignKey("users.id", ondelete="SET NULL"))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    duration_seconds: Mapped[int | None] = mapped_column(Integer)
    failure_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    last_failure_reason: Mapped[str | None] = mapped_column(Text)
    failed_rules: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list, nullable=False)
    resolution_note: Mapped[str | None] = mapped_column(Text)


class IncidentEvent(IdMixin, TimestampMixin, Base):
    __tablename__ = "incident_events"
    workspace_id: Mapped[uuid.UUID] = ws_fk()
    incident_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("incidents.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(32), nullable=False)
    message: Mapped[str] = mapped_column(Text, nullable=False)
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(UUIDT, ForeignKey("users.id", ondelete="SET NULL"))


class IncidentComment(IdMixin, TimestampMixin, Base):
    __tablename__ = "incident_comments"
    workspace_id: Mapped[uuid.UUID] = ws_fk()
    incident_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("incidents.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[uuid.UUID | None] = mapped_column(UUIDT, ForeignKey("users.id", ondelete="SET NULL"))
    body: Mapped[str] = mapped_column(Text, nullable=False)


# ============================== notifications ==============================
class NotificationChannel(IdMixin, TimestampMixin, Base):
    __tablename__ = "notification_channels"
    workspace_id: Mapped[uuid.UUID] = ws_fk()
    kind: Mapped[str] = mapped_column(String(16), nullable=False)  # email|webhook
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    config: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, nullable=False)
    secret_encrypted: Mapped[str | None] = mapped_column(Text)
    events: Mapped[list[str]] = mapped_column(JSONB, default=list, nullable=False)
    client_id: Mapped[uuid.UUID | None] = mapped_column(UUIDT, ForeignKey("clients.id", ondelete="CASCADE"))
    enabled: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)


class NotificationDelivery(IdMixin, TimestampMixin, Base):
    __tablename__ = "notification_deliveries"
    __table_args__ = (Index("ix_deliveries_due", "status", "next_attempt_at"),)
    workspace_id: Mapped[uuid.UUID] = ws_fk()
    channel_id: Mapped[uuid.UUID] = mapped_column(
        UUIDT, ForeignKey("notification_channels.id", ondelete="CASCADE"), index=True
    )
    incident_id: Mapped[uuid.UUID | None] = mapped_column(UUIDT, ForeignKey("incidents.id", ondelete="CASCADE"))
    event: Mapped[str] = mapped_column(String(40), nullable=False)
    dedupe_key: Mapped[str] = mapped_column(String(200), unique=True, nullable=False)
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="pending", nullable=False)  # pending|sent|failed
    attempts: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    next_attempt_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    last_error: Mapped[str | None] = mapped_column(Text)
    response_code: Mapped[int | None] = mapped_column(Integer)
    sent_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


# ============================== reports ==============================
class Report(IdMixin, TimestampMixin, Base):
    __tablename__ = "reports"
    workspace_id: Mapped[uuid.UUID] = ws_fk()
    client_id: Mapped[uuid.UUID | None] = mapped_column(UUIDT, ForeignKey("clients.id", ondelete="CASCADE"), index=True)
    project_id: Mapped[uuid.UUID | None] = mapped_column(UUIDT, ForeignKey("projects.id", ondelete="CASCADE"))
    kind: Mapped[str] = mapped_column(String(24), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    period_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    period_end: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="draft", nullable=False)  # draft|ready|failed
    data: Mapped[dict[str, Any] | None] = mapped_column(JSONB)
    generated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUIDT, ForeignKey("users.id", ondelete="SET NULL"))


class ReportShare(IdMixin, TimestampMixin, Base):
    __tablename__ = "report_shares"
    workspace_id: Mapped[uuid.UUID] = ws_fk()
    report_id: Mapped[uuid.UUID] = mapped_column(UUIDT, ForeignKey("reports.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    token_prefix: Mapped[str] = mapped_column(String(12), nullable=False)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    view_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUIDT, ForeignKey("users.id", ondelete="SET NULL"))


# ============================== billing ==============================
class Subscription(IdMixin, TimestampMixin, Base):
    __tablename__ = "subscriptions"
    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUIDT, ForeignKey("workspaces.id", ondelete="CASCADE"), unique=True, nullable=False
    )
    plan_code: Mapped[str] = mapped_column(String(32), default="free", nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="active", nullable=False)  # active|past_due|canceled
    billing_cycle: Mapped[str] = mapped_column(String(16), default="monthly", nullable=False)
    current_period_end: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    cancel_at_period_end: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    grace_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    provider: Mapped[str | None] = mapped_column(String(32))
    provider_subscription_id: Mapped[str | None] = mapped_column(String(120))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


class CheckoutSession(IdMixin, TimestampMixin, Base):
    __tablename__ = "checkout_sessions"
    workspace_id: Mapped[uuid.UUID] = ws_fk()
    plan_code: Mapped[str] = mapped_column(String(32), nullable=False)
    billing_cycle: Mapped[str] = mapped_column(String(16), nullable=False)
    amount: Mapped[int] = mapped_column(Integer, nullable=False)  # minor units (paise)
    currency: Mapped[str] = mapped_column(String(8), default="INR", nullable=False)
    status: Mapped[str] = mapped_column(String(16), default="open", nullable=False)  # open|completed|failed|expired
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUIDT, ForeignKey("users.id", ondelete="SET NULL"))


class PaymentEvent(IdMixin, TimestampMixin, Base):
    __tablename__ = "payment_events"
    provider_event_id: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    event_type: Mapped[str] = mapped_column(String(60), nullable=False)
    workspace_id: Mapped[uuid.UUID | None] = mapped_column(UUIDT, ForeignKey("workspaces.id", ondelete="SET NULL"))
    payload: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
    processed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class Invoice(IdMixin, TimestampMixin, Base):
    __tablename__ = "invoices"
    workspace_id: Mapped[uuid.UUID] = ws_fk()
    number: Mapped[str] = mapped_column(String(40), unique=True, nullable=False)
    plan_code: Mapped[str] = mapped_column(String(32), nullable=False)
    amount: Mapped[int] = mapped_column(Integer, nullable=False)
    currency: Mapped[str] = mapped_column(String(8), default="INR", nullable=False)
    status: Mapped[str] = mapped_column(String(16), nullable=False)  # paid|failed|refunded
    period_start: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    period_end: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)


# ============================== audit ==============================
class AuditLog(IdMixin, TimestampMixin, Base):
    __tablename__ = "audit_logs"
    __table_args__ = (Index("ix_audit_ws_time", "workspace_id", "created_at"),)
    workspace_id: Mapped[uuid.UUID | None] = mapped_column(UUIDT, ForeignKey("workspaces.id", ondelete="CASCADE"))
    user_id: Mapped[uuid.UUID | None] = mapped_column(UUIDT, ForeignKey("users.id", ondelete="SET NULL"))
    action: Mapped[str] = mapped_column(String(60), nullable=False)
    target_type: Mapped[str | None] = mapped_column(String(40))
    target_id: Mapped[str | None] = mapped_column(String(64))
    summary: Mapped[str] = mapped_column(String(300), default="", nullable=False)
    meta: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, nullable=False)


# ============================== imports ==============================
class ImportSession(IdMixin, TimestampMixin, Base):
    """A parsed API import awaiting review. Candidates never contain secrets; those are in secrets_encrypted."""

    __tablename__ = "import_sessions"
    workspace_id: Mapped[uuid.UUID] = ws_fk()
    created_by: Mapped[uuid.UUID | None] = mapped_column(UUIDT, ForeignKey("users.id", ondelete="SET NULL"))
    source_format: Mapped[str] = mapped_column(String(24), nullable=False)
    source_name: Mapped[str | None] = mapped_column(String(500))
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    endpoint_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    candidates: Mapped[list[dict[str, Any]]] = mapped_column(JSONB, default=list, nullable=False)
    meta: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, nullable=False)
    samples: Mapped[dict[str, Any]] = mapped_column(JSONB, default=dict, nullable=False)
    secrets_encrypted: Mapped[str | None] = mapped_column(Text)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, index=True)
    committed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AppMeta(Base):
    """Tiny key/value table used for app-level flags (e.g. last retention run)."""

    __tablename__ = "app_meta"
    key: Mapped[str] = mapped_column(String(64), primary_key=True)
    value: Mapped[str] = mapped_column(Text, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)


_ = Float  # reserved for future numeric metrics
