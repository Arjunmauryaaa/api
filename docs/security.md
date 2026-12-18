# Security model

## SSRF protection (app/services/ssrf.py, http_probe.py)
- Only `http`/`https`; credentials in URLs rejected; ports restricted (`PROBE_ALLOWED_PORTS`).
- Hostnames like `localhost`, `*.local`, `*.internal`, cloud metadata names are refused; numeric host tricks
  (`2130706433`, `0x7f000001`) are refused.
- DNS is resolved by the probe and **every** address is checked against private, loopback, link-local
  (incl. 169.254.169.254), CGNAT, multicast, reserved, IPv6 ULA/link-local, IPv4-mapped, NAT64 and 6to4 ranges.
- The connection is **pinned to the validated IP** (Host header + TLS SNI keep the hostname, so
  certificates are still verified), which closes DNS-rebinding gaps.
- Redirects are followed manually; each hop is re-validated; max 5. Response size and total time are bounded.
- Environment proxies are ignored (`trust_env=False`).
- Monitor creation is validated (URL + DNS) and rate-limited per workspace; the public probe is rate-limited
  per IP and stores nothing.
- Dev-only `SSRF_DEV_ALLOWLIST` permits exact `host:port` pairs (for the local sample API) and is refused in production.
- **Infrastructure layer (to do before public launch):** run workers in a network segment with egress
  rules that block private ranges and metadata endpoints as a second line of defence.

## Secrets
- Monitor credentials and webhook signing secrets are encrypted at rest with Fernet (`ENCRYPTION_KEY`,
  kept outside the database). They are write-only: APIs return only a masked hint.
- `Authorization`/`Cookie` headers can't be stored as plain monitor headers: they must use the auth step.
- Logs pass through a redaction filter for bearer tokens, API keys and passwords.

## Authentication & authorisation
- bcrypt password hashing, password policy, email verification, password reset (1 h single-use tokens),
  server-side sessions (revocable; password change/reset signs out other sessions).
- Roles owner/admin/member/viewer (app/core/permissions.py); nobody can grant a role above their own;
  last owner can't be removed; members can be restricted to selected clients.
- Rate limits on signup, login, verification, reset, invitations, public probe, reports, run-now and test requests.
  Login counts only *failed* attempts: 10 per account+IP and 50 per IP per 15 min, 100 per account per hour, so
  one office behind a NAT is not locked out and an attacker cannot lock a victim out from other networks.
  Storage (`RATE_LIMIT_BACKEND`): `memory` (one API process), `postgres` (shared `rate_limit_counters` table) or
  `redis` (`REDIS_URL`); shared stores fail open if unreachable.
- Client IPs come from `X-Forwarded-For` only when the direct peer is in `TRUSTED_PROXIES` (Caddy / Docker
  network in production); the header is read right-to-left so spoofed values are ignored.
- Audit log of significant actions.

## Payments
- Paid features unlock only after an HMAC-verified provider webhook; events are idempotent by provider event id.
  The browser success redirect does nothing on its own.

## Public tools & sharing
- JSON, JWT, schema, diff, cron and OpenAPI tools run entirely in the browser.
- Report share links use 192-bit random tokens stored hashed, optional expiry, revocable, and expose only
  aggregate data (no URLs, credentials or response bodies).

## Privacy defaults
- Response bodies are **not** retained unless a workspace enables it; only status, timings and the JSON
  shape (paths and types, no values) are stored. History is pruned per plan retention.

## Production hardening (see docs/deploy.md)
- Web: Content-Security-Policy (no third-party scripts; `frame-ancestors 'self'`), HSTS, X-Frame-Options,
  Referrer-Policy, Permissions-Policy, COOP. API: strict CORS from `CORS_ORIGINS`, HSTS, `X-Request-ID` on every response.
- Dev-only endpoints (`/api/v1/dev/mailbox`, OpenAPI docs, sandbox payment/simulation routes) are not served in production.
- Sentry (optional) never receives request bodies, cookies, auth headers, query strings, local variables or user data.
- Containers run as non-root; only Caddy exposes ports; Caddy only issues certificates for verified status-page domains.
