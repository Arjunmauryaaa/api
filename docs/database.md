# Database

PostgreSQL 16. Models: `apps/api/app/models.py`. Migrations: `apps/api/alembic/versions/`.
UUID primary keys everywhere; every tenant-owned table has `workspace_id` (FK, cascade) and an index.

| Area | Tables |
|---|---|
| Auth | users, sessions, email_tokens, email_outbox |
| Workspaces | workspaces, workspace_members, member_client_access, workspace_invitations |
| Agency | clients, projects (environment is a column) |
| Monitoring | monitors, monitor_auth_credentials (encrypted), monitor_assertions, monitor_baselines, monitor_results, monitor_response_samples |
| Jobs | scheduled_jobs (partial unique: one active job per monitor), worker_heartbeats |
| Incidents | incidents (partial unique: one active incident per monitor), incident_events, incident_comments |
| Notifications | notification_channels, notification_deliveries (unique dedupe_key) |
| Reports | reports (JSON snapshot), report_shares (hashed tokens) |
| Billing | subscriptions, checkout_sessions, payment_events (unique provider_event_id), invoices |
| Admin | audit_logs, app_meta |

Plans/entitlements live in code (`app/core/plans.py`), not tables, so limits are versioned with the code
and defined in exactly one place.

Retention: the worker prunes `monitor_results` per workspace plan (`history_days`) hourly; done/failed jobs
after 1 day; sent deliveries after 90 days. Partition `monitor_results` by month once volume justifies it.

Migrations: `cd apps/api && alembic revision --autogenerate -m "..." && alembic upgrade head`.
