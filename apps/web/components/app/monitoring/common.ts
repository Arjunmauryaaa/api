"use client";
/** Local shapes and helpers for the monitoring area (clients, projects, monitors, overview). */
import { ApiError, useApi } from "@/lib/api";
import type { Change, Failure, Health, SeriesPoint, Subscription } from "@/lib/types";

export type OverviewData = {
  range_start: string;
  range_end: string;
  counts: {
    clients: number;
    projects: number;
    monitors: number;
    active_monitors: number;
    operational: number;
    degraded: number;
    failing: number;
    paused: number;
    pending: number;
    active_incidents: number;
  };
  uptime_pct: number | null;
  avg_latency_ms: number | null;
  p95_latency_ms: number | null;
  total_checks: number;
  bucket: "hour" | "day";
  series: SeriesPoint[];
  incident_series: { time: string; incidents: number }[];
  status_distribution: Record<"operational" | "degraded" | "down" | "paused" | "pending", number>;
  clients: { id: string; name: string; health: Health; monitors: number }[];
  activity: ActivityItem[];
};

export type ActivityItem = { kind: string; message: string; at: string; link: string | null };

/** POST /monitors/test response. */
export type TestResult = {
  response: {
    ok: boolean;
    status_code: number | null;
    reason: string | null;
    latency_ms: number | null;
    timings: { dns_ms: number | null; connect_ms: number | null; tls_ms: number | null; ttfb_ms: number | null; total_ms: number | null };
    response_bytes: number | null;
    truncated: boolean;
    headers: Record<string, string>;
    body: string | null;
    content_type: string | null;
    final_url: string | null;
    redirects: number | null;
    error_type: string | null;
    error_message: string | null;
    checked_at: string;
    region: string;
  };
  outcome: "up" | "degraded" | "down";
  validation_passed: boolean | null;
  failures: Failure[];
  reason: string | null;
  fields_detected: number;
};

export type DryRunResult = {
  outcome: "up" | "degraded" | "down";
  validation_passed: boolean | null;
  failures: Failure[];
  changes: Change[];
  change_severity: string | null;
  reason: string | null;
};

export type BaselineData = { id: string; shape: Record<string, string>; approved_at: string; note: string | null; enabled: boolean } | null;
export type CompareResult = { changes: Change[]; severity: string | null; sample_captured_at: string };

export type ResponseSample = {
  id: string;
  result_id: string;
  captured_at: string;
  status_code: number | null;
  outcome: "up" | "degraded" | "down" | null;
  content_type: string | null;
  headers: Record<string, string> | null;
  body_excerpt: string | null;
  body_retained: boolean;
  truncated: boolean;
  shape: Record<string, string> | null;
  change_severity: string | null;
  changes: Change[];
};

/** Subscription limits + features (for interval minimum / feature gates). */
export function useSubscription() {
  return useApi<Subscription>("/billing/subscription");
}

export function featureOn(sub: Subscription | undefined, key: string): boolean | undefined {
  if (!sub) return undefined;
  return !!sub.features?.[key];
}

/** Map 422 field errors to the last segment of the field path (e.g. "body.name" -> "name"). */
export function fieldErrorsOf(e: unknown): Record<string, string> {
  if (!(e instanceof ApiError)) return {};
  const raw = e.fieldErrors;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(raw)) {
    const parts = k.split(".").filter((p) => p !== "body");
    out[parts.join(".")] = v;
    const last = parts[parts.length - 1];
    if (last && !(last in out)) out[last] = v;
  }
  return out;
}

export const OUTCOME_STATUS: Record<string, "operational" | "degraded" | "down"> = {
  up: "operational",
  degraded: "degraded",
  down: "down",
};
export const OUTCOME_LABEL: Record<string, string> = { up: "Up", degraded: "Degraded", down: "Down" };

export const INTERVAL_OPTIONS = [60, 300, 600, 900, 1800, 3600] as const;
export const METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"] as const;
export const MONITOR_STATUSES = ["operational", "degraded", "down", "paused", "pending"] as const;

export function envLabel(env: string | null | undefined) {
  if (!env) return "—";
  return env.charAt(0).toUpperCase() + env.slice(1);
}

export function greeting(date = new Date()) {
  const h = date.getHours();
  if (h < 12) return "Good morning";
  if (h < 18) return "Good afternoon";
  return "Good evening";
}

/** Common IANA zones for selects; the browser's own zone is always included. */
export function timezoneOptions(current?: string | null): string[] {
  let all: string[] = [];
  try {
    const intl = Intl as unknown as { supportedValuesOf?: (k: string) => string[] };
    all = intl.supportedValuesOf ? intl.supportedValuesOf("timeZone") : [];
  } catch {
    all = [];
  }
  if (!all.length) all = ["UTC", "Europe/London", "Europe/Berlin", "America/New_York", "America/Los_Angeles", "Asia/Kolkata", "Asia/Singapore", "Australia/Sydney"];
  const set = new Set(["UTC", ...all]);
  if (current) set.add(current);
  return Array.from(set);
}

export function browserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export function prettyJson(text: string | null | undefined): string {
  if (!text) return "";
  try {
    return JSON.stringify(JSON.parse(text), null, 2);
  } catch {
    return text;
  }
}
