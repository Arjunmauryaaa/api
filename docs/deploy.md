# Deploying Pulseboard to production

This guide assumes you have never deployed a web app before. Follow one path from start to finish, then
work through the [go-live checklist](#10-go-live-checklist).

| Path | Best for | Monthly cost (approx.) | Effort |
|------|----------|------------------------|--------|
| **A. One VPS + Docker Compose + Caddy** (recommended) | Launching, first few hundred customers | €5–€20 | 1–2 hours |
| B. Vercel (web) + Railway/Render (API, worker, Postgres) | No servers to manage | $20–$60 | 1–2 hours |
| C. Managed Postgres (Neon, Supabase, RDS) | Add-on to A or B: managed backups and point-in-time recovery | $0–$25 | 20 minutes |

What runs in production:

```
                 ┌──────────── your server / platform ─────────────┐
 Browser ──HTTPS─► Caddy ──/api/*──► api (FastAPI)  ───┐           │
                 │    └────other───► web (Next.js)     ├─► Postgres │
                 │                   worker (checks,  ─┘     ▲      │
                 │                   alerts, reports)        │      │
                 │                   backup (nightly pg_dump)┘      │
                 └──────────────────────────────────────────────────┘
```

* **api** serves `/api/v1/*`. **web** serves every page. Both are needed.
* **worker** runs the monitoring engine: scheduling checks, alerts, reports and retention. Without it, nothing is monitored.
* **Postgres** stores everything. **backup** dumps it nightly.

---

## 1. Before you start: accounts you need

| Account | Why | Required? |
|---------|-----|-----------|
| A domain registrar (Cloudflare, Namecheap, Porkbun...) | Your address, e.g. `app.yourdomain.com` | Yes |
| Hetzner Cloud or DigitalOcean (path A) / Vercel + Railway or Render (path B) | Hosting | Yes |
| An email provider: [Resend](https://resend.com), [Postmark](https://postmarkapp.com) or any SMTP relay (Amazon SES, Mailgun, Brevo) | Verification, password reset, invites and alert emails | Yes |
| Stripe or Razorpay | Paid plans | Yes, unless you launch free-only (see `ALLOW_SANDBOX_BILLING`) |
| S3-compatible storage (Cloudflare R2, Backblaze B2, AWS S3) | Off-site backup copies | Strongly recommended |
| [Sentry](https://sentry.io) (free tier) | Error alerts for the API, worker and web | Recommended |
| An uptime monitor (Better Stack, UptimeRobot) pointing at `/api/v1/health/ready` | Alerts you if Pulseboard itself is down | Recommended |

Generate the secrets you will need now, on any machine with Python 3 or OpenSSL:

```bash
openssl rand -hex 32        # SECRET_KEY
openssl rand -hex 32        # PAYMENT_WEBHOOK_SECRET
openssl rand -hex 24        # POSTGRES_PASSWORD
python3 -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"   # ENCRYPTION_KEY
```

Store them in a password manager. **Back up `ENCRYPTION_KEY` separately:** without it, the API credentials
your customers saved for their monitors cannot be decrypted, even from a database backup.

---

## 2. Path A: one VPS with Docker Compose and Caddy (recommended)

### 2.1 Create the server

1. Create a server:
   * Hetzner Cloud: **CPX21** (3 vCPU, 4 GB) or larger, Ubuntu 24.04.
   * DigitalOcean: **Basic droplet, 4 GB**, Ubuntu 24.04.
   * Pick the region closest to most of your customers. It also becomes your monitoring location, so set `MONITORING_REGION` to match.
2. Add your SSH key while creating it. Avoid password login.
3. Note the server's **public IPv4** (and IPv6 if shown).

### 2.2 DNS

At your DNS provider, create:

| Type | Name | Value | Notes |
|------|------|-------|-------|
| A | `app` | your server IPv4 | |
| AAAA | `app` | your server IPv6 | Optional |

If you use Cloudflare, set the record to **DNS only** (grey cloud) until HTTPS works, then you may enable the proxy with SSL mode **Full (strict)**.
Check that it resolves with `nslookup app.yourdomain.com` before continuing.

### 2.3 Prepare the server

```bash
ssh root@YOUR_SERVER_IP

# Updates, firewall, automatic security patches
apt update && apt -y upgrade
apt -y install ufw unattended-upgrades git
ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 443/udp && ufw --force enable

# Docker (official convenience script)
curl -fsSL https://get.docker.com | sh

# A non-root deploy user
adduser --disabled-password --gecos "" deploy
usermod -aG docker deploy
mkdir -p /home/deploy/.ssh && cp ~/.ssh/authorized_keys /home/deploy/.ssh/ && chown -R deploy:deploy /home/deploy/.ssh
```

Optionally disable root SSH login: set `PermitRootLogin no` in `/etc/ssh/sshd_config`, then run `systemctl restart ssh`.

### 2.4 Get the code and configure it

```bash
ssh deploy@YOUR_SERVER_IP
git clone https://github.com/YOUR_ORG/YOUR_REPO.git pulseboard
cd pulseboard
cp .env.production.example .env.production
chmod 600 .env.production
nano .env.production          # replace every <...> value; see section 6 for each variable
```

### 2.5 Start everything

```bash
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
docker compose -f docker-compose.prod.yml ps
```

The first build takes 3–8 minutes. Startup order is: `db`, then `migrate` (applies database migrations and
exits), then `api` and `worker`, then `web`, then `caddy`. Caddy obtains the HTTPS certificate automatically
on first start.

If the API refuses to start, read the reason:

```bash
docker compose -f docker-compose.prod.yml logs migrate api | tail -40
```

You will see one message listing every unsafe setting, for example:

```
Refusing to start: APP_ENV=production but the configuration is unsafe (2 problem(s)):
  - COOKIE_SECURE must be true (session cookies must only travel over HTTPS)
  - No email provider: set EMAIL_PROVIDER=smtp|resend|postmark and its credentials
```

Fix the variables, then run the `up -d` command again.

### 2.6 Verify

```bash
curl -s https://app.yourdomain.com/api/v1/health/live      # {"success":true,...}
curl -s https://app.yourdomain.com/api/v1/health/ready     # 200 with "status":"ready" once the worker has a heartbeat (≈30 s)
```

Open `https://app.yourdomain.com`, sign up, and confirm the verification email arrives.

---

## 3. Path B: Vercel (web) + Railway or Render (API, worker, Postgres)

### 3.1 Database and API on Railway (Render is similar)

1. Create a project and add a **PostgreSQL** service, or use Neon (path C).
2. Add a service from your GitHub repo with root directory **`apps/api`**. Railway detects the `Dockerfile`.
   * Start command: `sh -c "alembic upgrade heads && uvicorn app.main:app --host 0.0.0.0 --port $PORT --no-proxy-headers"`
   * Variables: everything in section 6, plus `DATABASE_URL` (Railway: `postgresql+psycopg2://` + the rest of `${{Postgres.DATABASE_URL}}` after `postgresql://`).
   * Health check path: `/api/v1/health/live`.
   * Give it a public domain such as `api.yourdomain.com`.
3. Add a second service from the same repo and root directory, named **worker**:
   * Start command: `python -m app.workers.runner`
   * The same variables as the API. No public domain.
4. On Render: create a **Web Service** (API) and a **Background Worker** (worker) from `apps/api`, with the same commands, plus a Render PostgreSQL database.

### 3.2 Web on Vercel

1. Import the repo in Vercel and set **Root Directory** to `apps/web`. The framework preset is Next.js.
2. Environment variables, set for **Production** and needed at build time:
   * `API_ORIGIN=https://api.yourdomain.com`: Next rewrites `/api/v1/*` to the API, so the browser stays same-origin and the session cookie stays first-party.
   * `NEXT_PUBLIC_SITE_URL=https://app.yourdomain.com`
   * Optional: `NEXT_PUBLIC_SENTRY_DSN`, `SENTRY_DSN`.
3. Add your domain `app.yourdomain.com` in Vercel and create the DNS records Vercel shows.
4. In the API variables set `PUBLIC_WEB_URL=https://app.yourdomain.com` and `CORS_ORIGINS=https://app.yourdomain.com`.

Things to know about path B:
* **Client IPs:** requests reach the API through Vercel's proxy, so per-IP rate limits would see Vercel's IPs.
  Set `TRUSTED_PROXIES=*` on the API so the `X-Forwarded-For` header from Vercel and Railway is used. This only
  makes sense when the API is not reachable except through those proxies.
* **Several API instances:** if you scale the API beyond one instance, set `RATE_LIMIT_BACKEND=postgres` or
  `RATE_LIMIT_BACKEND=redis` with `REDIS_URL`.
* **Client status pages on custom domains** need path A (Caddy on-demand TLS) or your platform's custom-domain feature.

---

## 4. Path C: managed Postgres (Neon, Supabase, RDS)

1. Create a database. Use Postgres **16**, in the same region as your API server.
2. Copy the connection string and change its scheme to `postgresql+psycopg2://`. Keep `?sslmode=require`:
   `DATABASE_URL=postgresql+psycopg2://user:pass@ep-xxx.eu-central-1.aws.neon.tech/pulseboard?sslmode=require`
3. Neon: use the **direct** (non-pooled) host for migrations. The pooled host works for the API and worker,
   but the worker uses `SELECT ... FOR UPDATE SKIP LOCKED`, which needs session pooling. If in doubt, use the direct host everywhere.
4. With path A, set `DATABASE_URL` in `.env.production`, and in `docker-compose.prod.yml`:
   * delete the `DATABASE_URL:` line under `x-api-env`;
   * delete the `db` service and the `depends_on: db` entries;
   * point the `backup` service's `PG*` variables at the managed host, or rely on the provider's backups.
5. Turn on the provider's point-in-time recovery if your plan has it. Keep the nightly `pg_dump` too: an
   independent copy protects you against account problems.

---

## 5. Email domain setup (SPF, DKIM, DMARC)

Unauthenticated email goes to spam. Do this before launch: verification and password-reset emails must arrive.

1. Use a sending address on your own domain, e.g. `alerts@yourdomain.com`. Set it as
   `EMAIL_FROM=Pulseboard <alerts@yourdomain.com>`.
2. In your provider's dashboard, add the domain. It shows the exact DNS records to create:

| Record | Type | Typical value | Purpose |
|--------|------|---------------|---------|
| SPF | TXT on `yourdomain.com` (or the provider's bounce subdomain) | `v=spf1 include:<provider> ~all` | Which servers may send for you. Keep **one** SPF record and merge `include:`s. |
| DKIM | TXT or CNAME, e.g. `resend._domainkey` | provided key | Cryptographic signature |
| Return-Path / bounce | CNAME, e.g. `pm-bounces` (Postmark) or `send` (Resend) | provided | Bounce handling and SPF alignment |
| DMARC | TXT on `_dmarc.yourdomain.com` | `v=DMARC1; p=none; rua=mailto:dmarc@yourdomain.com` | Policy and reports |

3. Wait until the provider shows the domain as **verified**.
4. After 2–4 weeks of clean DMARC reports, tighten the policy to `p=quarantine`, then `p=reject`.
5. Test it: send a password reset to a Gmail address and check **Show original**. It should say `SPF: PASS`, `DKIM: PASS`, `DMARC: PASS`.

Provider settings:

| Provider | Variables |
|----------|-----------|
| Resend | `EMAIL_PROVIDER=resend`, `RESEND_API_KEY` |
| Postmark | `EMAIL_PROVIDER=postmark`, `POSTMARK_SERVER_TOKEN`, optional `POSTMARK_MESSAGE_STREAM` (default `outbound`) |
| SMTP (SES, Mailgun, Brevo...) | `EMAIL_PROVIDER=smtp`, `SMTP_HOST`, `SMTP_PORT` (587 STARTTLS or 465 TLS), `SMTP_USER`, `SMTP_PASSWORD` |

---

## 6. Environment variables

The API and worker read the same variables. **Required** means the API refuses to start in production
without a safe value.

### Core

| Variable | Required | Example / default | Notes |
|----------|----------|-------------------|-------|
| `APP_ENV` | **Yes** | `production` | Turns on every production guard. Docker images default to `production`. |
| `DATABASE_URL` | **Yes** | `postgresql+psycopg2://user:pass@db:5432/pulseboard` | `docker-compose.prod.yml` builds this from `POSTGRES_*`. |
| `SECRET_KEY` | **Yes** | `openssl rand -hex 32` | Signs session tokens. Must be at least 32 characters and not a default. Changing it signs everyone out. |
| `ENCRYPTION_KEY` | **Yes** | Fernet key | Encrypts stored monitor credentials. Must be a valid Fernet key. **Never lose or change it.** |
| `PUBLIC_WEB_URL` | **Yes** | `https://app.yourdomain.com` | Used in email links. Must be `https://`. |
| `CORS_ORIGINS` | **Yes** | `https://app.yourdomain.com` | Comma-separated. `https://` only; no `*` and no `localhost`. |
| `COOKIE_SECURE` | **Yes** | `true` | Must be `true`. |
| `DEBUG` | **Yes** | `false` | Must be `false`. |
| `SSRF_DEV_ALLOWLIST` | **Yes (empty)** | *(empty)* | Must be empty. In development it lets monitors reach `127.0.0.1:8099`. |
| `SESSION_TTL_HOURS` | No | `168` | |
| `REQUIRE_EMAIL_VERIFICATION` | No | `true` | |
| `APP_NAME` | No | `Pulseboard` | |

### Email

| Variable | Required | Notes |
|----------|----------|-------|
| `EMAIL_PROVIDER` | **Yes** | `resend`, `postmark` or `smtp`. (`dev` is refused in production.) |
| `EMAIL_FROM` | **Yes** | `Pulseboard <alerts@yourdomain.com>`, on your verified domain. |
| `EMAIL_REPLY_TO` | No | Where customer replies go. |
| `SUPPORT_EMAIL` | No | Shown to customers. Also receives contact-form messages if supported. |
| `RESEND_API_KEY` | If resend | |
| `POSTMARK_SERVER_TOKEN` | If postmark | |
| `POSTMARK_MESSAGE_STREAM` | No | Default `outbound`. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_STARTTLS` | If smtp | Port 465 uses implicit TLS. |

### Billing

| Variable | Required | Notes |
|----------|----------|-------|
| `PAYMENT_PROVIDER` | **Yes** | `stripe` or `razorpay`. `sandbox` is refused unless `ALLOW_SANDBOX_BILLING=1`. |
| `PAYMENT_WEBHOOK_SECRET` | **Yes** | At least 16 random characters, not a default. |
| `ALLOW_SANDBOX_BILLING` | No | `1` = launch with paid plans switched off. Checkout returns "not available yet", and the sandbox payment and simulation routes stay 404. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_PRICE_<PLAN>_<CYCLE>` (6 prices) | If stripe | Plans: `DEVELOPER`, `AGENCY`, `AGENCY_PRO`. Cycles: `MONTHLY`, `ANNUAL`. |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RAZORPAY_PLAN_<PLAN>_<CYCLE>` (6 plans) | If razorpay | |
| `BILLING_GRACE_DAYS` | No | Default `7`. |
| `INVOICE_SELLER_NAME`, `INVOICE_SELLER_ADDRESS`, `INVOICE_SELLER_TAX_ID` | Recommended | Printed on invoices. |

### Observability

| Variable | Required | Notes |
|----------|----------|-------|
| `SENTRY_DSN` | No | Enables Sentry for the API, worker and web server. Events never include request bodies, cookies, auth headers or query strings. |
| `NEXT_PUBLIC_SENTRY_DSN` | No | Browser errors. Baked into the web build (a build arg in compose). |
| `SENTRY_ENVIRONMENT` | No | Defaults to `APP_ENV`. |
| `SENTRY_TRACES_SAMPLE_RATE` | No | `0`–`1`; default `0` (errors only). |
| `LOG_FORMAT` | No | `json` (production default) or `text`. |
| `LOG_LEVEL` | No | `INFO`. |
| `WORKER_HEARTBEAT_MAX_AGE_SECONDS` | No | `120`. A heartbeat older than this makes `/health/ready` return 503. |

### Network and rate limiting

| Variable | Required | Notes |
|----------|----------|-------|
| `TRUSTED_PROXIES` | No | CIDRs allowed to set `X-Forwarded-For`. The compose default covers the Docker private networks (Caddy, web). `*` trusts any proxy; use it only when the API is reachable solely through a platform proxy (path B). |
| `RATE_LIMIT_BACKEND` | No | `memory` (default; one API process), `postgres` (shared table, no extra service), `redis`. |
| `REDIS_URL` | If redis | `redis://host:6379/0` (or `rediss://` for TLS). |

### Monitoring engine

| Variable | Required | Notes |
|----------|----------|-------|
| `WORKER_CONCURRENCY` | No | Parallel checks per worker (default 10). |
| `MONITORING_REGION` | No | Label shown to customers, e.g. `EU (Falkenstein)`. |
| `PROBE_ALLOWED_PORTS` | No | Ports monitors may call. |
| `RETRY_DELAY_SECONDS`, `CONFIRM_DELAY_SECONDS`, `JOB_LEASE_SECONDS`, `SCHEDULER_TICK_SECONDS` | No | Tuning. |
| `PUBLIC_PROBE_RATE_PER_MINUTE` | No | Free tools: requests per IP per minute (default 12). |

### Optional channels and features

| Variable | Notes |
|----------|-------|
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER`, `TWILIO_WHATSAPP_FROM` | SMS and WhatsApp alerts. |
| `STATUS_CNAME_TARGET` | The host that client status-page domains CNAME to. Defaults to the `PUBLIC_WEB_URL` host. |
| `ACCOUNT_PURGE_DAYS` | Days before soft-deleted accounts are purged (default 7). |

### Compose, Caddy and web build only

| Variable | Required | Notes |
|----------|----------|-------|
| `DOMAIN` | **Yes (path A)** | `app.yourdomain.com`. Caddy requests its certificate. |
| `ACME_EMAIL` | **Yes (path A)** | Let's Encrypt expiry notices. |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | **Yes (path A)** | Bundled Postgres. |
| `API_ORIGIN` | **Yes (web build)** | Where Next.js proxies `/api/v1`. Compose sets `http://api:8000`. |
| `NEXT_PUBLIC_SITE_URL` | **Yes (web build)** | Canonical URL for SEO and metadata. |
| `BACKUP_KEEP_DAYS`, `BACKUP_INTERVAL_SECONDS`, `BACKUP_S3_URI`, `AWS_*`, `AWS_ENDPOINT_URL` | No | See section 8. |

---

## 7. First admin account

Pulseboard has no hidden super-admin. The first account works like any customer account:

1. Open `https://app.yourdomain.com/signup` and sign up with your own email.
2. Click the verification link in the email. If it does not arrive, see section 5 and check
   `docker compose -f docker-compose.prod.yml logs api | grep mailer`.
3. Create your workspace. You are its **owner**: you can invite teammates from Settings → Members.
4. If you launch with `ALLOW_SANDBOX_BILLING=1`, upgrade your own workspace in the database
   (subscriptions table) or keep it on the free plan until a payment provider is configured.

---

## 8. Backups and restore

### Automatic (path A)

The `backup` service runs `scripts/backup_db.sh` once at start-up, then every `BACKUP_INTERVAL_SECONDS` (default 24 h):

* `pg_dump` in custom format, gzipped, saved to `./backups/` on the server;
* each file is verified (`gzip -t` and `pg_restore --list`);
* files older than `BACKUP_KEEP_DAYS` (default 14) are deleted;
* if `BACKUP_S3_URI` is set, each file is also uploaded with aws-cli.
  This works with AWS S3, Cloudflare R2, Backblaze B2 or DigitalOcean Spaces (set `AWS_ENDPOINT_URL` for non-AWS storage).
  Set a lifecycle rule on the bucket, e.g. expire objects after 30 days.

Run a backup by hand:

```bash
docker compose -f docker-compose.prod.yml exec backup backup_db.sh
ls -lh backups/
```

Or run it outside Docker, on any machine with the Postgres 16 client tools:

```bash
DATABASE_URL=postgresql://user:pass@host:5432/pulseboard BACKUP_DIR=./backups scripts/backup_db.sh
```

### Restore

```bash
docker compose -f docker-compose.prod.yml stop api worker
docker compose -f docker-compose.prod.yml exec backup restore_db.sh /backups/pulseboard-20270101T030000Z.dump.gz
#   or from S3:  restore_db.sh s3://my-bucket/pulseboard/pulseboard-20270101T030000Z.dump.gz
docker compose -f docker-compose.prod.yml run --rm migrate      # only if the backup predates the current code
docker compose -f docker-compose.prod.yml start api worker
```

`restore_db.sh` asks you to type `restore` before it replaces the database. Set `RESTORE_CONFIRM=yes` for scripted drills.

**Practise a restore before launch, then once a quarter.** Create a scratch database, restore into it, and count some rows:

```bash
docker compose -f docker-compose.prod.yml exec db createdb -U pulseboard restore_drill
docker compose -f docker-compose.prod.yml exec -e PGDATABASE=restore_drill -e RESTORE_CONFIRM=yes backup restore_db.sh /backups/<file>.dump.gz
docker compose -f docker-compose.prod.yml exec db psql -U pulseboard -d restore_drill -c "select count(*) from users"
docker compose -f docker-compose.prod.yml exec db dropdb -U pulseboard restore_drill
```

Also keep `ENCRYPTION_KEY` and `.env.production` in your password manager. A database backup without
`ENCRYPTION_KEY` cannot decrypt stored monitor credentials.

---

## 9. Upgrades and migrations

```bash
cd ~/pulseboard
docker compose -f docker-compose.prod.yml exec backup backup_db.sh    # 1. take a fresh backup
git pull                                                              # 2. get the new code
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build   # 3. rebuild + restart
docker compose -f docker-compose.prod.yml ps                          # 4. everything "healthy"?
curl -s https://app.yourdomain.com/api/v1/health/ready
```

* The `migrate` service runs `alembic upgrade heads` on every `up`. The API and worker start only if it succeeds.
  A failed migration leaves the old containers running; check `logs migrate`.
* To run migrations by hand: `docker compose -f docker-compose.prod.yml run --rm migrate`.
* Downtime is usually a few seconds while containers restart. Schedule big upgrades outside your customers' business hours.
* To roll back: `git checkout <previous tag>` and `up -d --build`. If a migration must be reverted, restore the backup from step 1.
* Clean up old images now and then: `docker image prune -f`.

Path B: Railway, Render and Vercel redeploy on every push to your main branch. The API start command runs migrations first.

---

## 10. Go-live checklist

**Configuration**
- [ ] `APP_ENV=production`, and the API starts. The startup guard passing means the secrets, cookies, email, billing and SSRF settings are safe.
- [ ] `SECRET_KEY`, `ENCRYPTION_KEY`, `PAYMENT_WEBHOOK_SECRET` and `POSTGRES_PASSWORD` are unique random values, stored in a password manager.
- [ ] `.env.production` has mode `600` and is **not** in git (`git status` does not show it).
- [ ] `PUBLIC_WEB_URL` and `CORS_ORIGINS` are your `https://` domain.

**HTTPS and security**
- [ ] `https://app.yourdomain.com` has a valid certificate, and `http://` redirects to `https://`.
- [ ] Response headers include `Strict-Transport-Security`, `Content-Security-Policy` and `X-Frame-Options` (check in browser devtools → Network).
- [ ] `https://app.yourdomain.com/api/v1/dev/mailbox` and `/api/v1/docs` return **404**.
- [ ] Only ports 22, 80 and 443 are open (`ufw status`). Postgres is not reachable from the internet.
- [ ] Sign-in rate limiting works: 11 wrong passwords in a row return "Too many requests".

**Email**
- [ ] SPF, DKIM and DMARC are verified. A test email to Gmail shows PASS for all three.
- [ ] Signup verification, password reset and an invitation email all arrive in the inbox, not spam.

**Product**
- [ ] Sign up, verify, create a workspace, add a monitor for a public API: a check result appears within a minute.
- [ ] Break the monitor (point it at a 500 URL): an incident opens and the alert email arrives.
- [ ] A shared report link (`/r/...`) opens in a private window.
- [ ] Billing: a test-mode checkout completes and the plan changes after the provider webhook. Then switch to live keys.
- [ ] Your provider's webhook URL is configured as `https://app.yourdomain.com/api/v1/billing/webhooks/...` (see the billing docs).

**Operations**
- [ ] `/api/v1/health/ready` returns 200, and an external uptime monitor watches it every minute.
- [ ] Sentry receives a test error (optional but recommended).
- [ ] A backup file exists in `./backups/` **and** in your S3 bucket, and you practised a restore (section 8).
- [ ] Privacy policy, terms and the support email on the site are correct for your company and region (GDPR/DPDP).
- [ ] You know how to upgrade (section 9) and where the logs are: `docker compose -f docker-compose.prod.yml logs -f --tail 100 api worker`.

---

## Appendix: operations reference

| Task | Command (path A) |
|------|-------------------|
| Status | `docker compose -f docker-compose.prod.yml ps` |
| Logs (JSON) | `docker compose -f docker-compose.prod.yml logs -f --tail 200 api worker web caddy` |
| Find one request | Every response has an `X-Request-ID` header. Search the logs for it: `logs api \| grep <id>` |
| Restart one service | `docker compose -f docker-compose.prod.yml restart worker` |
| Database shell | `docker compose -f docker-compose.prod.yml exec db psql -U pulseboard` |
| Readiness detail | `curl -s https://app.yourdomain.com/api/v1/health/ready` (database and each worker role's heartbeat age) |

Health endpoints:
* `GET /api/v1/health/live`: the process is up (Docker healthcheck).
* `GET /api/v1/health/ready`: the database is reachable **and** the scheduler, checks and notifications workers have a heartbeat newer than `WORKER_HEARTBEAT_MAX_AGE_SECONDS`. Returns 503 otherwise. Point your uptime monitor here.
* `GET /api/v1/health`: the legacy combined check (API and database).

Scaling beyond one server: run more `worker` replicas first (jobs are claimed with `FOR UPDATE SKIP LOCKED`,
so this is safe). For several API instances, set `RATE_LIMIT_BACKEND=postgres` (or `redis`) so rate limits are
shared, and move Postgres to a managed service (path C).
