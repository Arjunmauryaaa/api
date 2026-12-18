"use client";
/** Data helpers for Simple mode (fetch + shape). Pure text lives in lib/plain.ts. */
import { api, useApi } from "@/lib/api";
import { problemReason, statusKeyOf, pctText, type PlainStatusKey, type ProblemReason } from "@/lib/plain";
import type { Channel, Client, Diagnosis, Incident, IncidentCauseInfo, MonitorDetail, MonitorFailureInfo, MonitorSummary, Project, SeriesPoint, SparkPoint } from "@/lib/types";
import type { StripCell } from "./kit";

export type MonitorWithFailure = MonitorDetail & MonitorFailureInfo;
export type IncidentWithCause = Incident & IncidentCauseInfo;

/** Reason for a monitor's current problem: backend diagnosis first, then our translation. */
export function monitorReason(m: Pick<MonitorSummary, "status" | "last_error" | "last_status_code" | "setup_state" | "setup_note"> & { last_failure?: { diagnosis?: Diagnosis | null } | null; max_response_ms?: number | null; last_latency_ms?: number | null }): ProblemReason {
  if (m.setup_state && m.setup_state !== "ready") {
    return {
      headline: m.setup_state === "needs_credentials" ? "We need the API's login details (a key or password) to check it" : "We need a few details before we can check this API",
      explanation: m.setup_note ?? undefined,
      who: "your_settings",
      suggestions: ["Click “Add missing details” and fill in what's asked."],
      fromDiagnosis: false,
    };
  }
  return problemReason({
    diagnosis: m.last_failure?.diagnosis,
    status_code: m.last_status_code != null && m.last_status_code >= 400 ? m.last_status_code : null,
    outcome: m.status === "degraded" ? "degraded" : "down",
    latency_ms: m.last_latency_ms,
    latency_limit_ms: m.max_response_ms,
    message: m.last_error,
  });
}

/** Email recipients we alert for a client (enabled email channels that send "problem started"). */
export function useAlertChannels() {
  return useApi<Channel[]>("/notification-channels");
}

export function recipientsFor(channels: Channel[] | undefined, clientId: string | null | undefined, myEmail: string): string[] {
  if (!channels) return [];
  const out = new Set<string>();
  for (const c of channels) {
    if (!c.enabled || c.kind !== "email" || !c.is_default) continue;
    if (c.client_id && c.client_id !== clientId) continue;
    if (c.events.length && !c.events.includes("incident.opened")) continue;
    for (const r of c.recipients) out.add(r.toLowerCase() === myEmail.toLowerCase() ? "you" : r);
  }
  // "you" first.
  return Array.from(out).sort((a, b) => (a === "you" ? -1 : b === "you" ? 1 : 0));
}

/** Who was alerted for one incident: only if its timeline shows a sent notification. */
export function alertedFromTimeline(inc: Incident | undefined, channels: Channel[] | undefined, myEmail: string): string[] {
  if (!inc?.timeline) return [];
  const sent = inc.timeline.some((t) => t.type === "notification" && /opened/.test(t.kind) && /sent/.test(t.message));
  return sent ? recipientsFor(channels, inc.client_id, myEmail) : [];
}

/** Daily blocks from /monitors/{id}/statistics?range=7d (day buckets). */
export function dailyCells(series: SeriesPoint[] | undefined, days = 7, tz?: string): StripCell[] {
  const pts = (series ?? []).slice(-days);
  const cells = pts.map((p): StripCell => {
    const day = new Date(p.time).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: tz });
    const total = p.up + p.degraded + p.down;
    if (!total) return { key: "none", label: `${day}: no checks` };
    const failPct = (p.down / total) * 100;
    const key: PlainStatusKey = failPct >= 3 ? "down" : p.down > 0 || p.degraded > total * 0.1 ? "slow" : "working";
    const word = key === "down" ? `had problems (worked ${pctText(p.uptime_pct)} of the time)` : key === "slow" ? (p.down ? `a few failed checks (worked ${pctText(p.uptime_pct)} of the time)` : "was slow at times") : "worked normally";
    return { key, label: `${day}: ${word}` };
  });
  while (cells.length < days) cells.unshift({ key: "none", label: "No checks" });
  return cells;
}

/** Seven daily blocks from a 6-hourly uptime sparkline (portfolio client rollups). */
export function dailyCellsFromSpark(spark: SparkPoint[] | undefined, tz?: string): StripCell[] {
  const byDay = new Map<string, number[]>();
  for (const p of spark ?? []) {
    const k = new Date(p.t).toLocaleDateString("en-CA", { timeZone: tz });
    if (p.v != null) byDay.set(k, [...(byDay.get(k) ?? []), p.v]);
    else if (!byDay.has(k)) byDay.set(k, []);
  }
  const days = Array.from(byDay.entries()).slice(-7);
  const cells = days.map(([k, vs]): StripCell => {
    const label = new Date(k + "T12:00:00").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });
    if (!vs.length) return { key: "none", label: `${label}: no checks` };
    const avg = vs.reduce((a, b) => a + b, 0) / vs.length;
    if (avg < 97) return { key: "down", label: `${label}: had problems (worked ${pctText(avg)} of the time)` };
    if (avg < 99.5) return { key: "slow", label: `${label}: a few failed checks (worked ${pctText(avg)} of the time)` };
    return { key: "working", label: `${label}: worked normally (${pctText(avg)})` };
  });
  while (cells.length < 7) cells.unshift({ key: "none", label: "No checks" });
  return cells;
}

/** Worst first. */
export function byWorst<T extends { status: string; is_paused: boolean; setup_state?: string | null; name: string }>(a: T, b: T) {
  const r = (m: T) => ({ down: 5, setup: 4, slow: 3, pending: 1, paused: 0, working: -1 })[statusKeyOf(m)];
  return r(b) - r(a) || a.name.localeCompare(b.name);
}

/**
 * The client + app (project) a quickly added API goes into: the chosen client, or "My APIs".
 * Creates the client and a "General" app through the normal endpoints when they don't exist.
 */
export async function ensureHome(clientId: string | null, timezone: string): Promise<{ client: Client; project: Project }> {
  let client: Client | undefined;
  if (clientId) client = (await api<Client>(`/clients/${clientId}`)).data;
  if (!client) {
    const all = (await api<Client[]>("/clients", { query: { page_size: 200 } })).data;
    client = all.find((c) => c.name.trim().toLowerCase() === "my apis");
    if (!client) client = (await api<Client>("/clients", { body: { name: "My APIs", timezone } })).data;
  }
  const projects = (await api<Project[]>("/projects", { query: { client_id: client.id, page_size: 200 } })).data.filter((p) => p.status === "active");
  const project = projects.find((p) => p.name === "General") ?? projects[0] ?? (await api<Project>("/projects", { body: { client_id: client.id, name: "General", environment: "production", timezone } })).data;
  return { client, project };
}

/** "api.example.com/v1/users/1" → "Users". */
export function suggestName(url: string): string {
  try {
    const u = new URL(url);
    const segs = u.pathname.split("/").filter((s) => s && !/^v\d+$/i.test(s) && !/^\d+$/.test(s) && !/^[0-9a-f-]{16,}$/i.test(s) && s !== "api");
    const last = segs[segs.length - 1];
    const word = last ? last.replace(/[-_]+/g, " ").replace(/\.(json|xml)$/i, "") : u.hostname.replace(/^www\.|^api\./, "").split(".")[0];
    const nice = word.charAt(0).toUpperCase() + word.slice(1);
    return /api$/i.test(nice) ? nice : `${nice} API`;
  } catch {
    return "My API";
  }
}

export type { MonitorSummary, Incident };
