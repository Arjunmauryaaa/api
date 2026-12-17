# Development roadmap & status

| Phase | Status | Notes |
|---|---|---|
| 1 Foundation | ✅ | Monorepo, FastAPI, Next.js 16, PostgreSQL, Alembic, Docker, CI, dev launcher |
| 2 Public website | ✅ | Home, features, solutions, pricing (from API), docs, resources, legal templates, sitemap/robots |
| 3 Free developer tools | ✅ | 13 tools; in-browser processing; secure server probe for status/latency tools |
| 4 Auth & workspaces | ✅ | Signup, verification, reset, sessions, workspaces, roles, invitations, client-scoped access |
| 5 Agency management | ✅ | Clients, projects, environments, search, filters |
| 6 Monitoring engine | ✅ | Scheduler, leased jobs, worker, SSRF-safe probe, timings, pause/resume, run now |
| 7 Validation & regression | ✅ | Status/content-type/latency, 20 assertion operators, JSON Schema, baselines, change severity |
| 8 Incidents | ✅ | Threshold + retry, dedup, auto-recovery, ack/investigate/resolve/close, comments, timeline |
| 9 Notifications | ✅ | Email (SMTP or dev mailbox), signed webhooks, retries with backoff, delivery logs, test sends |
| 10 Reporting | ✅ | Snapshots, PDF (reportlab), share links with expiry/revoke |
| 11 Billing & limits | ✅ (sandbox) | Central entitlements, checkout, verified webhooks, past-due grace, cancel, downgrade checks |
| 12 Production readiness | ⏳ | See below |
| 13 Launch & growth | ⏳ | Search Console, analytics, onboarding emails, feedback |

## Before a controlled customer launch
- Real payment provider adapter (Razorpay/Stripe) behind `process_webhook` (same verification + idempotency).
- SMTP/Resend credentials; SPF/DKIM.
- Worker egress firewall (block private ranges/metadata at network level).
- Redis-backed rate limiting when running >1 API instance.
- PostgreSQL backups + PITR; time-partition `monitor_results` when volume justifies.
- PostgreSQL Row Level Security as a second isolation layer.
- Error tracking (e.g. Sentry), uptime monitoring of this service, on-call runbooks.
- Legal review of privacy/terms/cookie templates.
- Multi-region checks before any "global monitoring" claim; no SLA until operational history supports it.

## Later
Slack / Microsoft Teams / Discord channels, dependency map view, client-viewer role, API keys for the
public API, monitor import (OpenAPI/Postman), optional AI add-on (separate service, off by default).
