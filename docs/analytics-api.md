# Pulseboard Analytics API

Read-only analytics over monitor check results and incidents. All endpoints are `GET`, live under `/api/v1/analytics`, and need the `pb_session` cookie and the `X-Workspace-Id` header. Responses use the standard envelope `{ success, data, meta }`, and `meta.query_ms` is the server time.

Examples were captured from the demo workspace (`python scripts/seed_demo.py --reset`, login `demo@pulseboard.dev` / `DemoPass123!`) on 2026-12-18 11:40 India Standard Time. Long arrays are trimmed to 2 items; the original counts are listed above each example.

## Endpoints

| Endpoint | Extra params | Purpose |
|---|---|---|
| `GET /analytics/portfolio` | `client_id?`, `project_id?` | Workspace-wide KPIs, series, per-client health, top lists, errors, status codes, recent incidents |
| `GET /analytics/clients/{id}` | `target?` (SLA %, default 99.9) | Portfolio block for one client, plus projects, monitors, a 90-day uptime calendar and SLA |
| `GET /analytics/monitors/{id}` | `target?` | Deep view of one monitor (percentiles, timings, histogram, heatmap, calendar, assertions, changes, incidents, recent checks) |
| `GET /analytics/incidents/summary` | `client_id?`, `project_id?`, `monitor_id?` | Incident KPIs, MTTR trend, longest incidents, and breakdowns by client, cause, severity and monitor |

## Shared parameters and window

- **`range`**: `24h | 7d | 30d | 90d` (default `7d`). Any other value returns 422.
- **`from` / `to`**: optional ISO-8601 values. Together they override `range`, which is then reported as `"custom"`. `to` is capped at now.
- **Bucket** (`bucket_seconds`) is picked automatically from the span: ≤24h → 900 (15m), ≤7d → 3600 (1h), ≤30d → 21600 (6h), otherwise 86400 (1d). Buckets are clock-aligned in UTC.
- **Plan history**: a window reaching past the plan's `history_days` is clamped, and `clamped_to_plan_history` is set to true. A window entirely outside the history returns 400 `RANGE_OUTSIDE_HISTORY`.
- **`previous_period`** is the window of equal length immediately before. It is also clamped, so its deltas may be `null`.
- **`data_source`**:
  - `"raw"` (15-minute buckets, i.e. 24h) reads every check, so all figures are exact.
  - `"rollup_hourly"` (1h+ buckets) reads the hourly rollup table `monitor_rollups_hourly`:
    - counts, uptime, Apdex, averages and min/max are exact;
    - p50/p90/p95/p99 are interpolated within 79 fixed latency bins (10ms wide below 200ms, 50ms wide for 500–1200ms, etc.), and are usually within about 5%;
    - rollup windows start at the hour boundary at or before `from`.
- **Scope**: restricted members see only their assigned clients. Ids that are invisible, missing or in another workspace return 404 `NOT_FOUND`.

## Definitions

- **Uptime %** = (up + degraded) / all checks × 100.
- **Apdex**:
  - T = the monitor's `max_response_ms`, or 500 ms when it is unset.
  - Satisfied ≤ T, tolerating ≤ 4T, otherwise frustrated. Failed checks are always frustrated.
  - Apdex = (satisfied + tolerating / 2) / checks.
- **Percentiles**: `percentile_cont` over the latency of checks that had a response.
- **MTTR** = mean of (resolved_at − started_at). **MTTA** = mean of (acknowledged_at − started_at).
- **SLA**:
  - downtime = consecutive failed checks, where each failed check counts for one check interval;
  - allowed downtime = (1 − target) × window;
  - error budget remaining = allowed − actual.
- **Change events**: the onset of a warning or breaking response-shape change.
- **Health score** (0–100) for clients and projects:

| Component | Points | Rule |
|---|---|---|
| Uptime | 40 | Linear from 99.0% (0) to 100% (40); 99.9% → 36, 99.5% → 20 |
| Latency | 30 | ratio = checks-weighted mean over monitors of p95 / T; ≤ 0.5 → 30, ≥ 2.0 → 0, linear between |
| Degraded share | 10 | 10 × (1 − degraded% / 5%), floor 0 |
| Incidents | 10 | 10 − 5 per open incident − 1 per incident opened in the period, floor 0 |
| Changes | 10 | 10 − 5 per breaking-change event in the period, floor 0 |

Grades: A ≥ 90, B ≥ 80, C ≥ 70, D ≥ 60, otherwise F. `health_components` returns each part.

## Timings (demo data: 23 monitors, about 596k checks over 90 days, warm, best of 5)

| Endpoint | Range | Checks covered (current + previous period) | Server time, ms | Wall time, ms |
|---|---|---|---|---|
| `portfolio` | 24h | 13,179 | 87 | 105 |
| `portfolio` | 7d | 92,714 | 101 | 125 |
| `portfolio` | 30d | 397,418 | 230 | 254 |
| `portfolio` | 90d | 596,138 | 240 | 263 |
| `clients/{id} (Harbor Travel, 4 monitors)` | 7d | 16,124 | 100 | 126 |
| `monitors/{id} (Accounts)` | 7d | 4,031 | 76 | 115 |
| `incidents/summary` | 7d | incidents only | 14 | 31 |
| `clients/{id} (Harbor Travel, 4 monitors)` | 30d | 69,116 | 122 | 152 |
| `monitors/{id} (Accounts)` | 30d | 17,279 | 85 | 120 |
| `incidents/summary` | 30d | incidents only | 13 | 30 |
| `clients/{id} (Harbor Travel, 4 monitors)` | 90d | 103,676 | 198 | 223 |
| `monitors/{id} (Accounts)` | 90d | 25,919 | 165 | 199 |
| `incidents/summary` | 90d | incidents only | 15 | 32 |

## TypeScript types

```ts
type ISO = string;
interface Envelope<T> { success: true; data: T; meta: { query_ms: number } }
interface ApiError { success: false; error: { code: string; message: string; details?: unknown } }

interface Delta<T = number> { current: T | null; previous: T | null; change: number | null; change_pct: number | null }

interface WindowMeta {
  range: '24h' | '7d' | '30d' | '90d' | 'custom';
  from: ISO; to: ISO; bucket_seconds: 900 | 3600 | 21600 | 86400;
  clamped_to_plan_history: boolean; history_days: number;
  data_source: 'raw' | 'rollup_hourly';
  previous_period: { from: ISO; to: ISO; clamped_to_plan_history: boolean } | null;
}

interface HealthComponents { uptime: number; latency: number; degraded: number; incidents: number; changes: number; latency_ratio: number | null }
interface Health { health_score: number | null; health_grade: 'A' | 'B' | 'C' | 'D' | 'F' | null; health_components: HealthComponents | null }

interface StatusCodes {
  total: number;
  classes: { class: '2xx' | '3xx' | '4xx' | '5xx' | 'no_response'; count: number; pct: number }[];
  codes: { code: number | null; class: string; count: number; pct: number }[];
}
interface ErrorType { error_type: string; count: number; pct_of_failures: number; monitors: number; last_seen: ISO }
interface IncidentRow {
  id: string; title: string; status: string; severity: string; cause: string;
  monitor_id: string; monitor_name: string; client_id: string; client_name: string;
  started_at: ISO; acknowledged_at: ISO | null; resolved_at: ISO | null; duration_seconds: number; ongoing: boolean;
}
interface CalendarDay { date: string; uptime_pct: number | null; checks: number; failures: number; degraded: number; avg_latency_ms: number | null; incident_count: number }
interface Sla {
  target_pct: number; achieved_pct: number | null; met: boolean | null; window_seconds: number;
  allowed_downtime_seconds: number; actual_downtime_seconds: number; error_budget_remaining_seconds: number;
  error_budget_used_pct: number | null; worst_monitor_downtime_seconds: number;
  monitors_meeting_target: number; monitors_total: number; method: string;
  per_monitor: { monitor_id: string; monitor_name: string; downtime_seconds: number; spans: number; longest_span_seconds: number; met: boolean }[];
}

// GET /analytics/portfolio
interface Portfolio extends WindowMeta {
  timezone: string;
  kpis: Record<'uptime_pct' | 'degraded_pct' | 'checks' | 'failed_checks' | 'degraded_checks' | 'avg_latency_ms'
    | 'p50_latency_ms' | 'p95_latency_ms' | 'p99_latency_ms' | 'apdex' | 'incidents_opened' | 'incidents_resolved'
    | 'active_incidents' | 'mttr_seconds' | 'mtta_seconds' | 'incident_downtime_seconds' | 'breaking_changes'
    | 'warning_changes' | 'monitors_total', Delta>;
  monitors_by_status: { operational: number; degraded: number; down: number; pending: number; paused: number };
  monitors_scheduling_paused: number;
  series: { t: ISO; checks: number; failures: number; degraded: number; uptime_pct: number | null; p50: number | null; p95: number | null; avg: number | null }[];
  clients: (Health & {
    id: string; name: string; monitors: number; checks: number; failed_checks: number;
    uptime_pct: number | null; prev_uptime_pct: number | null; p50_latency_ms: number | null; p95: number | null;
    p95_latency_ms: number | null; avg_latency_ms: number | null; apdex: number | null;
    incidents: number; open_incidents: number; breaking_changes: number; worst_status: string;
    sparkline: { t: ISO; v: number | null }[];   // uptime %, <= 30 points
  })[];
  top_slowest: { id: string; name: string; client_id: string; client_name: string; metric: 'p95_latency_ms'; value: number; checks: number; p95_latency_ms: number }[];
  top_failing: { id: string; name: string; client_id: string; client_name: string; metric: 'failed_checks'; value: number; checks: number; failed_checks: number; failure_rate_pct: number }[];
  error_breakdown: ErrorType[];
  status_codes: StatusCodes;
  recent_incidents: IncidentRow[];
}

// GET /analytics/clients/{id}: everything in Portfolio, scoped to the client, plus:
interface ClientDetail extends Portfolio {
  client: Health & { id: string; name: string; website: string | null; status: string; timezone: string };
  projects: (Health & { id: string; name: string; environment: string; monitors: number; checks: number; failed_checks: number;
    uptime_pct: number | null; prev_uptime_pct: number | null; p50_latency_ms: number | null; p95_latency_ms: number | null;
    avg_latency_ms: number | null; apdex: number | null; incidents: number; open_incidents: number; breaking_changes: number; worst_status: string })[];
  monitors: { id: string; name: string; method: string; project_id: string; project_name: string; archived: boolean; is_paused: boolean;
    interval_seconds: number; apdex_threshold_ms: number; checks: number; failures: number; degraded: number;
    uptime_pct: number | null; prev_uptime_pct: number | null; p50_latency_ms: number | null; p95_latency_ms: number | null;
    avg_latency_ms: number | null; apdex: number | null; incidents: number; open_incidents: number;
    last_status: string; last_outcome: string | null; last_status_code: number | null; last_latency_ms: number | null; last_checked_at: ISO | null;
    sparkline: { t: ISO; v: number | null; p95: number | null }[] }[];   // avg / p95 latency
  uptime_calendar: CalendarDay[];   // last 90 days in the workspace timezone
  sla: Sla;
}

// GET /analytics/monitors/{id}
interface MonitorDetail extends WindowMeta {
  timezone: string;
  monitor: { id: string; name: string; method: string; kind: string; client_id: string; client_name: string; project_id: string; project_name: string;
    interval_seconds: number; apdex_threshold_ms: number; max_response_ms: number | null; is_paused: boolean; archived: boolean;
    last_status: string; last_outcome: string | null; last_checked_at: ISO | null };
  kpis: Record<'uptime_pct' | 'degraded_pct' | 'checks' | 'failures' | 'degraded_checks' | 'min_latency_ms' | 'avg_latency_ms'
    | 'p50_latency_ms' | 'p90_latency_ms' | 'p95_latency_ms' | 'p99_latency_ms' | 'max_latency_ms' | 'apdex'
    | 'avg_response_bytes' | 'mttr_seconds' | 'mtta_seconds' | 'incidents' | 'active_incidents', Delta>;
  last_status: string;
  latency_series: { t: ISO; p50: number | null; p95: number | null; p99: number | null; min: number | null; max: number | null; avg: number | null; count: number; failures: number; degraded: number }[];
  timing_breakdown: { avg: { dns_ms: number; connect_ms: number; tls_ms: number; ttfb_ms: number; transfer_ms: number; total_ms: number };
    series: { t: ISO; dns_ms: number | null; connect_ms: number | null; tls_ms: number | null; ttfb_ms: number | null; transfer_ms: number | null }[] };
  histogram: { bin: string; min_ms: number; max_ms: number | null; count: number; pct: number }[];   // includes a 'no_response' bin
  status_codes: StatusCodes;
  error_types: ErrorType[];
  heatmap: { timezone: string; weekdays: string[]; hours: number[];   // 7 x 24, Mon..Sun, local hours
    cells: { weekday: number; hour: number; checks: number; avg_latency: number | null; failure_rate: number | null }[][] };
  uptime_calendar: CalendarDay[];
  sla: Sla;
  assertion_failures: { label: string; rule: string; path: string | null; operator: string | null; kind: string | null; source: string;
    count: number; first_seen: ISO; last_seen: ISO; example_message: string }[];
  changes: { checks_by_severity: { none: number; informational: number; warning: number; breaking: number };
    events_by_severity: { warning: number; breaking: number };
    recent: { checked_at: ISO; severity: string; summary: string; changes: { kind: string; path: string; severity: string }[] }[] };
  response_size_series: { t: ISO; avg_bytes: number | null; min_bytes: number | null; max_bytes: number | null; count: number }[];
  incidents: IncidentRow[];
  recent_checks: { id: string; checked_at: ISO; trigger: string; outcome: string; status_code: number | null; latency_ms: number | null;
    dns_ms: number | null; connect_ms: number | null; tls_ms: number | null; ttfb_ms: number | null; transfer_ms: number | null;
    response_bytes: number | null; error_type: string | null; validation_passed: boolean | null; failure_count: number;
    change_severity: string | null; region: string | null }[];
}

// GET /analytics/incidents/summary
interface Breakdown { incidents: number; open: number; major: number; mttr_seconds: number | null; downtime_seconds: number }
interface IncidentsSummary extends WindowMeta {
  kpis: Record<'incidents_opened' | 'incidents_resolved' | 'active_incidents' | 'mttr_seconds' | 'mtta_seconds' | 'incident_downtime_seconds', Delta>;
  series: { t: ISO; opened: number; major: number; resolved: number; mttr_seconds: number | null }[];
  mttr_trend: { t: ISO; resolved: number; mttr_seconds: number | null }[];
  longest: IncidentRow[];
  by_client: (Breakdown & { client_id: string; client_name: string })[];
  by_cause: (Breakdown & { cause: string })[];
  by_severity: (Breakdown & { severity: string })[];
  by_monitor: (Breakdown & { monitor_id: string; monitor_name: string; client_name: string })[];
}
```

The `data.deep` section of a report (`GET /reports/{id}` and public `GET /public/reports/{token}`) is client-safe and contains aggregates only. It never includes URLs, headers, credentials, response bodies or error messages. It is always computed from raw checks, and existing report fields are unchanged.

## Examples

### GET /analytics/portfolio?range=7d
Trimmed for length (original item counts): `data.series` (169 items), `data.clients` (5 items), `data.clients[].sparkline` (28 items), `data.top_slowest` (5 items), `data.top_failing` (5 items), `data.error_breakdown` (3 items), `data.status_codes.classes` (4 items), `data.status_codes.codes` (7 items), `data.recent_incidents` (5 items). Everything else is verbatim.

```json
{
  "success": true,
  "data": {
    "range": "7d",
    "from": "2026-12-11T06:10:12.266107+00:00",
    "to": "2026-12-18T06:10:12.266107+00:00",
    "bucket_seconds": 3600,
    "clamped_to_plan_history": false,
    "history_days": 90,
    "data_source": "rollup_hourly",
    "previous_period": {
      "from": "2026-12-04T06:10:12.266107+00:00",
      "to": "2026-12-11T06:10:12.266107+00:00",
      "clamped_to_plan_history": false
    },
    "timezone": "Asia/Kolkata",
    "kpis": {
      "uptime_pct": {
        "current": 99.722,
        "previous": 99.896,
        "change": -0.174,
        "change_pct": -0.17
      },
      "degraded_pct": {
        "current": 3.78,
        "previous": 2.566,
        "change": 1.214,
        "change_pct": 47.31
      },
      "checks": {
        "current": 46346,
        "previous": 46368,
        "change": -22,
        "change_pct": -0.05
      },
      "failed_checks": {
        "current": 129,
        "previous": 48,
        "change": 81,
        "change_pct": 168.75
      },
      "degraded_checks": {
        "current": 1752,
        "previous": 1190,
        "change": 562,
        "change_pct": 47.23
      },
      "avg_latency_ms": {
        "current": 478.9,
        "previous": 463.7,
        "change": 15.2,
        "change_pct": 3.28
      },
      "p50_latency_ms": {
        "current": 351.7,
        "previous": 349.6,
        "change": 2.1,
        "change_pct": 0.6
      },
      "p95_latency_ms": {
        "current": 1152.7,
        "previous": 1084.1,
        "change": 68.6,
        "change_pct": 6.33
      },
      "p99_latency_ms": {
        "current": 1557.7,
        "previous": 1460.8,
        "change": 96.9,
        "change_pct": 6.63
      },
      "apdex": {
        "current": 0.976,
        "previous": 0.985,
        "change": -0.009,
        "change_pct": -0.91
      },
      "incidents_opened": {
        "current": 5,
        "previous": 1,
        "change": 4,
        "change_pct": 400.0
      },
      "incidents_resolved": {
        "current": 4,
        "previous": 1,
        "change": 3,
        "change_pct": 300.0
      },
      "active_incidents": {
        "current": 1,
        "previous": null,
        "change": null,
        "change_pct": null
      },
      "mttr_seconds": {
        "current": 6075,
        "previous": 4500,
        "change": 1575,
        "change_pct": 35.0
      },
      "mtta_seconds": {
        "current": 984,
        "previous": 1140,
        "change": -156,
        "change_pct": -13.68
      },
      "incident_downtime_seconds": {
        "current": 27872,
        "previous": null,
        "change": null,
        "change_pct": null
      },
      "breaking_changes": {
        "current": 0,
        "previous": 1,
        "change": -1,
        "change_pct": -100.0
      },
      "warning_changes": {
        "current": 0,
        "previous": 0,
        "change": 0,
        "change_pct": null
      },
      "monitors_total": {
        "current": 23,
        "previous": null,
        "change": null,
        "change_pct": null
      }
    },
    "monitors_by_status": {
      "operational": 21,
      "degraded": 1,
      "down": 1,
      "pending": 0,
      "paused": 0
    },
    "monitors_scheduling_paused": 23,
    "series": [
      {
        "t": "2026-12-11T06:00:00+00:00",
        "checks": 276,
        "failures": 2,
        "degraded": 18,
        "uptime_pct": 99.275,
        "p50": 425.0,
        "p95": 1260.0,
        "avg": 567.4
      },
      {
        "t": "2026-12-11T07:00:00+00:00",
        "checks": 276,
        "failures": 0,
        "degraded": 24,
        "uptime_pct": 100.0,
        "p50": 435.6,
        "p95": 1325.0,
        "avg": 593.2
      }
    ],
    "clients": [
      {
        "id": "785708d8-8b2d-4781-96bc-bda04cd80b96",
        "name": "Harbor Travel",
        "monitors": 4,
        "checks": 8060,
        "failed_checks": 39,
        "uptime_pct": 99.516,
        "prev_uptime_pct": 99.913,
        "p50_latency_ms": 586.6,
        "p95": 999.6,
        "p95_latency_ms": 999.6,
        "avg_latency_ms": 575.1,
        "apdex": 0.994,
        "incidents": 2,
        "open_incidents": 1,
        "breaking_changes": 0,
        "worst_status": "down",
        "health_score": 73.3,
        "health_grade": "C",
        "health_components": {
          "uptime": 20.6,
          "latency": 30.0,
          "degraded": 9.6,
          "incidents": 3,
          "changes": 10,
          "latency_ratio": 0.46
        },
        "sparkline": [
          {
            "t": "2026-12-11T07:00:00+00:00",
            "v": 99.702
          },
          {
            "t": "2026-12-11T13:00:00+00:00",
            "v": 99.653
          }
        ]
      },
      {
        "id": "4b922aa6-6f9d-4717-a4ac-a922ebb2710d",
        "name": "Kestrel Health",
        "monitors": 4,
        "checks": 8060,
        "failed_checks": 24,
        "uptime_pct": 99.702,
        "prev_uptime_pct": 99.702,
        "p50_latency_ms": 299.0,
        "p95": 541.0,
        "p95_latency_ms": 541.0,
        "avg_latency_ms": 322.1,
        "apdex": 0.991,
        "incidents": 1,
        "open_incidents": 0,
        "breaking_changes": 0,
        "worst_status": "operational",
        "health_score": 84.9,
        "health_grade": "B",
        "health_components": {
          "uptime": 28.1,
          "latency": 28.3,
          "degraded": 9.5,
          "incidents": 9,
          "changes": 10,
          "latency_ratio": 0.58
        },
        "sparkline": [
          {
            "t": "2026-12-11T07:00:00+00:00",
            "v": 99.702
          },
          {
            "t": "2026-12-11T13:00:00+00:00",
            "v": 99.653
          }
        ]
      }
    ],
    "top_slowest": [
      {
        "id": "3ae478db-883e-4691-954e-0b6ba04d96f0",
        "name": "Create shipping label",
        "client_id": "39173a8f-83d2-4778-8c0b-202261adfc94",
        "client_name": "Orbit Logistics",
        "metric": "p95_latency_ms",
        "value": 1797.1,
        "checks": 2015,
        "p95_latency_ms": 1797.1
      },
      {
        "id": "734b5348-d640-4e60-b09b-1d160cd0083f",
        "name": "Route ETA",
        "client_id": "39173a8f-83d2-4778-8c0b-202261adfc94",
        "client_name": "Orbit Logistics",
        "metric": "p95_latency_ms",
        "value": 1533.6,
        "checks": 2015,
        "p95_latency_ms": 1533.6
      }
    ],
    "top_failing": [
      {
        "id": "0f11351e-2f0b-49d9-a68f-784836ecd3d3",
        "name": "Shipment tracking",
        "client_id": "39173a8f-83d2-4778-8c0b-202261adfc94",
        "client_name": "Orbit Logistics",
        "metric": "failed_checks",
        "value": 36,
        "checks": 2015,
        "failed_checks": 36,
        "failure_rate_pct": 1.787
      },
      {
        "id": "cde85aa3-d796-43c9-ab4d-977453e2a14d",
        "name": "Flight search",
        "client_id": "785708d8-8b2d-4781-96bc-bda04cd80b96",
        "client_name": "Harbor Travel",
        "metric": "failed_checks",
        "value": 27,
        "checks": 2015,
        "failed_checks": 27,
        "failure_rate_pct": 1.34
      }
    ],
    "error_breakdown": [
      {
        "error_type": "timeout",
        "count": 65,
        "pct_of_failures": 50.78,
        "monitors": 6,
        "last_seen": "2026-12-18T00:40:00+00:00"
      },
      {
        "error_type": "unexpected_status",
        "count": 47,
        "pct_of_failures": 36.72,
        "monitors": 14,
        "last_seen": "2026-12-18T05:50:40+00:00"
      }
    ],
    "status_codes": {
      "total": 46346,
      "classes": [
        {
          "class": "2xx",
          "count": 46233,
          "pct": 99.76
        },
        {
          "class": "4xx",
          "count": 5,
          "pct": 0.01
        }
      ],
      "codes": [
        {
          "code": 200,
          "class": "2xx",
          "count": 36162,
          "pct": 78.03
        },
        {
          "code": 201,
          "class": "2xx",
          "count": 10071,
          "pct": 21.73
        }
      ]
    },
    "recent_incidents": [
      {
        "id": "52a99e2b-cb1c-4644-9485-07fa072a01a3",
        "title": "Hotel availability is down",
        "status": "acknowledged",
        "severity": "major",
        "cause": "unexpected_status",
        "monitor_id": "e3261af0-c7dc-4e7d-8a86-050cbb2e5a13",
        "monitor_name": "Hotel availability",
        "client_id": "785708d8-8b2d-4781-96bc-bda04cd80b96",
        "client_name": "Harbor Travel",
        "started_at": "2026-12-18T05:10:40+00:00",
        "acknowledged_at": "2026-12-18T05:31:40+00:00",
        "resolved_at": null,
        "duration_seconds": 3572,
        "ongoing": true
      },
      {
        "id": "e8fad99c-aea0-4b6a-a86e-5bafeeb78610",
        "title": "Route ETA is down",
        "status": "resolved",
        "severity": "major",
        "cause": "unexpected_status",
        "monitor_id": "734b5348-d640-4e60-b09b-1d160cd0083f",
        "monitor_name": "Route ETA",
        "client_id": "39173a8f-83d2-4778-8c0b-202261adfc94",
        "client_name": "Orbit Logistics",
        "started_at": "2026-12-16T22:47:50+00:00",
        "acknowledged_at": "2026-12-16T22:58:50+00:00",
        "resolved_at": "2026-12-16T23:32:50+00:00",
        "duration_seconds": 2700,
        "ongoing": false
      }
    ]
  },
  "meta": {
    "query_ms": 110.1
  }
}
```

### GET /analytics/clients/{id}?range=7d (Harbor Travel)
Trimmed for length (original item counts): `data.series` (169 items), `data.clients[].sparkline` (28 items), `data.top_slowest` (4 items), `data.top_failing` (3 items), `data.error_breakdown` (3 items), `data.status_codes.classes` (4 items), `data.status_codes.codes` (5 items), `data.monitors` (4 items), `data.monitors[].sparkline` (28 items), `data.uptime_calendar` (90 items), `data.sla.per_monitor` (4 items). Everything else is verbatim.

```json
{
  "success": true,
  "data": {
    "range": "7d",
    "from": "2026-12-11T06:10:12.401718+00:00",
    "to": "2026-12-18T06:10:12.401718+00:00",
    "bucket_seconds": 3600,
    "clamped_to_plan_history": false,
    "history_days": 90,
    "data_source": "rollup_hourly",
    "previous_period": {
      "from": "2026-12-04T06:10:12.401718+00:00",
      "to": "2026-12-11T06:10:12.401718+00:00",
      "clamped_to_plan_history": false
    },
    "timezone": "Asia/Kolkata",
    "kpis": {
      "uptime_pct": {
        "current": 99.516,
        "previous": 99.913,
        "change": -0.397,
        "change_pct": -0.4
      },
      "degraded_pct": {
        "current": 0.186,
        "previous": 0.372,
        "change": -0.186,
        "change_pct": -50.0
      },
      "checks": {
        "current": 8060,
        "previous": 8064,
        "change": -4,
        "change_pct": -0.05
      },
      "failed_checks": {
        "current": 39,
        "previous": 7,
        "change": 32,
        "change_pct": 457.14
      },
      "degraded_checks": {
        "current": 15,
        "previous": 30,
        "change": -15,
        "change_pct": -50.0
      },
      "avg_latency_ms": {
        "current": 575.1,
        "previous": 580.6,
        "change": -5.5,
        "change_pct": -0.95
      },
      "p50_latency_ms": {
        "current": 586.6,
        "previous": 583.7,
        "change": 2.9,
        "change_pct": 0.5
      },
      "p95_latency_ms": {
        "current": 999.6,
        "previous": 1002.9,
        "change": -3.3,
        "change_pct": -0.33
      },
      "p99_latency_ms": {
        "current": 1217.1,
        "previous": 1279.7,
        "change": -62.6,
        "change_pct": -4.89
      },
      "apdex": {
        "current": 0.994,
        "previous": 0.997,
        "change": -0.003,
        "change_pct": -0.3
      },
      "incidents_opened": {
        "current": 2,
        "previous": 0,
        "change": 2,
        "change_pct": null
      },
      "incidents_resolved": {
        "current": 1,
        "previous": 0,
        "change": 1,
        "change_pct": null
      },
      "active_incidents": {
        "current": 1,
        "previous": null,
        "change": null,
        "change_pct": null
      },
      "mttr_seconds": {
        "current": 7200,
        "previous": null,
        "change": null,
        "change_pct": null
      },
      "mtta_seconds": {
        "current": 870,
        "previous": null,
        "change": null,
        "change_pct": null
      },
      "incident_downtime_seconds": {
        "current": 10772,
        "previous": null,
        "change": null,
        "change_pct": null
      },
      "breaking_changes": {
        "current": 0,
        "previous": 0,
        "change": 0,
        "change_pct": null
      },
      "warning_changes": {
        "current": 0,
        "previous": 0,
        "change": 0,
        "change_pct": null
      },
      "monitors_total": {
        "current": 4,
        "previous": null,
        "change": null,
        "change_pct": null
      }
    },
    "monitors_by_status": {
      "operational": 3,
      "degraded": 0,
      "down": 1,
      "pending": 0,
      "paused": 0
    },
    "monitors_scheduling_paused": 4,
    "series": [
      {
        "t": "2026-12-11T06:00:00+00:00",
        "checks": 48,
        "failures": 1,
        "degraded": 0,
        "uptime_pct": 97.917,
        "p50": 706.2,
        "p95": 960.0,
        "avg": 653.0
      },
      {
        "t": "2026-12-11T07:00:00+00:00",
        "checks": 48,
        "failures": 0,
        "degraded": 1,
        "uptime_pct": 100.0,
        "p50": 750.0,
        "p95": 1031.5,
        "avg": 802.6
      }
    ],
    "clients": [
      {
        "id": "785708d8-8b2d-4781-96bc-bda04cd80b96",
        "name": "Harbor Travel",
        "monitors": 4,
        "checks": 8060,
        "failed_checks": 39,
        "uptime_pct": 99.516,
        "prev_uptime_pct": 99.913,
        "p50_latency_ms": 586.6,
        "p95": 999.6,
        "p95_latency_ms": 999.6,
        "avg_latency_ms": 575.1,
        "apdex": 0.994,
        "incidents": 2,
        "open_incidents": 1,
        "breaking_changes": 0,
        "worst_status": "down",
        "health_score": 73.3,
        "health_grade": "C",
        "health_components": {
          "uptime": 20.6,
          "latency": 30.0,
          "degraded": 9.6,
          "incidents": 3,
          "changes": 10,
          "latency_ratio": 0.46
        },
        "sparkline": [
          {
            "t": "2026-12-11T07:00:00+00:00",
            "v": 99.702
          },
          {
            "t": "2026-12-11T13:00:00+00:00",
            "v": 99.653
          }
        ]
      }
    ],
    "top_slowest": [
      {
        "id": "e444c9f1-e063-419b-ba34-c81577507516",
        "name": "Create booking",
        "client_id": "785708d8-8b2d-4781-96bc-bda04cd80b96",
        "client_name": "Harbor Travel",
        "metric": "p95_latency_ms",
        "value": 1122.9,
        "checks": 2015,
        "p95_latency_ms": 1122.9
      },
      {
        "id": "cde85aa3-d796-43c9-ab4d-977453e2a14d",
        "name": "Flight search",
        "client_id": "785708d8-8b2d-4781-96bc-bda04cd80b96",
        "client_name": "Harbor Travel",
        "metric": "p95_latency_ms",
        "value": 1033.4,
        "checks": 2015,
        "p95_latency_ms": 1033.4
      }
    ],
    "top_failing": [
      {
        "id": "cde85aa3-d796-43c9-ab4d-977453e2a14d",
        "name": "Flight search",
        "client_id": "785708d8-8b2d-4781-96bc-bda04cd80b96",
        "client_name": "Harbor Travel",
        "metric": "failed_checks",
        "value": 27,
        "checks": 2015,
        "failed_checks": 27,
        "failure_rate_pct": 1.34
      },
      {
        "id": "e3261af0-c7dc-4e7d-8a86-050cbb2e5a13",
        "name": "Hotel availability",
        "client_id": "785708d8-8b2d-4781-96bc-bda04cd80b96",
        "client_name": "Harbor Travel",
        "metric": "failed_checks",
        "value": 11,
        "checks": 2015,
        "failed_checks": 11,
        "failure_rate_pct": 0.546
      }
    ],
    "error_breakdown": [
      {
        "error_type": "timeout",
        "count": 26,
        "pct_of_failures": 66.67,
        "monitors": 2,
        "last_seen": "2026-12-15T22:15:53+00:00"
      },
      {
        "error_type": "unexpected_status",
        "count": 12,
        "pct_of_failures": 30.77,
        "monitors": 2,
        "last_seen": "2026-12-18T05:50:40+00:00"
      }
    ],
    "status_codes": {
      "total": 8060,
      "classes": [
        {
          "class": "2xx",
          "count": 8022,
          "pct": 99.53
        },
        {
          "class": "4xx",
          "count": 2,
          "pct": 0.02
        }
      ],
      "codes": [
        {
          "code": 200,
          "class": "2xx",
          "count": 6008,
          "pct": 74.54
        },
        {
          "code": 201,
          "class": "2xx",
          "count": 2014,
          "pct": 24.99
        }
      ]
    },
    "recent_incidents": [
      {
        "id": "52a99e2b-cb1c-4644-9485-07fa072a01a3",
        "title": "Hotel availability is down",
        "status": "acknowledged",
        "severity": "major",
        "cause": "unexpected_status",
        "monitor_id": "e3261af0-c7dc-4e7d-8a86-050cbb2e5a13",
        "monitor_name": "Hotel availability",
        "client_id": "785708d8-8b2d-4781-96bc-bda04cd80b96",
        "client_name": "Harbor Travel",
        "started_at": "2026-12-18T05:10:40+00:00",
        "acknowledged_at": "2026-12-18T05:31:40+00:00",
        "resolved_at": null,
        "duration_seconds": 3572,
        "ongoing": true
      },
      {
        "id": "d68d07ea-9228-412d-ac97-ed2c5f0b96c4",
        "title": "Flight search is down",
        "status": "resolved",
        "severity": "major",
        "cause": "timeout",
        "monitor_id": "cde85aa3-d796-43c9-ab4d-977453e2a14d",
        "monitor_name": "Flight search",
        "client_id": "785708d8-8b2d-4781-96bc-bda04cd80b96",
        "client_name": "Harbor Travel",
        "started_at": "2026-12-15T20:20:53+00:00",
        "acknowledged_at": "2026-12-15T20:28:53+00:00",
        "resolved_at": "2026-12-15T22:20:53+00:00",
        "duration_seconds": 7200,
        "ongoing": false
      }
    ],
    "client": {
      "id": "785708d8-8b2d-4781-96bc-bda04cd80b96",
      "name": "Harbor Travel",
      "website": "https://harbor-travel.example",
      "status": "active",
      "timezone": "Asia/Kolkata",
      "health_score": 73.3,
      "health_grade": "C",
      "health_components": {
        "uptime": 20.6,
        "latency": 30.0,
        "degraded": 9.6,
        "incidents": 3,
        "changes": 10,
        "latency_ratio": 0.46
      }
    },
    "projects": [
      {
        "id": "3723c6e6-ea3e-451f-8196-9763936bae6b",
        "name": "Booking Engine",
        "environment": "production",
        "monitors": 2,
        "checks": 4030,
        "failed_checks": 1,
        "uptime_pct": 99.975,
        "prev_uptime_pct": 99.926,
        "p50_latency_ms": 399.3,
        "p95_latency_ms": 1028.9,
        "avg_latency_ms": 499.2,
        "apdex": 0.999,
        "incidents": 0,
        "open_incidents": 0,
        "breaking_changes": 0,
        "worst_status": "operational",
        "health_score": 98.8,
        "health_grade": "A",
        "health_components": {
          "uptime": 39.0,
          "latency": 30.0,
          "degraded": 9.8,
          "incidents": 10,
          "changes": 10,
          "latency_ratio": 0.43
        }
      },
      {
        "id": "42781bce-defc-4bf9-b88a-4d3f1d574ca7",
        "name": "Search",
        "environment": "production",
        "monitors": 2,
        "checks": 4030,
        "failed_checks": 38,
        "uptime_pct": 99.057,
        "prev_uptime_pct": 99.901,
        "p50_latency_ms": 623.0,
        "p95_latency_ms": 964.1,
        "avg_latency_ms": 651.6,
        "apdex": 0.989,
        "incidents": 2,
        "open_incidents": 1,
        "breaking_changes": 0,
        "worst_status": "down",
        "health_score": 54.8,
        "health_grade": "F",
        "health_components": {
          "uptime": 2.3,
          "latency": 30.0,
          "degraded": 9.5,
          "incidents": 3,
          "changes": 10,
          "latency_ratio": 0.49
        }
      }
    ],
    "monitors": [
      {
        "id": "a38d92a9-f085-4a98-84b8-5bd468f4edbf",
        "name": "Booking status",
        "method": "GET",
        "project_id": "3723c6e6-ea3e-451f-8196-9763936bae6b",
        "project_name": "Booking Engine",
        "archived": false,
        "is_paused": true,
        "interval_seconds": 300,
        "apdex_threshold_ms": 800,
        "checks": 2015,
        "failures": 0,
        "degraded": 1,
        "uptime_pct": 100.0,
        "prev_uptime_pct": 99.95,
        "p50_latency_ms": 221.2,
        "p95_latency_ms": 330.5,
        "avg_latency_ms": 228.7,
        "apdex": 1.0,
        "incidents": 0,
        "open_incidents": 0,
        "last_status": "operational",
        "last_outcome": "up",
        "last_status_code": 200,
        "last_latency_ms": 262,
        "last_checked_at": "2026-12-18T05:50:14+00:00",
        "sparkline": [
          {
            "t": "2026-12-11T07:00:00+00:00",
            "v": 265.4,
            "p95": 356.8
          },
          {
            "t": "2026-12-11T13:00:00+00:00",
            "v": 207.4,
            "p95": 299.7
          }
        ]
      },
      {
        "id": "e444c9f1-e063-419b-ba34-c81577507516",
        "name": "Create booking",
        "method": "POST",
        "project_id": "3723c6e6-ea3e-451f-8196-9763936bae6b",
        "project_name": "Booking Engine",
        "archived": false,
        "is_paused": true,
        "interval_seconds": 300,
        "apdex_threshold_ms": 2500,
        "checks": 2015,
        "failures": 1,
        "degraded": 4,
        "uptime_pct": 99.95,
        "prev_uptime_pct": 99.901,
        "p50_latency_ms": 736.9,
        "p95_latency_ms": 1122.9,
        "avg_latency_ms": 769.7,
        "apdex": 0.999,
        "incidents": 0,
        "open_incidents": 0,
        "last_status": "operational",
        "last_outcome": "up",
        "last_status_code": 201,
        "last_latency_ms": 616,
        "last_checked_at": "2026-12-18T05:50:27+00:00",
        "sparkline": [
          {
            "t": "2026-12-11T07:00:00+00:00",
            "v": 963.2,
            "p95": 1335.0
          },
          {
            "t": "2026-12-11T13:00:00+00:00",
            "v": 735.9,
            "p95": 948.8
          }
        ]
      }
    ],
    "uptime_calendar": [
      {
        "date": "2026-09-20",
        "uptime_pct": 99.913,
        "checks": 1152,
        "failures": 1,
        "degraded": 1,
        "avg_latency_ms": 524.1,
        "incident_count": 0
      },
      {
        "date": "2026-09-21",
        "uptime_pct": 99.913,
        "checks": 1152,
        "failures": 1,
        "degraded": 2,
        "avg_latency_ms": 591.5,
        "incident_count": 0
      }
    ],
    "sla": {
      "target_pct": 99.9,
      "achieved_pct": 99.516,
      "met": false,
      "window_seconds": 604800,
      "allowed_downtime_seconds": 605,
      "actual_downtime_seconds": 2925,
      "error_budget_remaining_seconds": -2320,
      "error_budget_used_pct": 483.5,
      "worst_monitor_downtime_seconds": 8100,
      "monitors_meeting_target": 2,
      "monitors_total": 4,
      "per_monitor": [
        {
          "monitor_id": "cde85aa3-d796-43c9-ab4d-977453e2a14d",
          "monitor_name": "Flight search",
          "downtime_seconds": 8100,
          "spans": 4,
          "longest_span_seconds": 7200,
          "met": false
        },
        {
          "monitor_id": "e3261af0-c7dc-4e7d-8a86-050cbb2e5a13",
          "monitor_name": "Hotel availability",
          "downtime_seconds": 3300,
          "spans": 3,
          "longest_span_seconds": 2700,
          "met": false
        }
      ],
      "method": "achieved_pct is check-based uptime ((up + degraded) / all checks). Downtime is estimated per monitor from spans of consecutive failed checks: each failed check counts as one check interval of downtime, and a gap longer than 1.5 intervals starts a new span. actual_downtime_seconds is the mean across monitors with checks in the window; allowed_downtime_seconds = window length x (1 - target/100)."
    }
  },
  "meta": {
    "query_ms": 107.2
  }
}
```

### GET /analytics/monitors/{id}?range=30d (Accounts)
Trimmed for length (original item counts): `data.latency_series` (121 items), `data.timing_breakdown.series` (121 items), `data.histogram` (10 items), `data.status_codes.classes` (3 items), `data.status_codes.codes` (3 items), `data.error_types` (3 items), `data.heatmap.weekdays` (7 items), `data.heatmap.hours` (24 items), `data.heatmap.cells` (7 items), `data.heatmap.cells[]` (24 items), `data.uptime_calendar` (90 items), `data.assertion_failures` (3 items), `data.changes.recent[].changes` (3 items), `data.response_size_series` (121 items), `data.recent_checks` (50 items). Everything else is verbatim.

```json
{
  "success": true,
  "data": {
    "range": "30d",
    "from": "2026-11-18T06:10:12.545211+00:00",
    "to": "2026-12-18T06:10:12.545211+00:00",
    "bucket_seconds": 21600,
    "clamped_to_plan_history": false,
    "history_days": 90,
    "data_source": "rollup_hourly",
    "previous_period": {
      "from": "2026-10-19T06:10:12.545211+00:00",
      "to": "2026-11-18T06:10:12.545211+00:00",
      "clamped_to_plan_history": false
    },
    "timezone": "Asia/Kolkata",
    "monitor": {
      "id": "25a04433-e3e8-43b7-b97c-d87fbf966228",
      "name": "Accounts",
      "method": "GET",
      "kind": "api",
      "client_id": "f9b95ae8-ec00-4f8b-9740-ea243fe7dafa",
      "client_name": "Lumen Finance",
      "project_id": "d14466c9-de48-4398-baa6-8c472d21c6f5",
      "project_name": "Core Banking API",
      "interval_seconds": 300,
      "apdex_threshold_ms": 700,
      "max_response_ms": 700,
      "is_paused": true,
      "archived": false,
      "last_status": "operational",
      "last_outcome": "up",
      "last_checked_at": "2026-12-18T05:51:45+00:00"
    },
    "kpis": {
      "uptime_pct": {
        "current": 99.873,
        "previous": 99.954,
        "change": -0.081,
        "change_pct": -0.08
      },
      "degraded_pct": {
        "current": 0.521,
        "previous": 0.278,
        "change": 0.243,
        "change_pct": 87.41
      },
      "checks": {
        "current": 8639,
        "previous": 8640,
        "change": -1,
        "change_pct": -0.01
      },
      "failures": {
        "current": 11,
        "previous": 4,
        "change": 7,
        "change_pct": 175.0
      },
      "degraded_checks": {
        "current": 45,
        "previous": 24,
        "change": 21,
        "change_pct": 87.5
      },
      "min_latency_ms": {
        "current": 89,
        "previous": 87,
        "change": 2,
        "change_pct": 2.3
      },
      "avg_latency_ms": {
        "current": 210.1,
        "previous": 211.0,
        "change": -0.9,
        "change_pct": -0.43
      },
      "p50_latency_ms": {
        "current": 201.9,
        "previous": 202.3,
        "change": -0.4,
        "change_pct": -0.2
      },
      "p90_latency_ms": {
        "current": 278.5,
        "previous": 277.0,
        "change": 1.5,
        "change_pct": 0.54
      },
      "p95_latency_ms": {
        "current": 305.2,
        "previous": 303.8,
        "change": 1.4,
        "change_pct": 0.46
      },
      "p99_latency_ms": {
        "current": 366.6,
        "previous": 359.1,
        "change": 7.5,
        "change_pct": 2.09
      },
      "max_latency_ms": {
        "current": 1683,
        "previous": 2743,
        "change": -1060,
        "change_pct": -38.64
      },
      "apdex": {
        "current": 0.998,
        "previous": 0.998,
        "change": 0.0,
        "change_pct": 0.0
      },
      "avg_response_bytes": {
        "current": 6207.0,
        "previous": 6095.0,
        "change": 112.0,
        "change_pct": 1.84
      },
      "mttr_seconds": {
        "current": null,
        "previous": null,
        "change": null,
        "change_pct": null
      },
      "mtta_seconds": {
        "current": null,
        "previous": null,
        "change": null,
        "change_pct": null
      },
      "incidents": {
        "current": 0,
        "previous": 0,
        "change": 0,
        "change_pct": null
      },
      "active_incidents": {
        "current": 0,
        "previous": null,
        "change": null,
        "change_pct": null
      }
    },
    "last_status": "operational",
    "latency_series": [
      {
        "t": "2026-11-18T06:00:00+00:00",
        "p50": 249.1,
        "p95": 329.5,
        "p99": 375.8,
        "min": 174,
        "max": 444,
        "avg": 255.9,
        "count": 72,
        "failures": 0,
        "degraded": 0
      },
      {
        "t": "2026-11-18T12:00:00+00:00",
        "p50": 193.8,
        "p95": 267.8,
        "p99": 279.2,
        "min": 130,
        "max": 731,
        "avg": 203.0,
        "count": 72,
        "failures": 1,
        "degraded": 1
      }
    ],
    "timing_breakdown": {
      "avg": {
        "dns_ms": 6.4,
        "connect_ms": 18.1,
        "tls_ms": 27.9,
        "ttfb_ms": 142.4,
        "transfer_ms": 67.7,
        "total_ms": 210.1
      },
      "series": [
        {
          "t": "2026-11-18T06:00:00+00:00",
          "dns_ms": 7.0,
          "connect_ms": 18.5,
          "tls_ms": 27.3,
          "ttfb_ms": 184.9,
          "transfer_ms": 71.0
        },
        {
          "t": "2026-11-18T12:00:00+00:00",
          "dns_ms": 6.2,
          "connect_ms": 18.1,
          "tls_ms": 27.8,
          "ttfb_ms": 136.0,
          "transfer_ms": 67.0
        }
      ]
    },
    "histogram": [
      {
        "bin": "0-100",
        "min_ms": 0,
        "max_ms": 100,
        "count": 6,
        "pct": 0.07
      },
      {
        "bin": "100-200",
        "min_ms": 100,
        "max_ms": 200,
        "count": 4187,
        "pct": 48.47
      }
    ],
    "status_codes": {
      "total": 8639,
      "classes": [
        {
          "class": "2xx",
          "count": 8636,
          "pct": 99.97
        },
        {
          "class": "5xx",
          "count": 1,
          "pct": 0.01
        }
      ],
      "codes": [
        {
          "code": 200,
          "class": "2xx",
          "count": 8636,
          "pct": 99.97
        },
        {
          "code": null,
          "class": "no_response",
          "count": 2,
          "pct": 0.02
        }
      ]
    },
    "error_types": [
      {
        "error_type": "validation_failed",
        "count": 8,
        "pct_of_failures": 72.73,
        "monitors": 1,
        "last_seen": "2026-12-17T13:01:45+00:00"
      },
      {
        "error_type": "timeout",
        "count": 2,
        "pct_of_failures": 18.18,
        "monitors": 1,
        "last_seen": "2026-12-08T08:26:45+00:00"
      }
    ],
    "heatmap": {
      "timezone": "Asia/Kolkata",
      "weekdays": [
        "Mon",
        "Tue"
      ],
      "hours": [
        0,
        1
      ],
      "cells": [
        [
          {
            "weekday": 0,
            "hour": 0,
            "checks": 48,
            "avg_latency": 193.2,
            "failure_rate": 0.0
          },
          {
            "weekday": 0,
            "hour": 1,
            "checks": 48,
            "avg_latency": 188.4,
            "failure_rate": 0.0
          }
        ],
        [
          {
            "weekday": 1,
            "hour": 0,
            "checks": 48,
            "avg_latency": 193.1,
            "failure_rate": 0.0
          },
          {
            "weekday": 1,
            "hour": 1,
            "checks": 48,
            "avg_latency": 196.2,
            "failure_rate": 0.0
          }
        ]
      ]
    },
    "uptime_calendar": [
      {
        "date": "2026-09-20",
        "uptime_pct": 100.0,
        "checks": 288,
        "failures": 0,
        "degraded": 1,
        "avg_latency_ms": 190.5,
        "incident_count": 0
      },
      {
        "date": "2026-09-21",
        "uptime_pct": 100.0,
        "checks": 288,
        "failures": 0,
        "degraded": 0,
        "avg_latency_ms": 217.8,
        "incident_count": 0
      }
    ],
    "sla": {
      "target_pct": 99.9,
      "achieved_pct": 99.873,
      "met": false,
      "window_seconds": 2592000,
      "allowed_downtime_seconds": 2592,
      "actual_downtime_seconds": 3300,
      "error_budget_remaining_seconds": -708,
      "error_budget_used_pct": 127.3,
      "worst_monitor_downtime_seconds": 3300,
      "monitors_meeting_target": 0,
      "monitors_total": 1,
      "per_monitor": [
        {
          "monitor_id": "25a04433-e3e8-43b7-b97c-d87fbf966228",
          "monitor_name": "Accounts",
          "downtime_seconds": 3300,
          "spans": 11,
          "longest_span_seconds": 300,
          "met": false
        }
      ],
      "method": "achieved_pct is check-based uptime ((up + degraded) / all checks). Downtime is estimated per monitor from spans of consecutive failed checks: each failed check counts as one check interval of downtime, and a gap longer than 1.5 intervals starts a new span. actual_downtime_seconds is the mean across monitors with checks in the window; allowed_downtime_seconds = window length x (1 - target/100)."
    },
    "assertion_failures": [
      {
        "label": "accounts length_gte",
        "rule": "assertion",
        "path": "accounts",
        "operator": "length_gte",
        "kind": null,
        "source": "body",
        "count": 8,
        "first_seen": "2026-11-18T17:46:45+00:00",
        "last_seen": "2026-12-17T13:01:45+00:00",
        "example_message": "accounts length is 0, expected gte 1"
      },
      {
        "label": "Request timeout",
        "rule": "request",
        "path": null,
        "operator": null,
        "kind": "timeout",
        "source": null,
        "count": 2,
        "first_seen": "2026-11-28T10:21:45+00:00",
        "last_seen": "2026-12-08T08:26:45+00:00",
        "example_message": "The server did not respond before the timeout."
      }
    ],
    "changes": {
      "checks_by_severity": {
        "none": 8610,
        "informational": 0,
        "warning": 0,
        "breaking": 24
      },
      "events_by_severity": {
        "warning": 0,
        "breaking": 1
      },
      "recent": [
        {
          "checked_at": "2026-12-09T05:56:45+00:00",
          "severity": "breaking",
          "summary": "Field removed: accounts[].balance.available; accounts[].id: integer → string",
          "changes": [
            {
              "kind": "removed",
              "path": "accounts[].balance.available",
              "severity": "breaking"
            },
            {
              "kind": "type_changed",
              "path": "accounts[].id",
              "severity": "breaking"
            }
          ]
        }
      ]
    },
    "response_size_series": [
      {
        "t": "2026-11-18T06:00:00+00:00",
        "avg_bytes": 6116.0,
        "min_bytes": 5613,
        "max_bytes": 6555,
        "count": 72
      },
      {
        "t": "2026-11-18T12:00:00+00:00",
        "avg_bytes": 6114.0,
        "min_bytes": 5643,
        "max_bytes": 6582,
        "count": 72
      }
    ],
    "incidents": [],
    "recent_checks": [
      {
        "id": "3f8d7e97-f95e-4493-922d-1bea329355c3",
        "checked_at": "2026-12-18T05:51:45+00:00",
        "trigger": "scheduled",
        "outcome": "up",
        "status_code": 200,
        "latency_ms": 270,
        "dns_ms": 4,
        "connect_ms": 24,
        "tls_ms": 37,
        "ttfb_ms": 190,
        "transfer_ms": 80,
        "response_bytes": 6709,
        "error_type": null,
        "validation_passed": true,
        "failure_count": 0,
        "change_severity": "none",
        "region": "primary"
      },
      {
        "id": "2faa8f4e-9788-4a52-9bb5-5df8a3f812c3",
        "checked_at": "2026-12-18T05:46:45+00:00",
        "trigger": "scheduled",
        "outcome": "up",
        "status_code": 200,
        "latency_ms": 253,
        "dns_ms": 4,
        "connect_ms": 13,
        "tls_ms": 17,
        "ttfb_ms": 191,
        "transfer_ms": 62,
        "response_bytes": 6531,
        "error_type": null,
        "validation_passed": true,
        "failure_count": 0,
        "change_severity": "none",
        "region": "primary"
      }
    ]
  },
  "meta": {
    "query_ms": 95.9
  }
}
```

### GET /analytics/incidents/summary?range=30d
Trimmed for length (original item counts): `data.series` (121 items), `data.mttr_trend` (30 items), `data.longest` (9 items), `data.by_client` (5 items), `data.by_monitor` (9 items). Everything else is verbatim.

```json
{
  "success": true,
  "data": {
    "range": "30d",
    "from": "2026-11-18T06:10:12.677691+00:00",
    "to": "2026-12-18T06:10:12.677691+00:00",
    "bucket_seconds": 21600,
    "clamped_to_plan_history": false,
    "history_days": 90,
    "data_source": "rollup_hourly",
    "previous_period": {
      "from": "2026-10-19T06:10:12.677691+00:00",
      "to": "2026-11-18T06:10:12.677691+00:00",
      "clamped_to_plan_history": false
    },
    "kpis": {
      "incidents_opened": {
        "current": 9,
        "previous": 3,
        "change": 6,
        "change_pct": 200.0
      },
      "incidents_resolved": {
        "current": 8,
        "previous": 3,
        "change": 5,
        "change_pct": 166.67
      },
      "active_incidents": {
        "current": 1,
        "previous": null,
        "change": null,
        "change_pct": null
      },
      "mttr_seconds": {
        "current": 5138,
        "previous": 4200,
        "change": 938,
        "change_pct": 22.33
      },
      "mtta_seconds": {
        "current": 1087,
        "previous": 800,
        "change": 287,
        "change_pct": 35.88
      },
      "incident_downtime_seconds": {
        "current": 44673,
        "previous": null,
        "change": null,
        "change_pct": null
      }
    },
    "series": [
      {
        "t": "2026-11-18T06:00:00+00:00",
        "opened": 0,
        "major": 0,
        "resolved": 0,
        "mttr_seconds": null
      },
      {
        "t": "2026-11-18T12:00:00+00:00",
        "opened": 0,
        "major": 0,
        "resolved": 0,
        "mttr_seconds": null
      }
    ],
    "mttr_trend": [
      {
        "t": "2026-11-18T06:10:12+00:00",
        "resolved": 0,
        "mttr_seconds": null
      },
      {
        "t": "2026-11-19T06:10:12+00:00",
        "resolved": 0,
        "mttr_seconds": null
      }
    ],
    "longest": [
      {
        "id": "7fe987b7-77e8-4ad6-84ef-8db02258465d",
        "title": "Shipment tracking is down",
        "status": "resolved",
        "severity": "major",
        "cause": "timeout",
        "monitor_id": "0f11351e-2f0b-49d9-a68f-784836ecd3d3",
        "monitor_name": "Shipment tracking",
        "client_id": "39173a8f-83d2-4778-8c0b-202261adfc94",
        "client_name": "Orbit Logistics",
        "started_at": "2026-12-12T23:58:03+00:00",
        "acknowledged_at": "2026-12-13T00:19:03+00:00",
        "resolved_at": "2026-12-13T02:58:03+00:00",
        "duration_seconds": 10800,
        "ongoing": false
      },
      {
        "id": "d68d07ea-9228-412d-ac97-ed2c5f0b96c4",
        "title": "Flight search is down",
        "status": "resolved",
        "severity": "major",
        "cause": "timeout",
        "monitor_id": "cde85aa3-d796-43c9-ab4d-977453e2a14d",
        "monitor_name": "Flight search",
        "client_id": "785708d8-8b2d-4781-96bc-bda04cd80b96",
        "client_name": "Harbor Travel",
        "started_at": "2026-12-15T20:20:53+00:00",
        "acknowledged_at": "2026-12-15T20:28:53+00:00",
        "resolved_at": "2026-12-15T22:20:53+00:00",
        "duration_seconds": 7200,
        "ongoing": false
      }
    ],
    "by_client": [
      {
        "client_id": "39173a8f-83d2-4778-8c0b-202261adfc94",
        "client_name": "Orbit Logistics",
        "incidents": 3,
        "open": 0,
        "major": 3,
        "mttr_seconds": 5800,
        "downtime_seconds": 17400
      },
      {
        "client_id": "4b922aa6-6f9d-4717-a4ac-a922ebb2710d",
        "client_name": "Kestrel Health",
        "incidents": 2,
        "open": 0,
        "major": 2,
        "mttr_seconds": 4050,
        "downtime_seconds": 8100
      }
    ],
    "by_cause": [
      {
        "cause": "unexpected_status",
        "incidents": 6,
        "open": 1,
        "major": 6,
        "mttr_seconds": 3840,
        "downtime_seconds": 22772
      },
      {
        "cause": "timeout",
        "incidents": 3,
        "open": 0,
        "major": 3,
        "mttr_seconds": 7300,
        "downtime_seconds": 21900
      }
    ],
    "by_severity": [
      {
        "severity": "major",
        "incidents": 9,
        "open": 1,
        "major": 9,
        "mttr_seconds": 5137,
        "downtime_seconds": 44672
      }
    ],
    "by_monitor": [
      {
        "monitor_id": "00058075-bc20-454c-8d85-db0b4770795d",
        "monitor_name": "Product catalog",
        "client_name": "Northwind Retail",
        "incidents": 1,
        "open": 0,
        "major": 1,
        "mttr_seconds": 3000,
        "downtime_seconds": 3000
      },
      {
        "monitor_id": "0a63bb51-1c23-46a4-812f-6b3f4c666955",
        "monitor_name": "Patient profile",
        "client_name": "Kestrel Health",
        "incidents": 1,
        "open": 0,
        "major": 1,
        "mttr_seconds": 3600,
        "downtime_seconds": 3600
      }
    ]
  },
  "meta": {
    "query_ms": 17.3
  }
}
```

### Report `deep` section (public share page)
Trimmed for length (original item counts): `data.data.deep.sla.per_monitor` (5 items), `data.data.deep.monitors` (5 items), `data.data.deep.status_codes.codes` (7 items), `data.data.deep.status_codes.classes` (4 items), `data.data.deep.uptime_calendar` (31 items). Everything else is verbatim.

```json
{
  "success": true,
  "data": {
    "title": "Northwind Retail: 30-day reliability report",
    "kind": "client",
    "data": {
      "...": "existing report fields unchanged (agency, client, summary, monitors, incidents, daily, ...)",
      "deep": {
        "sla": {
          "met": false,
          "method": "achieved_pct is check-based uptime ((up + degraded) / all checks). Downtime is estimated per monitor from spans of consecutive failed checks: each failed check counts as one check interval of downtime, and a gap longer than 1.5 intervals starts a new span. actual_downtime_seconds is the mean across monitors with checks in the window; allowed_downtime_seconds = window length x (1 - target/100).",
          "target_pct": 99.9,
          "per_monitor": [
            {
              "met": false,
              "spans": 12,
              "monitor_name": "Product catalog",
              "downtime_seconds": 6300,
              "longest_span_seconds": 3000
            },
            {
              "met": false,
              "spans": 10,
              "monitor_name": "Checkout sessions",
              "downtime_seconds": 3000,
              "longest_span_seconds": 300
            }
          ],
          "achieved_pct": 99.875,
          "monitors_total": 5,
          "window_seconds": 2592000,
          "error_budget_used_pct": 125.0,
          "actual_downtime_seconds": 3240,
          "monitors_meeting_target": 2,
          "allowed_downtime_seconds": 2592,
          "error_budget_remaining_seconds": -648,
          "worst_monitor_downtime_seconds": 6300
        },
        "kpis": {
          "apdex": {
            "change": 0.0,
            "current": 0.996,
            "previous": 0.996
          },
          "checks": {
            "change": 1,
            "current": 43201,
            "previous": 43200
          },
          "incidents": {
            "change": 0,
            "current": 1,
            "previous": 1
          },
          "uptime_pct": {
            "change": 0.035,
            "current": 99.875,
            "previous": 99.84
          },
          "mttr_seconds": {
            "change": -6000,
            "current": 3000,
            "previous": 9000
          },
          "failed_checks": {
            "change": -15,
            "current": 54,
            "previous": 69
          },
          "avg_latency_ms": {
            "change": 0.4,
            "current": 256.5,
            "previous": 256.1
          },
          "p50_latency_ms": {
            "change": -1.0,
            "current": 233.0,
            "previous": 234.0
          },
          "p95_latency_ms": {
            "change": 2.0,
            "current": 445.0,
            "previous": 443.0
          },
          "p99_latency_ms": {
            "change": 1.1,
            "current": 567.1,
            "previous": 566.0
          },
          "degraded_checks": {
            "change": 28,
            "current": 106,
            "previous": 78
          },
          "breaking_changes": {
            "change": 0,
            "current": 0,
            "previous": 0
          }
        },
        "health": {
          "grade": "A",
          "score": 92.5,
          "components": {
            "uptime": 35.0,
            "changes": 10,
            "latency": 29.0,
            "degraded": 9.5,
            "incidents": 9,
            "latency_ratio": 0.55
          }
        },
        "period": {
          "to": "2026-12-18T05:55:00+00:00",
          "from": "2026-11-18T05:55:00+00:00"
        },
        "version": 1,
        "monitors": [
          {
            "name": "Cart service",
            "apdex": 0.994,
            "checks": 8640,
            "method": "POST",
            "project": "Checkout Platform",
            "uptime_pct": 99.896,
            "failed_checks": 9,
            "avg_latency_ms": 289.7,
            "p50_latency_ms": 276.0,
            "p95_latency_ms": 418.0,
            "p99_latency_ms": 495.0
          },
          {
            "name": "Checkout sessions",
            "apdex": 0.996,
            "checks": 8640,
            "method": "POST",
            "project": "Checkout Platform",
            "uptime_pct": 99.884,
            "failed_checks": 10,
            "avg_latency_ms": 382.0,
            "p50_latency_ms": 362.0,
            "p95_latency_ms": 545.0,
            "p99_latency_ms": 665.3
          }
        ],
        "timezone": "Asia/Kolkata",
        "incidents": [
          {
            "cause": "unexpected status",
            "title": "Product catalog is down",
            "status": "resolved",
            "monitor": "Product catalog",
            "severity": "major",
            "started_at": "2026-11-20T17:55:00+00:00",
            "resolved_at": "2026-11-20T18:45:00+00:00",
            "duration_seconds": 3000
          }
        ],
        "mttr_seconds": 3000,
        "status_codes": {
          "codes": [
            {
              "pct": 79.93,
              "code": 200,
              "class": "2xx",
              "count": 34530
            },
            {
              "pct": 19.99,
              "code": 201,
              "class": "2xx",
              "count": 8635
            }
          ],
          "total": 43201,
          "classes": [
            {
              "pct": 99.92,
              "class": "2xx",
              "count": 43165
            },
            {
              "pct": 0.02,
              "class": "4xx",
              "count": 8
            }
          ]
        },
        "previous_period": {
          "to": "2026-11-18T05:55:00+00:00",
          "from": "2026-10-19T05:55:00+00:00",
          "available": true
        },
        "uptime_calendar": [
          {
            "date": "2026-11-18",
            "checks": 1440,
            "degraded": 1,
            "failures": 3,
            "uptime_pct": 99.792,
            "avg_latency_ms": 260.6,
            "incident_count": 0
          },
          {
            "date": "2026-11-19",
            "checks": 1440,
            "degraded": 3,
            "failures": 1,
            "uptime_pct": 99.931,
            "avg_latency_ms": 264.6,
            "incident_count": 0
          }
        ],
        "breaking_changes": 0,
        "timing_breakdown": {
          "dns_ms": 6.3,
          "tls_ms": 28.0,
          "ttfb_ms": 185.5,
          "total_ms": 256.5,
          "connect_ms": 17.9,
          "transfer_ms": 71.0
        }
      }
    }
  }
}
```

### Errors
```json
{
  "success": false,
  "error": {
    "code": "NOT_FOUND",
    "message": "Client not found."
  }
}
```

```json
{
  "success": false,
  "error": {
    "code": "RANGE_OUTSIDE_HISTORY",
    "message": "The requested period is outside your plan's 90-day history."
  }
}
```

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Some fields are invalid.",
    "details": [
      {
        "field": "range",
        "message": "String should match pattern '^(24h|7d|30d|90d)$'"
      }
    ]
  }
}
```
