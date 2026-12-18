# Pulseboard: API Reliability Platform for Software Agencies

Monitor every client's APIs from one workspace: uptime, response validation, breaking-change
detection, incidents, alerts and client-ready reliability reports. Plus a set of free developer
tools that work without an account.

> "Pulseboard" is a placeholder product name. Change it in `apps/web/lib/site.ts` and `APP_NAME`.
> The initial release uses **no AI**; the architecture leaves room for an optional, isolated AI service later.

## Quick start (Windows / macOS / Linux)

Requirements: Python 3.11+, Node 20+.

```bash
pip install -r apps/api/requirements.txt
cd apps/web && npm install --legacy-peer-deps && cd ../..
python scripts/dev.py          # or: start.bat on Windows
```

That one command starts:

| Service | URL |
|---|---|
| Web app (marketing site, free tools, dashboard) | http://localhost:3000 |
| API + OpenAPI docs | http://127.0.0.1:8000/api/v1/docs |
| Monitoring worker (scheduler, checks, notifications) | separate process, no browser needed |
| Sample API you can break on purpose | http://127.0.0.1:8099 |
| PostgreSQL 16 | embedded via `pgserver` (data in `.pgdata/`) unless `DATABASE_URL` is set |

With Docker instead: `docker compose up --build` (uses a real `postgres:16` container).

### Try the whole journey locally
1. Open http://localhost:3000 → **Start for free** → sign up.
2. Without SMTP configured, emails go to the **dev mailbox**: the verify-email screen shows the link
   (also at http://localhost:3000/app/dev-mailbox).
3. Create a workspace → client → project → monitor `http://127.0.0.1:8099/v1/users/1` with the rule `userId exists`.
4. Open http://127.0.0.1:8099 and switch the sample API to **fail**. After 2 failed checks an incident
   opens and an email alert is "sent" (dev mailbox). Switch back to **ok** → the incident resolves.
5. Billing → upgrade with the **sandbox** provider (the plan unlocks only after a signed webhook is verified).
6. Reports → generate a client report → download the PDF → create a share link and open it in a private window.

## Repository layout

```
apps/api        FastAPI backend, monitoring worker, Alembic migrations, tests
apps/web        Next.js App Router: marketing site, free tools, dashboard
scripts/        dev launcher, embedded Postgres helper, sample API
docs/           architecture, security, database, API reference, design system, roadmap
```

## Tests

```bash
cd apps/api && python -m pytest -q        # 57 tests against real PostgreSQL (acceptance journey included)
cd apps/web && npx tsc --noEmit && npm run lint && npm run build
```

`tests/test_e2e_flow.py` runs the blueprint's acceptance journey (Part 26.5) end to end against a real
HTTP target: signup → verify → workspace → client → project → monitor → check → failure → incident →
email → recovery → resolution → report → PDF → share link → unauthorised access blocked.

## Configuration

Copy `.env.example` to `.env` (the dev launcher already created one with random secrets). Key settings:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL URL (`postgresql+psycopg2://…`) |
| `SECRET_KEY` | Session signing key (≥32 random chars in production) |
| `ENCRYPTION_KEY` | Fernet key for monitor credentials and webhook secrets (required in production) |
| `SMTP_*`, `EMAIL_FROM` | Email delivery. Empty `SMTP_HOST` → dev mailbox |
| `PAYMENT_PROVIDER`, `PAYMENT_WEBHOOK_SECRET` | `sandbox` locally; production refuses `sandbox` |
| `SSRF_DEV_ALLOWLIST` | Dev-only exact `host:port` pairs that may resolve to private IPs (refused in production) |
| `PROBE_ALLOWED_PORTS` | Ports monitors may target |
| `WORKER_CONCURRENCY`, `RETRY_DELAY_SECONDS` | Monitoring engine tuning |

Production start-up refuses unsafe settings (weak or default secrets, invalid encryption key, no email provider,
sandbox payments without `ALLOW_SANDBOX_BILLING=1`, dev allowlist, insecure cookies, non-https origins) and prints
every problem in one message.

## Deploying

**[docs/deploy.md](docs/deploy.md)** is the step-by-step production guide: one VPS with `docker-compose.prod.yml` + Caddy
(automatic HTTPS, recommended), or Vercel + Railway/Render, or managed Postgres; DNS, SPF/DKIM/DMARC, every environment
variable, backups (`scripts/backup_db.sh`, `scripts/restore_db.sh`), upgrades and a go-live checklist.
Start from `.env.production.example`.

See `docs/` for architecture, security model and the development roadmap.
