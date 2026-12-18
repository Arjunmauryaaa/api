/** Display helpers. Event times are stored in UTC and shown in the viewer's chosen time zone. */

let tz: string | undefined;
export function setDisplayTimezone(zone: string | undefined) {
  tz = zone && zone !== "UTC" ? zone : zone === "UTC" ? "UTC" : undefined;
}

/** The zone every app page formats times in (the user's saved zone; undefined = browser, e.g. public pages). */
export function displayTimezone(): string | undefined {
  return tz;
}

export function fmtDateTime(iso: string | null | undefined, opts: Intl.DateTimeFormatOptions = {}) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: tz,
    ...opts,
  });
}

export function fmtDate(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric", timeZone: tz });
}

export function fmtTime(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: tz });
}

export function timeAgo(iso: string | null | undefined) {
  if (!iso) return "never";
  const s = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
  if (s < -5) return `in ${humanDuration(-s)}`;
  if (s < 10) return "just now";
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

export function humanDuration(totalSeconds: number | null | undefined) {
  if (totalSeconds == null) return "—";
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ${m % 60}m`;
  const d = Math.floor(h / 24);
  return `${d}d ${h % 24}h`;
}

export function fmtMs(ms: number | null | undefined) {
  if (ms == null) return "—";
  return ms >= 10000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`;
}

export function fmtPct(p: number | null | undefined, digits = 2) {
  if (p == null) return "—";
  if (p === 100) return "100%";
  return `${p.toFixed(digits)}%`;
}

export function fmtInterval(seconds: number) {
  if (seconds < 60) return `${seconds}s`;
  if (seconds < 3600) return `${seconds / 60} min`;
  return `${seconds / 3600} h`;
}

export function fmtBytes(n: number | null | undefined) {
  if (n == null) return "—";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function fmtINR(rupees: number) {
  return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", maximumFractionDigits: 0 }).format(rupees);
}

export function healthToStatus(h: string): "operational" | "degraded" | "down" | "paused" | "pending" {
  if (h === "operational" || h === "degraded" || h === "down" || h === "paused") return h;
  return "pending";
}

export const ENVIRONMENTS = ["production", "staging", "development", "custom"] as const;
