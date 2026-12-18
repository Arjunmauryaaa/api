/** Shapes returned by the FastAPI backend (see apps/api/app/modules/*). */

export type Role = "owner" | "admin" | "member" | "viewer";
export type Health = "operational" | "degraded" | "down" | "paused" | "pending" | "no_monitors";

export type User = {
  id: string;
  email: string;
  full_name: string;
  first_name: string;
  timezone: string;
  email_verified: boolean;
  two_factor_enabled?: boolean;
  created_at: string;
  last_workspace_id: string | null;
  workspaces: { id: string; name: string; slug: string; role: Role }[];
};

export type Workspace = {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  brand_color: string | null;
  logo_url: string | null;
  retain_response_bodies: boolean;
  created_at: string;
  role: Role;
  plan: string;
  plan_name: string;
  member_id: string;
  all_clients: boolean;
};

export type Client = {
  id: string;
  name: string;
  website: string | null;
  logo_url: string | null;
  contact_name: string | null;
  contact_email: string | null;
  notes: string | null;
  timezone: string;
  status: "active" | "archived";
  health: Health;
  projects_count: number;
  monitors_count: number;
  active_incidents: number;
  created_at: string;
};

export type Project = {
  id: string;
  client_id: string;
  client_name: string | null;
  name: string;
  environment: string;
  base_url: string | null;
  description: string | null;
  timezone: string;
  status: "active" | "archived";
  health: Health;
  monitors_count: number;
  active_incidents: number;
  created_at: string;
};

export type KV = { name: string; value: string };
export type Assertion = {
  id?: string;
  source: "body" | "header";
  path: string;
  operator: string;
  expected: unknown;
  enabled: boolean;
};

export type MonitorSummary = {
  id: string;
  name: string;
  kind: "api" | "dependency";
  client_id: string;
  client_name: string | null;
  project_id: string;
  project_name: string | null;
  environment: string | null;
  url: string;
  method: string;
  interval_seconds: number;
  status: "operational" | "degraded" | "down" | "paused" | "pending";
  is_paused: boolean;
  last_checked_at: string | null;
  next_check_at: string | null;
  last_latency_ms: number | null;
  last_status_code: number | null;
  last_error: string | null;
  consecutive_failures: number;
  created_at: string;
  setup_state?: "ready" | "needs_credentials" | "needs_input";
  setup_note?: string | null;
  setup_auth?: { label?: string | null; scheme_key?: string | null; type?: string | null; header_name?: string | null; requested_to?: string[]; requested_at?: string | null; needs_values?: string[] } | null;
  setup_step?: { name: string; method: string; url: string | null; extract: { var: string; source: string; path: string | null; header: string | null }[] } | null;
  /** POST/PUT/PATCH/DELETE: the request changes data in the monitored API. */
  changes_data?: boolean;
  /** A write request explicitly confirmed to run on a schedule (DELETE needs its own confirmation). */
  allow_writes?: boolean;
  archived_at?: string | null;
  /** Re-check a failure (from another check location when one is healthy) before alerting. */
  confirm_failures?: boolean;
  flaky_count?: number;
  /** Third-party service from the dependency catalog (kind = "dependency"). */
  dependency_key?: string | null;
};

export type MonitorDetail = MonitorSummary & {
  headers: KV[];
  query_params: KV[];
  body: string | null;
  body_content_type: string | null;
  auth: { type: "none" | "bearer" | "basic" | "api_key"; configured: boolean; hint: string; header_name?: string | null };
  timeout_ms: number;
  expected_statuses: number[];
  expected_content_type: string | null;
  max_response_ms: number | null;
  json_schema: Record<string, unknown> | null;
  assertions: Assertion[];
  baseline_enabled: boolean;
  baseline: { id: string; approved_at: string; fields: number; note: string | null } | null;
  change_policy: "ignore" | "warn" | "fail";
  failure_threshold: number;
  degraded_creates_incident: boolean;
  notification_channel_ids: string[];
  active_incident: { id: string; title: string; status: string; started_at: string } | null;
  history_days: number;
  region: string;
  check_locations?: import("./reliability").CheckLocations;
  flaky?: import("./reliability").FlakySummary;
  awaiting_confirmation?: boolean;
  dependency?: import("./reliability").DependencyRef | null;
};

export type Failure = { rule: string; message: string; path?: string; kind?: string };
export type Change = { kind: "added" | "removed" | "type_changed"; path: string; severity: "informational" | "warning" | "breaking"; message: string };

export type CheckResult = {
  id: string;
  checked_at: string;
  trigger: string;
  outcome: "up" | "degraded" | "down";
  status_code: number | null;
  latency_ms: number | null;
  timings: { dns_ms: number | null; connect_ms: number | null; tls_ms: number | null; ttfb_ms: number | null };
  response_bytes: number | null;
  error_type: string | null;
  error_message: string | null;
  validation_passed: boolean | null;
  failures: Failure[];
  change_severity: string | null;
  changes: Change[];
  region: string;
  diagnosis?: Diagnosis | null;
};

export type SeriesPoint = {
  time: string;
  avg_latency_ms: number | null;
  up: number;
  degraded: number;
  down: number;
  uptime_pct: number | null;
};

export type Stats = {
  range_start: string;
  range_end: string;
  bucket: "hour" | "day";
  total_checks: number;
  up: number;
  degraded: number;
  down: number;
  uptime_pct: number | null;
  avg_latency_ms: number | null;
  p95_latency_ms: number | null;
  max_latency_ms: number | null;
  series: SeriesPoint[];
  incidents?: number;
};

export type Incident = {
  id: string;
  title: string;
  status: "open" | "acknowledged" | "investigating" | "resolved" | "closed";
  severity: "major" | "minor";
  cause: string;
  client_id: string;
  client_name: string | null;
  project_id: string;
  project_name: string | null;
  monitor_id: string;
  monitor_name: string | null;
  started_at: string;
  acknowledged_at: string | null;
  acknowledged_by_name?: string | null;
  resolved_at: string | null;
  duration_seconds: number;
  failure_count: number;
  last_failure_reason: string | null;
  failed_rules: Failure[];
  resolution_note: string | null;
  timeline?: { type: "event" | "comment" | "notification"; kind: string; message: string; actor: string | null; at: string; cause?: { code?: string; headline?: string; phase?: string; who?: string; status_code?: number } | null }[];
};

export type ChannelKind = "email" | "webhook" | "slack" | "teams" | "discord" | "telegram" | "sms";
export type Channel = {
  id: string;
  kind: ChannelKind;
  /** Masked, display-only target (Slack/Teams/Discord URLs and bot tokens are never returned in full). */
  target?: string | null;
  chat_id?: string | null;
  phone?: string | null;
  via?: "sms" | "whatsapp" | null;
  name: string;
  recipients: string[];
  url: string | null;
  has_secret: boolean;
  events: string[];
  client_id: string | null;
  client_name: string | null;
  is_default: boolean;
  enabled: boolean;
  created_at: string;
  signing_secret?: string;
};

export type Delivery = {
  id: string;
  channel_id: string;
  channel_name: string | null;
  incident_id: string | null;
  event: string;
  status: "pending" | "sent" | "failed";
  attempts: number;
  response_code: number | null;
  last_error: string | null;
  created_at: string;
  sent_at: string | null;
  next_attempt_at: string | null;
};

export type ReportSummary = {
  uptime_pct: number | null;
  monitors: number;
  total_checks: number;
  incidents: number;
  resolved_incidents: number;
  downtime_seconds: number;
  avg_latency_ms: number | null;
  validation_failures: number;
  slowest_api: { name: string; avg_latency_ms: number } | null;
};

export type ReportData = {
  agency: { name: string; brand_color: string | null; logo_url: string | null };
  client: { name: string } | null;
  project: { name: string } | null;
  kind: string;
  title: string;
  period: { start: string; end: string };
  summary: ReportSummary;
  monitors: {
    name: string;
    client: string | null;
    project: string | null;
    method: string;
    checks: number;
    uptime_pct: number | null;
    avg_latency_ms: number | null;
    p95_latency_ms: number | null;
    incidents: number;
    validation_failures: number;
  }[];
  incidents: { title: string; monitor: string; cause: string; status: string; started_at: string; resolved_at: string | null; duration_seconds: number; reason: string }[];
  daily: { date: string; uptime_pct: number | null; avg_latency_ms: number | null; checks: number }[];
  generated_at: string;
  methodology: string;
  /** Deep client-safe analytics (newer snapshots only). */
  deep?: ReportDeep | null;
};

export type Report = {
  id: string;
  kind: string;
  title: string;
  client_id: string | null;
  client_name: string | null;
  project_id: string | null;
  project_name: string | null;
  period_start: string;
  period_end: string;
  status: "draft" | "ready" | "failed";
  generated_at: string | null;
  created_at: string;
  summary: ReportSummary | null;
  data?: ReportData;
  shares?: { id: string; token_prefix: string; expires_at: string | null; revoked_at: string | null; view_count: number; created_at: string; active: boolean }[];
};

export type Plan = {
  code: "free" | "developer" | "agency" | "agency_pro";
  name: string;
  price_monthly: number;
  price_annual: number;
  price_usd_monthly?: number;
  price_usd_annual?: number;
  description: string;
  highlights: string[];
  limits: Record<string, number>;
  features: Record<string, boolean>;
};

export type BillingProfile = { name: string; email: string; address: string; country: string; tax_id: string };

export type Subscription = {
  plan_code: string;
  effective_plan: string;
  plan_name: string;
  status: "active" | "past_due" | "canceled";
  billing_cycle: "monthly" | "annual";
  current_period_end: string | null;
  cancel_at_period_end: boolean;
  grace_until: string | null;
  provider: string | null;
  /** A downgrade / cycle change waiting for the end of the paid period (or for the provider). */
  pending_plan_code?: string | null;
  pending_billing_cycle?: "monthly" | "annual" | null;
  /** Provider used for new checkouts: sandbox | stripe | razorpay. */
  checkout_provider?: string;
  currency?: "INR" | "USD" | string;
  /** Stripe customer portal is available. */
  can_manage_billing?: boolean;
  billing_profile?: BillingProfile;
  limits: Record<string, number>;
  features: Record<string, boolean>;
  usage: Record<string, number>;
};

/* ---------------------------------------------------------------- Deep analytics (/analytics/*)
 * Mirrors apps/api/app/services/analytics.py. Fields are optional-tolerant: the backend may add
 * fields; consumers must use optional chaining and treat null as "no data". */
export type AnalyticsRange = "24h" | "7d" | "30d" | "90d";
export type Kpi = { current: number | null; previous: number | null; change: number | null; change_pct?: number | null };
export type AnalyticsWindow = {
  range: string;
  from: string;
  to: string;
  bucket_seconds: number;
  clamped_to_plan_history?: boolean;
  history_days?: number;
  previous_period?: { from: string; to: string; clamped_to_plan_history?: boolean } | null;
  timezone?: string;
  /** "rollup_hourly": percentiles are interpolated from hourly bins (≈5%); counts stay exact. */
  data_source?: "raw" | "rollup_hourly";
};
export type HealthGrade = "A" | "B" | "C" | "D" | "F";
export type HealthComponents = { uptime?: number; latency?: number; degraded?: number; incidents?: number; changes?: number; latency_ratio?: number | null };
export type SparkPoint = { t: string; v: number | null; p95?: number | null };
export type AnalyticsSeriesPoint = { t: string; checks: number; failures: number; degraded: number; uptime_pct: number | null; p50: number | null; p95: number | null; avg: number | null };
export type AnalyticsIncident = {
  id: string;
  title: string;
  status: string;
  severity: string;
  cause: string | null;
  monitor_id?: string;
  monitor_name?: string;
  client_id?: string;
  client_name?: string;
  started_at: string;
  acknowledged_at: string | null;
  resolved_at: string | null;
  duration_seconds: number | null;
  ongoing: boolean;
};
export type ClientRollup = {
  id: string;
  name: string;
  monitors: number;
  checks: number;
  failed_checks: number;
  uptime_pct: number | null;
  prev_uptime_pct: number | null;
  p50_latency_ms: number | null;
  p95_latency_ms: number | null;
  avg_latency_ms: number | null;
  apdex: number | null;
  incidents: number;
  open_incidents: number;
  breaking_changes?: number;
  worst_status: string;
  health_score: number | null;
  health_grade: HealthGrade | null;
  health_components?: HealthComponents | null;
  sparkline?: SparkPoint[];
};
export type ProjectRollup = Omit<ClientRollup, "sparkline"> & { environment?: string | null };
export type TopMonitor = {
  id: string;
  name: string;
  client_id: string | null;
  client_name: string | null;
  metric: string;
  value: number | null;
  checks: number;
  p95_latency_ms?: number | null;
  failed_checks?: number;
  failure_rate_pct?: number | null;
};
export type ErrorBreakdownRow = { error_type: string; count: number; pct_of_failures: number | null; monitors?: number; last_seen?: string | null };
export type StatusCodes = {
  total: number;
  classes: { class: string; count: number; pct: number | null }[];
  codes: { code: number; class: string; count: number; pct: number | null }[];
};
export type CalendarDay = { date: string; uptime_pct: number | null; checks: number; failures?: number; degraded?: number; avg_latency_ms?: number | null; incident_count?: number };
export type SlaBlock = {
  target_pct: number;
  achieved_pct: number | null;
  /** Check-based uptime; achieved_pct is time-based from the worst API's downtime (audit A-04). */
  check_uptime_pct?: number | null;
  met: boolean | null;
  window_seconds: number;
  allowed_downtime_seconds: number;
  actual_downtime_seconds: number | null;
  error_budget_remaining_seconds: number | null;
  error_budget_used_pct: number | null;
  worst_monitor_downtime_seconds?: number | null;
  monitors_meeting_target?: number;
  monitors_total?: number;
  per_monitor?: { monitor_id?: string; monitor_name: string; downtime_seconds: number; spans: number; longest_span_seconds: number; met: boolean }[];
  method?: string;
};
export type PortfolioAnalytics = AnalyticsWindow & {
  kpis: Record<string, Kpi | undefined>;
  monitors_by_status?: Record<string, number>;
  monitors_scheduling_paused?: number;
  series: AnalyticsSeriesPoint[];
  clients: ClientRollup[];
  top_slowest: TopMonitor[];
  top_failing: TopMonitor[];
  error_breakdown: ErrorBreakdownRow[];
  status_codes: StatusCodes;
  recent_incidents: AnalyticsIncident[];
};
export type MonitorRollup = {
  id: string;
  name: string;
  method: string;
  project_id: string;
  project_name: string;
  archived?: boolean;
  is_paused?: boolean;
  interval_seconds?: number;
  apdex_threshold_ms?: number;
  checks: number;
  failures: number;
  degraded: number;
  uptime_pct: number | null;
  prev_uptime_pct: number | null;
  p50_latency_ms: number | null;
  p95_latency_ms: number | null;
  avg_latency_ms: number | null;
  apdex: number | null;
  incidents: number;
  open_incidents: number;
  last_status: string;
  last_outcome?: string | null;
  last_status_code?: number | null;
  last_latency_ms?: number | null;
  last_checked_at?: string | null;
  sparkline?: SparkPoint[];
};
export type ClientAnalytics = PortfolioAnalytics & {
  client: { id: string; name: string; website?: string | null; status?: string; timezone?: string; health_score: number | null; health_grade: HealthGrade | null; health_components?: HealthComponents | null };
  projects: ProjectRollup[];
  monitors: MonitorRollup[];
  uptime_calendar: CalendarDay[];
  sla: SlaBlock;
};
export type LatencyPoint = { t: string; p50: number | null; p95: number | null; p99: number | null; min: number | null; max: number | null; avg: number | null; count: number; failures: number; degraded: number };
export type TimingAvg = { dns_ms: number | null; connect_ms: number | null; tls_ms: number | null; ttfb_ms: number | null; transfer_ms: number | null; total_ms?: number | null };
export type HeatCell = { weekday: number; hour: number; checks: number; avg_latency: number | null; failure_rate: number | null };
export type RecentCheck = {
  id: string;
  checked_at: string;
  trigger?: string;
  outcome: string;
  status_code: number | null;
  latency_ms: number | null;
  dns_ms: number | null;
  connect_ms: number | null;
  tls_ms: number | null;
  ttfb_ms: number | null;
  transfer_ms: number | null;
  response_bytes: number | null;
  error_type: string | null;
  validation_passed: boolean | null;
  failure_count?: number;
  change_severity: string | null;
  region?: string;
};
export type ChangeEvent = { checked_at: string; severity: string; summary: string; changes?: { kind?: string; path?: string; severity?: string }[] };
export type MonitorAnalytics = AnalyticsWindow & {
  monitor: {
    id: string;
    name: string;
    method: string;
    kind?: string;
    client_id: string;
    client_name: string;
    project_id: string;
    project_name: string;
    interval_seconds: number;
    apdex_threshold_ms: number | null;
    max_response_ms?: number | null;
    is_paused?: boolean;
    archived?: boolean;
    last_status?: string;
    last_outcome?: string | null;
    last_checked_at?: string | null;
  };
  kpis: Record<string, Kpi | undefined>;
  last_status?: string;
  latency_series: LatencyPoint[];
  timing_breakdown: { avg: TimingAvg; series: (TimingAvg & { t: string })[] };
  histogram: { bin: string; min_ms: number; max_ms: number | null; count: number; pct: number | null }[];
  status_codes: StatusCodes;
  error_types: ErrorBreakdownRow[];
  heatmap: { timezone: string; weekdays: string[]; hours: number[]; cells: HeatCell[][] };
  uptime_calendar: CalendarDay[];
  sla: SlaBlock;
  assertion_failures: { label: string; rule?: string | null; path?: string | null; operator?: string | null; kind?: string | null; count: number; first_seen?: string | null; last_seen: string | null; example_message?: string | null }[];
  changes: { checks_by_severity?: Record<string, number>; events_by_severity?: Record<string, number>; recent: ChangeEvent[] };
  response_size_series: { t: string; avg_bytes: number | null; min_bytes: number | null; max_bytes: number | null; count: number }[];
  incidents: AnalyticsIncident[];
  recent_checks: RecentCheck[];
};
/** Client-safe `deep` section of a report snapshot (`report_deep` in the backend). */
export type ReportDeep = {
  version?: number;
  timezone?: string;
  period?: { from: string; to: string };
  previous_period?: { from: string | null; to: string | null; available: boolean };
  health?: { score: number | null; grade: HealthGrade | null; components?: HealthComponents | null };
  kpis?: Record<string, Kpi | undefined>;
  sla?: SlaBlock;
  uptime_calendar?: CalendarDay[];
  monitors?: { name: string | null; project: string | null; method: string | null; checks: number; failed_checks: number; uptime_pct: number | null; avg_latency_ms: number | null; p50_latency_ms: number | null; p95_latency_ms: number | null; p99_latency_ms: number | null; apdex: number | null }[];
  timing_breakdown?: TimingAvg;
  status_codes?: StatusCodes;
  incidents?: { title: string; monitor: string; cause: string; severity: string; status: string; started_at: string; resolved_at: string | null; duration_seconds: number | null }[];
  mttr_seconds?: number | null;
  breaking_changes?: number;
};

/* ---------------------------------------------------------------- Failure diagnosis (additive)
 * Plain-English explanation of a failed or degraded check, produced by the backend. Every key is
 * optional: render defensively and fall back to lib/plain.ts when it is absent. */
export type DiagnosisPhase = "setup" | "dns" | "connect" | "tls" | "request" | "response" | "validation";
export type DiagnosisWho = "api_provider" | "your_settings" | "network" | "third_party" | "unknown";
export type Diagnosis = {
  code?: string;
  headline?: string;
  explanation?: string;
  phase?: DiagnosisPhase;
  who?: DiagnosisWho;
  suggestions?: string[];
  details?: {
    host?: string | null;
    status_code?: number | null;
    status_text?: string | null;
    api_error_message?: string | null;
    retry_after?: string | number | null;
    cert?: { not_after?: string | null; days_left?: number | null } | null;
    failed_checks?: { label?: string; expected?: unknown; actual?: unknown; path?: string | null }[];
    changes?: { kind?: string; path?: string; from?: unknown; to?: unknown }[];
    setup_step?: { name?: string; status_code?: number | null; reason?: string | null } | null;
    elapsed_ms?: number | null;
    timeout_ms?: number | null;
    latency_ms?: number | null;
    latency_limit_ms?: number | null;
    json_error?: Record<string, unknown> | null;
    /* facts used by the Detailed view (additive) */
    ip?: string | null;
    port?: number | null;
    scheme?: "http" | "https" | string | null;
    method?: string | null;
    url_path?: string | null;
    www_authenticate?: string | null;
    redirects?: { status?: number | null; location?: string | null }[];
    schema_errors?: { path?: string; message?: string }[];
  } | null;
  evidence?: { status_code?: number | null; response_headers?: Record<string, string> | null; body_excerpt?: string | null; body_truncated?: boolean } | null;
};
/** Fuller certificate facts (subject / issuer / hostname match) carried in `details.cert`. */
export type DiagnosisCert = { subject?: string | null; issuer?: string | null; not_after?: string | null; days_left?: number | null; hostname_match?: boolean | null };
export type LastFailure = {
  checked_at?: string | null;
  diagnosis?: Diagnosis | null;
  consecutive_failures?: number | null;
  failing_since?: string | null;
  last_success_at?: string | null;
  result_id?: string | null;
  outcome?: "up" | "degraded" | "down" | null;
  ongoing?: boolean | null;
};
/** Optional diagnosis-bearing fields; merged into the base shapes where the backend provides them. */
export type WithDiagnosis = { diagnosis?: Diagnosis | null };
export type MonitorFailureInfo = { last_failure?: LastFailure | null; current_streak?: { kind?: string; state?: "failing" | "passing" | "none"; count?: number; since?: string | null } | number | null };
export type IncidentCauseInfo = { root_cause?: Diagnosis | null; latest_cause?: Diagnosis | null };
