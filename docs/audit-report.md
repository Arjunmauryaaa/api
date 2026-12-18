# Pulseboard QA audit report

Audited: 2026-12-18, 12:44–14:32 IST (07:14–09:02 UTC). Independent QA, black-box first, with code pointers for the suspected cause.
Method: real user journeys in Chromium (Playwright) plus direct API calls. I used new accounts that I created myself (`owner1-…@qa-pulse.dev`, `mem-…`, `view-…`); the demo account was used read-only.
Evidence: screenshots are in `%TEMP%\pb-audit\shots\` (`C:\Users\nishant\AppData\Local\Temp\pb-audit\shots\`). The scripts are in `%TEMP%\pb-audit\`.

> **Environment caveats**
> - At about 13:50 IST another session was mid-edit (`shell.tsx` imported a `./simple/nav` that didn't exist yet). Every `/app` page returned HTTP 500 for a few minutes. This was not counted as a product bug.
> - At 14:21 there was one transient `GET /auth/me` → 500, during an API restart by others.
> - From about 14:00 the dashboard is the new **Simple view** (a tour, "Home / APIs / Problems" navigation), which five builder agents are actively changing. UI findings after that time are timestamped and refer to that state.
> - Import was audited at 14:26–14:32 IST. Files in `components/app/import/*` were last modified at 12:44, so the area was stable.

## Summary

**Verdict: the core product works end to end.** The fundamentals are solid:
- signup, verify, onboarding, then client, project and the monitor wizard;
- checks, then incident, alert email, acknowledge, comment, and auto-resolve;
- schema validation and breaking-change detection with baseline approval;
- signed-webhook deliveries with retries;
- sandbox billing upgrades through verified webhooks;
- reports, PDF and share link, with revoke;
- team roles with client restriction, enforced by the API;
- auth recovery;
- SSRF protection and secret masking;
- all 13 free tools;
- universal import, including the chained-Postman runner and sign-in-first monitors.

I found **no flow that cannot be completed.** It is **not launch-ready**, however, for these reasons:
1. **Import creates destructive monitors (Blocker for launch).** An imported `DELETE` request becomes a live monitor that deletes the customer's record every 5 minutes. Imported `POST`/`PATCH` requests keep creating or changing data on every check. This happened even though the user explicitly chose *not* to run the delete in the test run.
2. **A billing loophole.** `POST /billing/change-plan` switches the same plan between monthly and annual with no payment.
3. **Client reports contradict themselves.** Three different downtime figures appear, and "SLA missed" is shown next to "error budget 36% used".
4. **Mobile layouts are broken.** Four pages scroll sideways at 390 px.
5. **Scope gaps.** There is no workspace or account deletion and no invoice download. Chat alerts and scheduled reports are not built. 2FA and a real payment provider are not built yet; builders are working on those.

## Findings, ranked

Severity: **Blocker** = a core flow can't be completed or causes damage; **Major** = a feature is broken or missing against scope; **Minor**; **Polish**.

The "Builder area" column marks overlap with the five parallel builders: Deploy, Payments/2FA/Legal, Status pages/Scheduled reports/Chat alerts, Alerts/Dependency/CI, and Simple views/Marketing.

| ID | Sev | Area | Summary | Suspected file / endpoint | Builder area |
|---|---|---|---|---|---|
| A-01 | **Blocker** | Import | An imported `DELETE` endpoint becomes an active scheduled monitor that deletes real data on every check. This happens even when the user left "Delete Role" unticked in Run collection, and it breaks the sibling monitors. | `apps/api/app/modules/imports.py` `commit` (~L861–1050): no write-method handling at commit | Simple Import |
| A-02 | **Major** | Import | Imported `POST`/`PATCH` monitors create or change records on every check (a new group and role every 5 minutes, forever), with no warning or opt-in at review time. IDs captured during the run (`roles/6`) are frozen into URLs, so they 404 once the record is gone. | same; `services/setup_step.py`, `import_checks.py` | Simple Import |
| A-03 | **Major** | Billing | `POST /billing/change-plan {plan_code: same, billing_cycle: other}` switches monthly↔annual instantly with **no checkout and no payment**. `current_period_end` is not changed. The UI uses checkout, but the API is open. | `apps/api/app/modules/billing.py` `change_plan` L210–237 (`is_upgrade` is false for the same plan, so it falls into the downgrade path) | Payments |
| A-04 | **Major** | Reports | One report shows three different downtimes: header **7m 54s** (incident time), SLA "downtime used **3m 40s** of 10m 5s", and "worst endpoint down **11m 0s**". At 38.9% uptime it says "SLA missed" *and* "Error budget burn 36% · 6m 25s left". The PDF repeats this. | `services/report_generator.py` (L164 defines downtime as incident duration); SLA in `services/analytics.py` (span-based); `components/app/analytics/report-deep.tsx` | Scheduled reports |
| A-05 | **Major** | Mobile | At 390×844, these pages are wider than the viewport, so the whole page scrolls sideways: `/app/projects/{id}` (591 px), `/app/reports/{id}` (722 px), `/app/team` (631 px), `/app/integrations` (745 px). Tables aren't wrapped in a scroll container. | `components/app/ui.tsx` table wrapper (L450 `overflow-x-auto` not used by these tables); `ops/team.tsx`, `ops/report-detail.tsx`, `ops/integrations.tsx` | Simple views |
| A-06 | Minor | Security / roles | Viewers and **client-restricted members** can `GET /notification-channels` and see every channel's recipient emails and webhook URLs, including channels scoped to clients they can't see. Webhook URLs often embed secrets (for example Slack-style hook URLs). | `apps/api/app/modules/notifications.py` `list_channels` (no role check, no client filter) | Chat alerts |
| A-07 | Minor | Notifications (dev) | Webhooks can't be tested end to end locally. The UI rejects any non-https URL ("Use an https:// URL."), even the allowlisted `http://127.0.0.1:8099`. `SSRF_DEV_ALLOWLIST` contains only `127.0.0.1:8099`, so no local receiver port is possible. I could not observe the signature header; I verified it by code review only (`core/security.py sign_payload`). | `components/app/ops/integrations.tsx` L277; `.env` `SSRF_DEV_ALLOWLIST` | Chat alerts |
| A-08 | Minor | Monitors | "Delete" is only a soft **Archive**. Archived monitors disappear for good: there is no UI or API to list, restore or permanently delete them (`GET /monitors?status=archived` → 422). Archived monitors still count in reports ("4 monitored APIs", M2 with 0 checks). | `modules/monitors.py` `archive_monitor` L733, list status pattern; `report_generator.py` | — |
| A-09 | Minor | Reports / share | A revoked or invalid share link `/r/<token>` returns **HTTP 200** with an "invalid or revoked" message, a soft 404 (the API correctly returns 404). | `apps/web/app/r/[token]/page.tsx`, `ops/public-report.tsx` | — |
| A-10 | Minor | Billing | No proration. Switching Agency monthly (₹1,999, just paid) to annual charges the full ₹19,990. Paid downgrades apply instantly with no credit. Agency Pro → Agency is allowed while owning 2 workspaces (Agency limit 1): `overages_for` ignores `workspaces`. | `modules/billing.py` `change_plan`, `services/entitlements.py overages_for` | Payments |
| A-11 | Minor | Billing | Invoices have no download, PDF or receipt link, and no tax fields. | `ops/billing.tsx`, `GET /billing/invoices` | Payments |
| A-12 | Minor | Integrations | On desktop (1440 px), the webhook-docs Node.js code card overflows; the document becomes 1566 px wide. | `components/app/ops/webhook-docs.tsx` (grid column needs `min-w-0`) | — |
| A-13 | Minor | Reports | The report title defaults to "Monthly reliability report" for a 7-day period. In the PDF, the "Daily uptime" y-axis starts at 40, so a 38.9% day is drawn off-axis. | `modules/reports.py` `KIND_TITLES`; `report_generator.py` chart | Scheduled reports |
| A-14 | Minor | Monitors | The same failure (HTTP 404 with expected 200) is shown as **Down** on "Get Role" and as **Degraded** on "Get Duplicate Role" after Complete setup. | `services/check_runner.py` / `import_checks.py` presets for un-run endpoints | Simple Import |
| A-15 | Minor | Time zones | Mixed time zones on one page: the report page shows "Generated 12:59 PM" (browser IST) next to share rows "07:30 AM" (UTC). Heatmaps say "Hours in Asia/Calcutta" while the user and workspace time zone is UTC. *Already being fixed per main.* | `ops/report-detail.tsx`, `analytics/heatmaps.tsx` | (in progress) |
| A-16 | Minor | Auth rate limits | Login is limited to 10 per 5 minutes **per IP** across all accounts, and signup to 10 per hour per IP. An agency office behind one NAT locks everyone out (I hit it during testing). | `app/core/ratelimit.py`, `modules/auth.py` L167/L186 | Deploy |
| A-17 | Minor | Contact | Contact-form submissions are emailed to `EMAIL_FROM` (`alerts@pulseboard.local`). There is no `SUPPORT_EMAIL` or inbox setting. | `modules/public.py` `/contact` | Legal / Marketing |
| A-18 | Polish | Team / invite | An invited user must verify their email separately, although clicking the invite email already proves ownership. That is two emails and two clicks before joining. | `ops/invite.tsx`, `modules/auth.py` signup | — |
| A-19 | Polish | Billing copy | "Free ₹0 / year" in the annual toggle. Checkout is titled "Upgrade to Agency" when only switching to annual on Agency. | `ops/billing.tsx`, `ops/checkout.tsx` | Payments |
| A-20 | Polish | Limits copy | "Your Free plan allows 1 team members." | `services/entitlements.py` | — |
| A-21 | Polish | Import copy | Complete setup says "imported by a teammate" even to the importer. Non-secret IDs are labelled "Encrypted on save. Nobody can read it back". | `import/credentials-page.tsx` | Simple Import |
| A-22 | Polish | Free plan | The auto-created "Owner email" channel uses 1 of the Free plan's 2 channel slots. | `modules/workspaces.py` create | — |
| A-23 | Polish | Docs | UI and webhook docs list an `incident.updated` event; `docs/api-reference.md` lists only opened, resolved and test. | `docs/api-reference.md` | — |
| A-24 | Polish | 404 | The 404 page title is the generic site title, not "Page not found". | `apps/web/app/not-found.tsx` | Marketing |
| A-25 | Polish | Analytics | 90d previous-period deltas are computed against almost no data (552 checks), giving "+107,864%" check-count changes. Suppress deltas when the previous period is under ~10% of the current. | `services/analytics.py` | Simple Analytics |

### Reproduction details for the top findings

**A-01 / A-02 (Import writes).**
1. Owner on Agency → `/app/monitors/import`. Upload `apps/api/tests/fixtures/imports/chained_collection.json`.
2. Continue. Pick a client; the new project is the default. Continue.
3. **Run collection.** The dialog lists POST Login, POST Create Group, POST Create Role, PATCH Update Role, and DELETE Delete Role. DELETE is unticked by default; I left it unticked. Run: 7 passed, 2 skipped. Continue, then Create.
4. **Expected:** write endpoints are created paused, or need explicit opt-in (with DELETE never scheduled by default).
5. **Actual:** `GET /monitors` shows all 9 monitors created. `DELETE http://127.0.0.1:8099/v1/roles/6` is **operational/ready**, its scheduled check returned 200 (it deleted role 6), and now `GET /v1/roles/6` and `PATCH /v1/roles/6` are **down** with `Expected HTTP 200, got 404`. POST monitors create a group and a role every interval.

Evidence: `shots/imp-run-confirm.png`, `imp-run-result.png`, `imp-review.png`; API output in `%TEMP%\pb-audit\imp6.py` and `imp7.py` runs.

**A-03 (Billing loophole).** As the owner on a paid Agency plan (monthly):

```
POST /api/v1/billing/change-plan {"plan_code":"agency","billing_cycle":"annual"}
→ 200 {"billing_cycle":"annual", "current_period_end": unchanged, …}
```

No checkout, no invoice, no webhook. The reverse direction (annual → monthly) also returns 200.

**A-04 (Report contradictions).**
1. Owner → Reports → New report. Client Acme, Last 7 days, with 1 incident resolved and 1 open.
2. Screen and PDF (`shots/p1-report-detail.png`, `p1-report-pdf-p1.png`):
   - "Downtime 7m 54s";
   - Service level "Downtime used 3m 40s of 10m 5s allowed";
   - "Error budget burn 36% · 6m 25s left", next to "SLA missed" at 38.889%;
   - "worst endpoint down 11m 0s".

**A-05 (Mobile).** Load any of the four pages listed at 390×844 as demo: `document.documentElement.scrollWidth` > 390. Screenshots: `shots/m-demo_app_team.png`, `m-demo_app_integrations.png`, `m-demo_app_reports_*.png`, `m-demo_app_projects_*.png`.

**A-06 (Channels visible to restricted users).** Invite a member, restrict them to Client0 (`PATCH /workspaces/{ws}/members/{id} {"all_clients":false,"client_ids":[…]}`), then as the member call `GET /notification-channels`. It returns every channel with recipients and URLs (viewers likewise).

## Scope gaps (promised in the docs, blueprint or UI copy, but missing or stubbed)

1. **Workspace deletion.** The Team page says the owner can delete the workspace, but there is no `DELETE /workspaces/{id}` and no UI. **Account deletion and data export** are also missing (a GDPR/privacy-policy expectation). (Legal)
2. **Real payment provider.** Sandbox only, plus invoice PDFs, proration and tax/GST fields. (Payments; roadmap)
3. **2FA.** Absent. (Payments/2FA builder)
4. **Slack / Teams / Discord alerts.** The UI says "chat apps soon"; only email and webhook exist. (Chat alerts builder)
5. **Scheduled or recurring reports.** Reports are manual snapshots only. (Scheduled reports builder)
6. **Public status pages per client.** The `/status` page covers only Pulseboard's own system status. (Status pages builder)
7. **Archived-monitor management.** There is no way to restore or purge archived monitors (A-08).
8. **Webhook testing in dev.** There is no request-inspector or receiver for webhooks, and the allowlist blocks a local receiver (A-07).
9. **Roadmap "Later" items still absent.** Client-viewer role, public API keys, multi-region checks, and Redis-backed rate limiting.

## Verified working (do not break)

- **Auth:**
  - signup with validation, verify email (dev mailbox), login, logout (session revoked → 401);
  - change password (old password rejected, other sessions signed out);
  - forgot → reset (single-use token, weak password rejected, other sessions revoked);
  - invalid verify or reset tokens give a clean error;
  - cookie is `HttpOnly; SameSite=Lax` (Secure is off only because `COOKIE_SECURE=false` in dev).
- **Onboarding:** workspace → client → project → monitor CTA. Import CTA present.
- **Monitor wizard:**
  - 7 steps with field validation; 20 operators;
  - test request with timings, preview and rule results; Review → Create;
  - edit from the monitor page, pause and resume, run-now, archive.
- **Validation and change detection:**
  - status, content-type, latency and JSON-path assertions;
  - JSON Schema (gated on Free with 402);
  - baseline approve (API and UI dialog), compare-baseline, breaking-change detection (`userId` removed → breaking).
- **Incidents:**
  - opened after 2 consecutive failures, with dedup;
  - acknowledge, comment and timeline;
  - auto-resolve on recovery with duration;
  - `[Down]` and `[Recovered]` emails.
- **Notifications:**
  - email channels, plus webhook channels via the API;
  - secret shown once only, `has_secret` without the value;
  - test sends; delivery log;
  - retries with backoff (404/405 → pending, next attempt scheduled); `MAX_ATTEMPTS=6`.
- **Plan limits (Free):** monitors 3, clients 3, projects 5, team 1, workspaces 1, 5-min interval, schema, baseline, webhooks, reports. All gated with 402 and clear messages. Archiving frees a slot.
- **Billing:**
  - sandbox checkout → signed webhook → plan active, with invoice rows;
  - monthly→annual via the UI uses checkout;
  - downgrade blocked when usage exceeds the target plan (409 with details);
  - cancel at period end, then resume;
  - unsigned provider webhook → 400 `INVALID_SIGNATURE`.
- **Reports:**
  - generate with the deep section;
  - PDF (valid, 2 pages, correct tables);
  - share link (no URLs, emails or secrets leaked in HTML or JSON);
  - revoke → API and PDF 404.
- **Team:**
  - invite by email (member and viewer);
  - accept via signup;
  - client restriction: restricted member sees only Client0; other ids → 404; create → 403;
  - viewer: read-only (ack, comment, run-now, create, invite and billing all 403; UI hides edit controls);
  - last owner can't leave (409); viewer can't self-promote (403);
  - removed member loses access.
- **Workspaces:**
  - rename; profile update;
  - second workspace on Agency Pro (billed separately as Free);
  - switcher works;
  - cross-workspace id → 404.
- **SSRF:**
  - blocked on create, test and public probe (test returns a diagnosis): 169.254.169.254, localhost:22, 10/8, 192.168/16, 127.0.0.1:8000, decimal and hex IPs, `[::1]`, credentials in URL, `metadata.google.internal`, `*.nip.io`, `ftp://`, `localtest.me`, `127.1`;
  - patching a monitor to a metadata URL → 400.
- **Secrets:** bearer token never echoed (masked hint); `Authorization` header refused as a plain header (422).
- **Public site:**
  - all 23 marketing and auth routes return 200 with no console errors and no overflow at 1440 px;
  - 37 internal links OK; robots and sitemap correct; 404s for unknown routes; contact form submits.
- **Free tools (all 13 used with real input):** JSON formatter (format and error location), diff, validator, schema generator, JWT decoder (expiry), cron (next runs, invalid input), cURL→fetch and cURL→python, HTTP status lookup, OpenAPI viewer (sample spec), response-time checker, API status checker (blocks metadata), response validator (missing, type and format errors).
- **Demo analytics:**
  - 24h/7d/30d/90d all load;
  - portfolio, client analytics and client row agree (Harbor Travel 99.693%);
  - overview 30d (99.819%) ≈ analytics 30d (99.818%);
  - no NaN or undefined on any dashboard route; no infinite skeletons.
- **Import:**
  - all 8 fixtures parse (Postman with environment, chained Postman, OpenAPI 3.1 YAML, Swagger 2, HAR, cURL, CSV, text), plus OpenAPI by link;
  - chained collection wiring works: Login → token "fresh before every check", group/role IDs captured;
  - a non-developer reaches running monitors **without typing any value** (only picks a client);
  - Run collection has a write-confirmation dialog (DELETE off by default);
  - "Needs details" monitors are created paused; Complete setup (`/app/monitors/credentials`) fills one value and starts the monitor;
  - the sign-in-first monitor still passes after the 45 s token expiry (run-now at +60 s → 200);
  - the token is never returned by the API.
