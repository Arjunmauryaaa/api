# Client status pages, scheduled reports and chat alerts

## White-label status pages

- **Where it lives:** one page per client, at `/s/<slug>` or on a verified custom domain.
- **Settings:** Client → **Status page** tab, or `/app/clients/<id>/status-page`.
- **Public API:** `GET /api/v1/public/status-pages/<slug>`. It is anonymous and rate-limited to 120 requests per minute per IP.
  - It returns only the agency's chosen names, daily uptime from the hourly rollups, problem states and posted updates.
  - Problem text is a fixed sentence per failure category, such as "Checkout is returning errors."
  - It never returns URLs, hosts, IPs, headers, bodies, evidence or diagnosis headlines. `tests/test_agency.py` enforces this.
- **"I'm on it":** an acknowledged incident shows as "Our team is investigating".
- **Subscribers:** visitors subscribe with double opt-in.
  - Subscribing is rate-limited to 5 per hour per IP and 3 per day per address.
  - The worker emails confirmed subscribers when a problem starts, when it is fixed, and for every posted update.
  - Every email has an unsubscribe link.
- **"Powered by Pulseboard" badge:** shown unless the plan has `remove_powered_by` (Agency and higher) and the agency turned it off.

### Custom domains (`status.client.com`)

1. In the app, the agency enters the domain. Agency plans and higher have the `custom_domains` feature.
2. The client adds two DNS records:
   - `CNAME status.client.com → <STATUS_CNAME_TARGET>`. This defaults to the host of `PUBLIC_WEB_URL`.
   - `TXT _pulseboard.status.client.com = pulseboard-verify=<token>`.
3. **Check DNS now** looks up the TXT record with dnspython and marks the domain verified. The CNAME check is informational only, because proxies such as Cloudflare flatten it.
4. `apps/web/proxy.ts` sees a Host that is not an app host (`localhost`, `NEXT_PUBLIC_SITE_URL`, `APP_HOSTS`). It resolves that host with `GET /api/v1/public/status-domains/resolve?host=`, caches the answer for 60 s, and rewrites `/` to `/s/<slug>`.

**TLS is handled by Caddy on-demand TLS.** Caddy asks the API before it issues a certificate, so certificates are only issued for verified, enabled domains:

```caddy
{
    on_demand_tls {
        ask http://api:8000/api/v1/public/status-domains/resolve
    }
}
https:// {
    tls { on_demand }
    reverse_proxy web:3000
}
```

Caddy calls `ask?domain=<host>`. The endpoint accepts `?domain=` as well as `?host=`. A 200 means a certificate may be issued.

## Scheduled client reports

- **Settings:** Client → **Auto reports**. The options are on/off, weekly or monthly, the day, and recipients.
- **When:** reports go out at 09:00 in the client's time zone.
- **What runs:** the worker (`agency_tick`, about every 30 s) runs `report_schedules.run_due`. Each run:
  - generates a normal report with `report_generator.build_snapshot`;
  - creates a 90-day share link if the plan has `report_sharing`;
  - emails a branded, plain-English summary, with links to the report and the PDF.
- **"Send me a test":** emails only the signed-in user, covering the last 7 or 30 days.

## Alert channels

- **Kinds:** `email`, `webhook`, `slack`, `teams`, `discord`, `telegram`, and `sms` (SMS or WhatsApp through Twilio).
- **Secrets:** chat webhook URLs and bot tokens are Fernet-encrypted in `notification_channels.secret_encrypted`. They are only returned masked.
- **SSRF:** all sends go through the SSRF-safe probe.
- **Allowed hosts:**
  - Slack: `hooks.slack.com`
  - Discord: `discord.com`
  - Teams: `*.webhook.office.com`, `*.logic.azure.com`, `*.powerplatform.com`
- **Twilio** needs `TWILIO_ACCOUNT_SID` and `TWILIO_AUTH_TOKEN`, plus at least one sender:
  - `TWILIO_FROM_NUMBER` for SMS;
  - `TWILIO_WHATSAPP_FROM` for WhatsApp. Business-initiated WhatsApp messages need an approved sender or template; the Twilio sandbox works for tests.
- **Reminders:** an incident that stays `open` re-alerts at 30 min, 2 h and 8 h (`incident.reminder`). Acknowledging it ("I'm on it") stops the reminders.
- **Local webhook testing (dev only):**
  1. Add `127.0.0.1:8000` to `SSRF_DEV_ALLOWLIST`.
  2. Point a webhook at `http://127.0.0.1:8000/api/v1/dev/webhook-inbox/test`.
  3. Read what arrived at `GET /api/v1/dev/webhook-inbox`. This endpoint returns 404 outside development.
