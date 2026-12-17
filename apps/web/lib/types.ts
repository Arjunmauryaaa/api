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
  resolved_at: string | null;
  duration_seconds: number;
  failure_count: number;
  last_failure_reason: string | null;
  failed_rules: Failure[];
  resolution_note: string | null;
  timeline?: { type: "event" | "comment" | "notification"; kind: string; message: string; actor: string | null; at: string }[];
};

export type Channel = {
  id: string;
  kind: "email" | "webhook";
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
  description: string;
  highlights: string[];
  limits: Record<string, number>;
  features: Record<string, boolean>;
};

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
  limits: Record<string, number>;
  features: Record<string, boolean>;
  usage: Record<string, number>;
};
