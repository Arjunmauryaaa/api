# API reference

Interactive OpenAPI docs: http://127.0.0.1:8000/api/v1/docs (disabled when `APP_ENV=production`).

All endpoints are under `/api/v1`. Success: `{"success": true, "data": …, "meta"?: {page,page_size,total,pages}, "message"?}`.
Error: `{"success": false, "error": {"code", "message", "details"?}}` with proper HTTP status
(400 validation/business rule, 401 unauthenticated, 402 plan limit/feature, 403 forbidden, 404 not found
including other tenants' ids, 409 conflict, 422 field validation, 429 rate limit).

Tenant endpoints require the session cookie and `X-Workspace-Id`.

| Area | Endpoints |
|---|---|
| Auth | `POST /auth/signup` `POST /auth/login` `POST /auth/logout` `GET/PATCH /auth/me` `POST /auth/verify-email` `POST /auth/resend-verification` `POST /auth/forgot-password` `POST /auth/reset-password` `POST /auth/change-password` |
| Workspaces | `GET/POST /workspaces` `GET/PATCH /workspaces/{id}` `GET /workspaces/{id}/usage` `GET /workspaces/{id}/audit-logs` |
| Members | `GET /workspaces/{id}/members` `PATCH/DELETE /workspaces/{id}/members/{member_id}` `POST /workspaces/{id}/invitations` `DELETE /workspaces/{id}/invitations/{inv}` `GET /invitations/{token}` `POST /invitations/{token}/accept` |
| Clients | `GET/POST /clients` `GET/PATCH/DELETE /clients/{id}` |
| Projects | `GET/POST /projects` `GET/PATCH/DELETE /projects/{id}` |
| Monitors | `GET/POST /monitors` `POST /monitors/test` `POST /monitors/bulk` `GET/PATCH/DELETE /monitors/{id}` `POST /monitors/{id}/pause` `/resume` `/run-now` `GET /monitors/{id}/results` `/statistics` `/response-history` |
| Validation | `GET/POST /monitors/{id}/assertions` `PATCH/DELETE /assertions/{id}` `POST /monitors/{id}/validate` `GET /monitors/{id}/baseline` `POST /monitors/{id}/compare-baseline` `POST /monitors/{id}/update-baseline` (requires `confirm: true`) |
| Incidents | `GET /incidents` `GET /incidents/{id}` `POST /incidents/{id}/acknowledge` `/investigating` `/resolve` `/close` `/comments` |
| Notifications | `GET/POST /notification-channels` `PATCH/DELETE /notification-channels/{id}` `POST /notification-channels/{id}/test` `GET /notification-deliveries` |
| Reports | `GET/POST /reports` `GET/DELETE /reports/{id}` `POST /reports/{id}/generate` `GET /reports/{id}/pdf` `POST /reports/{id}/share` `DELETE /report-shares/{id}` |
| Public | `GET /public/reports/{token}` (+ `/pdf`) `POST /public/probe` `POST /public/contact` `GET /public/status` |
| Billing | `GET /billing/plans` `GET /billing/subscription` `POST /billing/checkout` `GET /billing/checkout/{id}` `POST /billing/cancel` `/resume` `/change-plan` `GET /billing/invoices` `POST /billing/webhooks/provider` (sandbox: `POST /billing/sandbox/checkout/{id}/complete`, `/billing/sandbox/simulate`) |
| Overview | `GET /overview?range=24h|7d|30d` `GET /activity` `GET /search?q=` |
| Dev | `GET /dev/mailbox` (APP_ENV=development only) |

## Outbound webhooks
`POST` JSON to your https URL with headers `X-Pulseboard-Signature: t=<unix>,v1=<hex>`,
`X-Pulseboard-Event`, `X-Pulseboard-Delivery`. `v1 = HMAC_SHA256(secret, "<t>." + raw_body)`.
Reject timestamps older than 5 minutes. Events (a channel receives the ones it subscribes to):

| Event | When |
|---|---|
| `incident.opened` | A monitor failed enough checks in a row (confirmed) and an incident was opened. |
| `incident.updated` | Someone on the team acknowledged an open incident or marked it as investigating (sent once per incident per channel). `status` carries the incident status (`acknowledged` or `investigating`). |
| `incident.resolved` | The monitor recovered and the incident was resolved automatically. |
| `incident.reminder` | Repeat alert while an incident stays open and nobody has acknowledged it (opt-in). |
| `test` | You pressed "Send test" on the channel. |

```json
{"version":"2026-12-01","event":"incident.opened","incident_id":"…","monitor_id":"…","monitor_name":"Users API",
 "client_id":"…","client_name":"Acme","project_id":"…","project_name":"Storefront","status":"down","severity":"major",
 "reason":"Expected a 2xx status, got 500","started_at":"…","resolved_at":null,"duration_seconds":null,
 "timestamp":"2026-12-17T10:30:00+00:00","url":"https://…/app/incidents/…"}
```
