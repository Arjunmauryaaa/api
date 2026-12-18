/** Types + small helpers for the agency features: client status pages and scheduled client reports. */

export type PublicDayState = "ok" | "minor" | "major" | "none";
export type PublicStatusUpdate = { status: string; label: string; body: string; at: string };
export type PublicProblem = {
  id: string;
  title: string;
  state: string;
  state_label: string;
  impact: "outage" | "degraded" | "notice";
  components: string[];
  started_at: string;
  resolved_at: string | null;
  duration_minutes: number | null;
  updates: PublicStatusUpdate[];
};
export type PublicComponent = {
  id: string;
  name: string;
  description: string | null;
  state: "operational" | "degraded" | "outage" | "unknown";
  state_label: string;
  uptime_pct: number | null;
  days: { date: string; state: PublicDayState; uptime_pct: number | null }[];
};
export type PublicStatusPage = {
  name: string;
  intro: string | null;
  logo_url: string | null;
  brand_color: string | null;
  timezone: string;
  overall: { state: "operational" | "degraded" | "partial" | "outage" | "notice" | "unknown"; text: string };
  components: PublicComponent[];
  active: PublicProblem[];
  past: PublicProblem[];
  history_days: number;
  powered_by: boolean;
  subscribe: boolean;
  updated_at: string;
};

export type StatusPageComponentSetting = {
  monitor_id: string;
  monitor_name: string;
  name: string;
  description: string | null;
  visible: boolean;
  position: number;
  on_page: boolean;
};
export type StatusPageSettings = {
  exists: boolean;
  id: string | null;
  client_id: string;
  client_name: string;
  enabled: boolean;
  slug: string;
  title: string | null;
  intro: string | null;
  brand_color: string | null;
  logo_url: string | null;
  show_powered_by: boolean;
  public_url: string | null;
  default_url?: string;
  custom_domain: string | null;
  components: StatusPageComponentSetting[];
  entitlements: { custom_domains: boolean; remove_powered_by: boolean };
  cname_target: string;
  subscribers: number;
  agency_brand_color: string | null;
  agency_logo_url: string | null;
  client_logo_url: string | null;
  domain: null | {
    name: string;
    verified: boolean;
    verified_at: string | null;
    checked_at: string | null;
    message: string | null;
    cname: { type: string; name: string; value: string };
    txt: { type: string; name: string; value: string };
  };
};
export type UpdateStatus = "investigating" | "identified" | "monitoring" | "resolved";
export type StatusPageUpdateRow = {
  id: string;
  thread_id: string;
  incident_id: string | null;
  title: string;
  status: UpdateStatus;
  label: string;
  body: string;
  author: string | null;
  created_at: string;
  emailed: boolean;
};
export type StatusPageUpdates = {
  updates: StatusPageUpdateRow[];
  active_problems: {
    incident_id: string;
    internal_title: string;
    status: string;
    started_at: string;
    on_page: boolean;
    public_title: string | null;
    acknowledged_by_name: string | null;
  }[];
};
export type ReportSchedule = {
  exists: boolean;
  enabled: boolean;
  frequency: "weekly" | "monthly";
  day: number;
  recipients: string[];
  next_run_at: string | null;
  last_sent_at: string | null;
  last_error: string | null;
  last_report_id: string | null;
  description: string | null;
  allowed: boolean;
  branded: boolean;
  shareable: boolean;
  timezone: string;
};

export const UPDATE_STATUSES: { id: UpdateStatus; label: string; hint: string }[] = [
  { id: "investigating", label: "Investigating", hint: "We know about it and are looking into it." },
  { id: "identified", label: "Identified", hint: "We found the cause and are fixing it." },
  { id: "monitoring", label: "Monitoring", hint: "A fix is in place; we're watching it." },
  { id: "resolved", label: "Resolved", hint: "It's fixed." },
];

export const DAY_COLORS: Record<PublicDayState, string> = {
  ok: "#1f9d6b",
  minor: "#e0a030",
  major: "#d94b4b",
  none: "#dfe3ea",
};

/** A safe brand colour for inline styles (only #rrggbb). */
export function safeColor(c: string | null | undefined, fallback = "#3859d6") {
  return c && /^#[0-9a-fA-F]{6}$/.test(c) ? c : fallback;
}

export function fmtMinutes(m: number | null | undefined) {
  if (m == null) return "";
  if (m < 60) return `${m} min`;
  const h = m / 60;
  return h < 48 ? `${h.toFixed(h < 10 ? 1 : 0)} h` : `${Math.round(h / 24)} days`;
}
