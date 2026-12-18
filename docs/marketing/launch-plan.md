# Pulseboard launch plan

A practical kit for launching Pulseboard as a solo founder or small team. Copy the drafts, edit them in your own voice, and post them yourself. Nothing here should be posted word for word without checking it against what the product does on launch day.

> **Honesty rules (apply to every post, ad and email):** no claims of global or multi-region monitoring, SLAs, certifications (SOC 2, ISO, etc.), customer counts, logos or testimonials until they are real and you can prove them. Say "launching" for anything not live yet.

---

## 1. Who it is for

### Ideal customer (primary)
**Small and mid-size software agencies (5 to 60 people)** that build and run apps for several clients at once: web shops, mobile studios, Shopify / WordPress / headless builders, outsourced dev teams. They typically have:

- 5 to 40 client projects live, each calling its own backend plus payment, SMS, email, maps and auth APIs;
- a project manager or account manager who hears about outages *from the client*, before the developers know;
- a Postman collection or OpenAPI file for most projects already;
- a monthly client call where "how reliable was everything?" is answered by guesswork.

### Secondary customers
- **Freelance developers** who maintain 3 to 10 client apps alone.
- **SaaS product teams** that depend on many third-party APIs.
- **Project managers and business analysts** who need to know "is it working, and whose fault is it?" without reading logs.

### Who it is *not* for (yet)
- Large enterprises that need multi-region probes, on-prem agents or formal compliance certificates.
- Teams that want full infrastructure monitoring (servers, logs, traces). Pulseboard watches APIs, not servers.

### One-line pitch
> **Know the moment any client API breaks, and exactly why, in plain English.**

### Short pitch (30 seconds)
> Pulseboard is API monitoring built for agencies. Import your Postman collection, OpenAPI file, cURL or HAR and every endpoint becomes a monitor in seconds, grouped by client and app. When something fails, you get one confirmed alert that says what broke, whose side it is on (yours, the API provider's, or the network) and how to fix it, in plain English, so even your project managers can act on it. Then send each client a branded reliability report.

### The seven differences (use these consistently)
1. **Built for agencies:** client → app → API, with per-client reports and status pages.
2. **Import everything:** Postman, OpenAPI, cURL, HAR. No manual setup of 40 endpoints.
3. **Every failure explained** in plain English: what happened, whose side, how to fix it.
4. **Non-developers can use it:** a Simple view for PMs, BAs and account managers.
5. **Confirmed alerts:** we re-check before alerting, so fewer false alarms *(launching)*.
6. **Third-party watch:** watch the payment, SMS and email services your clients depend on *(launching)*.
7. **Checks in CI:** run the same checks in your pipeline before you deploy *(launching)*.

Also launching: white-label status pages, scheduled client reports, Slack and Microsoft Teams alerts, two-factor sign-in.

### Pricing (from `apps/api/app/core/plans.py`, verify before posting)
Prices are in **INR** and are marked in the catalogue as hypotheses to validate with customers.

| Plan | Monthly | Annual | Key limits |
|---|---|---|---|
| Free | ₹0 | ₹0 | 3 monitors, 5-minute checks, 7-day history, email alerts |
| Developer | ₹499 | ₹4,990 | 20 monitors, 1-minute checks, 30-day history, schema checks, basic reports |
| Agency | ₹1,999 | ₹19,990 | 100 monitors, 5 members, 90-day history, branded + shareable reports |
| Agency Pro | ₹4,999 | ₹49,990 | 250 monitors, 20 members, 1-year history, audit logs |

If the catalogue changes (for example a 5-API free tier or USD pricing), update this table and the website at the same time. Never quote a price in a post that the checkout does not charge.

---

## 2. Before you go live (readiness checklist)

Close these before inviting strangers. Most are an afternoon each.

**Legal and trust**
- [ ] Terms, Privacy and Cookie pages reviewed (ideally by a lawyer) and linked in the footer and signup form.
- [ ] A real company name and contact address on the Contact and Terms pages.
- [ ] A Data Processing Addendum (DPA) template ready for agencies that ask.
- [ ] Security page says only what is true (encryption of stored secrets, masking of tokens in evidence, etc.).

**Payments**
- [ ] Payment provider (Razorpay / Stripe) switched from test to **live mode**, webhooks pointed at production and verified with a real ₹1 test purchase and refund.
- [ ] GST / tax invoice details correct; invoices downloadable.
- [ ] Cancel, downgrade and failed-payment (grace period) flows tested end to end.

**Operations**
- [ ] Pulseboard monitors itself: an external uptime check on the web app, the API `/health` and the worker heartbeat, alerting to your phone.
- [ ] Database backups automated **and a restore tested once**.
- [ ] Error tracking (e.g. Sentry) on web, API and worker.
- [ ] Email deliverability: SPF, DKIM and DMARC set on the sending domain; alert emails tested against Gmail and Outlook spam folders.
- [ ] Rate limits and signup abuse protection (captcha or email verification) on.
- [ ] A status page for Pulseboard itself (use your own white-label status page once it ships).

**Support**
- [ ] A support inbox (support@yourdomain) that you check twice a day, with an auto-reply giving expected response time.
- [ ] An in-app "Help" / feedback link.
- [ ] 10 short help articles: import Postman, import OpenAPI, add credentials, read a failure explanation, send a client report, invite a teammate, set alert recipients, pause a monitor, change plan, delete account.

**Product polish**
- [ ] Onboarding works from a blank account in under 3 minutes (sample API one-click works in production).
- [ ] Time zone is detected at signup so alert times look right.
- [ ] Every marketing claim cross-checked against the live product.
- [ ] Analytics on the site (privacy-friendly: Plausible / PostHog) with signup and "first monitor created" events.

---

## 3. The 30-day launch plan

### Days 1 to 10: pre-launch (build the audience)
| Day | Do this |
|---|---|
| 1 | Finish the readiness checklist above. Set up a waitlist / "get early access" form on the homepage. |
| 2 | Record the demo video (see `demo-video-script.md`). Make a 20-second cut for social. |
| 3 | Write 3 blog posts from the SEO list below (start with 502, SSL expired, 429). |
| 4 | Make a list of 100 agencies on LinkedIn / Clutch / GoodFirms (5 to 60 people, show client work in apps). |
| 5 | Personally onboard 5 friendly agencies or freelancers for free. Watch them use it on a call. Fix the top 3 confusions. |
| 6 | Start LinkedIn outreach: 10 messages/day using the templates in section 5. |
| 7 | Post a "building in public" thread: why agencies hear about outages from clients first. |
| 8 | Prepare the Product Hunt page: tagline, 5 gallery images, demo video, first comment. Find a hunter or self-hunt. |
| 9 | Ask the 5 early users for honest feedback quotes **you may publish with their permission** (only real ones). |
| 10 | Send the waitlist a "we launch on day 15" email. |

### Days 11 to 15: launch week
| Day | Do this |
|---|---|
| 11 | Post on Indie Hackers (draft below). |
| 12 | Post in relevant subreddits (draft below), following each subreddit's self-promotion rules. |
| 13 | Final check of signup, checkout and alert emails in production. |
| 14 | Show HN (Tuesday to Thursday, about 8 to 10 am US Eastern works best). |
| 15 | **Product Hunt launch** (00:01 Pacific). Reply to every comment within the hour all day. |

### Days 16 to 30: follow-through
| Day | Do this |
|---|---|
| 16 | Thank-you post with honest launch numbers (signups, what you learned). |
| 17 to 20 | Email every new signup personally: "What were you hoping Pulseboard would do?" |
| 18 | Publish 2 more SEO posts. Add "Monitor this API 24/7 free" CTA on every free tool. |
| 20 | Turn on the referral program (section 7). |
| 21 to 25 | Continue 10 LinkedIn messages/day. Offer a free 15-minute "client API health check" call. |
| 24 | Write a case-study style post about one early user (with their permission, using their real numbers only). |
| 26 | Submit to directories: SaaSHub, AlternativeTo, G2 (free profile), Capterra, BetaList, There's An AI For That only if relevant. |
| 28 | Review metrics (section 9). Pick the one channel that worked best; double it next month. |
| 30 | Publish a "30 days of Pulseboard" changelog post and email it to all users. |

---

## 4. Drafted launch posts

### Product Hunt
**Name:** Pulseboard
**Tagline (60 chars max):** API monitoring for agencies, explained in plain English

**Description:**
> Pulseboard watches every API your clients' apps depend on and tells you, in plain English, what broke, whose side it is on and how to fix it.
>
> - Import a Postman collection, OpenAPI file, cURL or HAR and get monitors in seconds
> - Organise by client → app → API, the way agencies actually work
> - Simple view for project managers, Detailed view for developers
> - Branded reliability reports you can send to each client
>
> Free plan available, no card needed.

**First comment (maker):**
> Hi Product Hunt! I built Pulseboard after watching agency teams find out about broken APIs from their clients' angry emails.
>
> Most monitoring tools tell you "500 error" and stop there. A project manager can't do anything with that. Pulseboard turns every failure into a sentence like "The payment provider's server is having problems. This is on their side, not yours. Check their status page and retry in a few minutes."
>
> What's live today: import from Postman/OpenAPI/cURL/HAR, response checks, plain-English failure explanations, client reports, email alerts.
> Launching next: white-label status pages, Slack/Teams alerts, confirmed alerts, third-party dependency watch, CI checks.
>
> Honest limits: we check from one region today, so we're not the tool for global latency maps. I'd love feedback on what would make you switch from your current setup.

### Show HN
**Title:** Show HN: Pulseboard – API monitoring that explains failures in plain English

**Text:**
> I've been building Pulseboard, an API monitor aimed at software agencies that look after many client apps.
>
> Two things I wanted that I couldn't find together:
>
> 1. Import instead of setup. Point it at a Postman collection, OpenAPI spec, cURL command or HAR file and it creates monitors (with the response checks inferred from examples).
> 2. A diagnosis for every failure. Each failed check goes through a pure function that walks the phases (DNS → connect → TLS → request → status → JSON → assertions → schema → breaking change → slow) and returns a code, a plain-English explanation, whose side it's on and suggested fixes. Evidence is masked (allowlisted headers, 2 KB body excerpt, secret-looking keys redacted).
>
> Stack: Next.js, FastAPI, Postgres, a separate worker.
>
> Limitations: single region for now, no SLA, small team. There's a free tier and 13 free browser tools (JSON diff, JWT decoder, cURL converters, etc.) that need no signup.
>
> I'd value criticism of the diagnosis wording in particular: where is it wrong or vague?

### Reddit (r/webdev, r/SaaS, r/agency, r/freelance; read each sub's rules first, some only allow this in weekly threads)
**Title:** I built a tool so my agency stops hearing about broken APIs from clients first. Feedback welcome

> Context: in agency work we had ~20 client apps, each depending on its own backend plus Stripe/Razorpay, SMS, email and maps APIs. We kept finding out about outages from the client.
>
> So I built Pulseboard. You import your Postman collection or OpenAPI file, it turns each endpoint into a monitor grouped by client, and when something fails it tells you in plain words what happened and whose side it's on (yours, the provider's, or the network).
>
> It has a free plan, and the free JSON/JWT/cURL tools on the site need no account.
>
> Not trying to spam. I genuinely want to know: how do you monitor client APIs today, and what would make you switch?

### Indie Hackers
**Title:** Launching Pulseboard: API monitoring for agencies (and what I learned positioning against giants)

> The API monitoring space is crowded: UptimeRobot, Better Stack, Checkly, Postman Monitors. They're all good, and more mature than me. So I didn't try to beat them at their game.
>
> Instead I picked a narrow customer, small software agencies, and three things they told me hurt:
> - setting up 40 monitors by hand per client,
> - alerts nobody outside the dev team can understand,
> - no easy way to show a client "your APIs were reliable this month".
>
> Pulseboard imports from Postman/OpenAPI/cURL/HAR, explains every failure in plain English with whose side it is, and generates branded client reports.
>
> Pricing is in INR for now (free, ₹499, ₹1,999, ₹4,999 per month) and I'm still validating it, so I'd love opinions.
>
> Launching on Product Hunt on [date]. Happy to share numbers after.

---

## 5. LinkedIn outreach templates (agencies)

Rules: personalise the first line every time, keep it under 80 words, never attach a link in the connection request, and stop after one follow-up.

**1. Connection request (founder/CTO)**
> Hi {first}, I saw {agency} builds {type of apps} for clients like {client}. I'm building a tool that tells agencies the moment a client API breaks, in plain English. Would love to connect.

**2. After connecting: the problem question**
> Thanks for connecting, {first}. Quick question: when one of your client's APIs goes down (payment, login, a third-party SMS service), who usually notices first, your team or the client?

**3. The import angle**
> Hi {first}, if your team already has Postman collections for client projects, Pulseboard turns them into 24/7 monitors in about a minute, grouped by client. Happy to set it up on one of your projects for free so you can see if it's useful.

**4. For project / account managers**
> Hi {first}, as a PM at {agency} you probably get the "is the app down?" message before anyone else. Pulseboard gives PMs a plain-English view: what broke, whose side, what to tell the client. Free to try. Want me to send a 60-second demo?

**5. The client report angle**
> Hi {first}, do you send clients a monthly report? Pulseboard generates a branded reliability report per client (working time, problems, speed) that you can share as a link or PDF. Could be a nice extra for your retainers.

**6. Third-party dependency angle**
> Hi {first}, many outages agencies get blamed for are actually on the payment or SMS provider's side. Pulseboard tells you whose side a failure is on, so you can tell the client with confidence. Worth a look?

**7. Free health check offer**
> Hi {first}, I'm offering 10 agencies a free 15-minute "client API health check": you share a Postman file or a few URLs, I show you what's slow or fragile. No pitch unless you ask. Interested?

**8. After a public outage (use only for real, recent ones)**
> Hi {first}, yesterday's {provider} outage hit a lot of apps. Did any of your clients notice before your team did? That's exactly the gap Pulseboard closes. Happy to show you how.

**9. Freelancer variant**
> Hi {first}, as a freelancer looking after several client apps, you can't watch them all day. Pulseboard checks them every few minutes and explains any failure in plain words. The free plan might be all you need.

**10. Polite follow-up (one only)**
> Hi {first}, just bumping this in case it got buried. If API monitoring isn't a priority right now, no worries at all. If it is, I can set it up for one client project in a 15-minute call.

---

## 6. 20 SEO blog topics mapped to diagnosis codes

Each post: explain the error in plain English, whose side it is usually on, how to fix it, then a soft CTA to the matching free tool and "Monitor this API 24/7 free". Codes come from `CODES` in `apps/api/app/services/diagnosis.py`; tools from `apps/web/lib/tools/registry.ts` (`/tools/<slug>`).

| # | Post title | Diagnosis code | Link to free tool |
|---|---|---|---|
| 1 | What does a 502 Bad Gateway mean, and whose fault is it? | `http_bad_gateway` | http-status-code-lookup, api-status-checker |
| 2 | 503 Service Unavailable: what to do in the next 10 minutes | `http_unavailable` | api-status-checker |
| 3 | 504 Gateway Timeout explained for non-developers | `http_gateway_timeout` | response-time-checker |
| 4 | 500 Internal Server Error: a checklist for agencies | `http_server_error` | http-status-code-lookup |
| 5 | SSL certificate expired: what to do (and how to never be surprised again) | `tls_expired` | api-status-checker |
| 6 | "Hostname mismatch" SSL errors in plain English | `tls_hostname_mismatch` | api-status-checker |
| 7 | 401 Unauthorized vs 403 Forbidden: the difference that matters | `http_auth`, `http_forbidden` | jwt-decoder |
| 8 | Is your API key expired? How to read a JWT in 30 seconds | `http_auth` | jwt-decoder |
| 9 | 429 Too Many Requests: rate limits and the Retry-After header | `http_rate_limited` | http-status-code-lookup |
| 10 | 404 on an API that worked yesterday: 5 likely causes | `http_not_found` | openapi-viewer |
| 11 | DNS "not found" errors: why your API vanished | `dns_not_found`, `dns_failure` | api-status-checker |
| 12 | Connection refused vs connection timeout: what each tells you | `connect_refused`, `connect_timeout` | api-status-checker |
| 13 | Read timeout: when an API answers too slowly to count | `read_timeout` | response-time-checker |
| 14 | How fast should an API respond? Setting a sensible speed limit | `slow_response` | response-time-checker |
| 15 | "Unexpected token in JSON": why an API returned HTML instead | `invalid_json` | json-formatter, json-validator |
| 16 | Breaking API changes: how to spot a removed field before users do | `breaking_change` | json-diff |
| 17 | JSON Schema for beginners: catching wrong data, not just errors | `schema_failed` | json-schema-generator, api-response-validator |
| 18 | A 200 OK can still be broken: writing response checks | `assertion_failed` | api-response-validator |
| 19 | Redirect loops and "too many redirects" in APIs | `redirect_loop`, `too_many_redirects` | api-status-checker |
| 20 | Monitoring a login-protected API: tokens, setup steps and pitfalls | `setup_step_failed` | curl-to-fetch, curl-to-python |

Bonus evergreen posts: "How agencies should report API reliability to clients", "Postman Monitors alternatives for agencies (honest comparison)", "Cron expressions explained" (cron-expression-parser).

---

## 7. Referral idea: "Give a client project, get a client project"

- Every workspace gets a referral link.
- When a referred workspace upgrades to any paid plan, **both** get one month of their current paid plan free (or, for free users, one month of Developer).
- Agency twist: when an agency shares a client report or status page, the footer shows a small "Monitored with Pulseboard" link carrying their referral code (hidden on Agency Pro / white-label). Clients of agencies are often other agencies' prospects.
- Cap at 12 free months per workspace to limit abuse; credit only after the referred account's first successful payment.
- Track: referral link clicks, signups, paid conversions, months credited.

(This needs a small backend feature: referral codes and credits. Until it ships, run it manually: give people a coupon code and credit them by hand.)

---

## 8. Launch-week checklist

**Day before**
- [ ] Production deploy frozen except for fixes. Backups verified.
- [ ] Signup → import → first alert → report flow tested on a fresh account, on desktop and phone.
- [ ] Payment live mode tested with a real card.
- [ ] Pulseboard's own uptime alerts go to your phone.
- [ ] Support inbox and in-app chat open; saved replies written for "how do I import", "how do I add a key", "pricing in USD?".
- [ ] All posts drafted and proofread; images and demo video uploaded.
- [ ] Homepage claims double-checked against the product. No fake logos, numbers or reviews.

**Launch day**
- [ ] Post on Product Hunt at 00:01 PT; share the link with your list (ask for feedback, not upvotes).
- [ ] Reply to every comment within an hour.
- [ ] Watch errors (Sentry) and signups every hour.
- [ ] Post on LinkedIn and X with the 20-second video.

**Day after**
- [ ] Email every new signup personally.
- [ ] Write down every feature request and objection; tag by theme.
- [ ] Fix the top bug found on launch day and post about the fix.

---

## 9. Metrics to track

**Acquisition**
- Website visitors by source; free-tool users; tool → signup conversion.
- Signups per day and by channel (use UTM tags on every link you post).

**Activation (the most important)**
- % of signups who create their first monitor within 24 hours (target: > 40%).
- % who use import (Postman / OpenAPI / cURL / HAR) vs add by hand.
- Time from signup to first monitor (target: < 3 minutes).
- % who add a second client (the agency signal).

**Engagement and value**
- Weekly active workspaces; monitors per workspace; clients per workspace.
- Alerts sent; % of alerts later marked as false alarms (keep near zero).
- Reports generated and shared per week.

**Revenue**
- Free → paid conversion rate; MRR; plan mix; churn and downgrades; failed payments.

**Product health**
- Pulseboard's own uptime; check-runner lag (are checks running on time?); alert delivery time; support response time.

Review weekly on one page. Each month, pick one metric to improve and one experiment to run.
