# Architecture

```
                         INTERNET
                            │
                  Next.js (apps/web) :3000
          ┌─────────────────┼──────────────────────┐
   Public website      Free tools            Dashboard (/app)
   (SSG/SSR, SEO)   (in-browser logic)     (client, session cookie)
                            │  same-origin /api/v1/* rewrite
                     FastAPI (apps/api) :8000
         ┌──────────┬───────┴─────┬───────────┬──────────┐
       Auth     Workspaces   Monitors/Validation  Billing   Reports
         └──────────┴─────── PostgreSQL ─────────┴──────────┘
                               │
                    scheduled_jobs (job queue)
                               │
     Worker process (app/workers/runner.py), independent of any browser
     ├─ scheduler: due monitors → queued jobs (unique per monitor), lease recovery, retention
     ├─ checks: claim (FOR UPDATE SKIP LOCKED + lease) → SSRF-safe probe → validate → record → incidents
     └─ notifications: claim deliveries → email (SMTP / dev mailbox) / signed webhook, retries + logs
```

## Key decisions
- **Modular monolith.** One FastAPI app with modules (`app/modules/*`) and services (`app/services/*`).
  Business logic lives in services; routers stay thin.
- **PostgreSQL job queue** (`scheduled_jobs`) with a partial unique index (one queued/running job per
  monitor), `FOR UPDATE SKIP LOCKED` claiming and expiring leases, so workers can crash safely. Move to
  Redis or a dedicated queue only when scale requires it.
- **Same-origin API.** Next.js rewrites `/api/v1/*` to FastAPI so the httpOnly `SameSite=Lax` session
  cookie is first-party; mutating requests are JSON-only, which provides CSRF protection.
- **Tenant isolation.** Every tenant row has `workspace_id`. `WorkspaceContext` (app/core/deps.py)
  verifies membership on every request (`X-Workspace-Id`), applies client-level visibility for
  restricted members, and returns 404 (never 403) for other tenants' ids. PostgreSQL RLS is a
  recommended additional layer for a later phase.
- **Entitlements** are defined once in `app/core/plans.py` and enforced only on the backend
  (`app/services/entitlements.py`).
- **Timing.** DNS is measured by the probe; TCP connect, TLS and TTFB come from httpcore trace
  events; total = DNS + request round trip. Values that aren't observable are returned as `null`.
- **Single monitoring region** initially. The UI and reports say so; no global-monitoring claims.

## Incident lifecycle
check fails → `consecutive_failures++` → retry after `RETRY_DELAY_SECONDS` →
threshold reached (default 2) → incident opened (unique active incident per monitor = dedup) →
notifications enqueued (dedupe key `incident:event:channel`) → further failures update the same
incident → first successful check resolves it, records duration, sends recovery notification.

## Future AI module
Not implemented. If added: a separate service that receives only minimised, credential-free data,
gated by the `ai_features` entitlement; the monitoring engine must not depend on it.
