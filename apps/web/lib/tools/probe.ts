/**
 * Client for the backend "secure checker" (POST /api/v1/public/probe) plus pure helpers
 * (URL validation, cURL rendering, latency statistics). No logging of headers or bodies.
 */

export type ProbeMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD";
export const PROBE_METHODS: ProbeMethod[] = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"];
export const MAX_TIMEOUT_MS = 10_000;

export type ProbeHeader = { name: string; value: string };

export type ProbeRequest = {
  url: string;
  method: ProbeMethod;
  headers: ProbeHeader[];
  body?: string;
  timeout_ms?: number;
};

export type ProbeTimings = {
  dns_ms: number | null;
  connect_ms: number | null;
  tls_ms: number | null;
  ttfb_ms: number | null;
  total_ms: number | null;
};

export type ProbeResult = {
  ok: boolean;
  status_code: number | null;
  reason: string | null;
  latency_ms: number | null;
  timings: ProbeTimings;
  response_bytes: number | null;
  truncated: boolean;
  headers: Record<string, string>;
  body: string | null;
  content_type: string | null;
  final_url: string | null;
  redirects: string[];
  error_type: string | null;
  error_message: string | null;
  checked_at: string;
  region: string;
};

export type ProbeErrorCode =
  | "BLOCKED_DESTINATION"
  | "RATE_LIMITED"
  | "VALIDATION_ERROR"
  | "NETWORK_ERROR"
  | "UNAVAILABLE"
  | "ABORTED"
  | (string & {});

export class ProbeError extends Error {
  code: ProbeErrorCode;
  status: number | null;
  constructor(code: ProbeErrorCode, message: string, status: number | null = null) {
    super(message);
    this.name = "ProbeError";
    this.code = code;
    this.status = status;
  }
}

/** Friendly explanation for known error codes (shown under the server message). */
export function explainProbeError(code: ProbeErrorCode): string | null {
  switch (code) {
    case "BLOCKED_DESTINATION":
      return "The checker refuses private, loopback, link-local and other internal addresses (for example localhost, 10.0.0.0/8, 192.168.0.0/16 or cloud metadata endpoints). Use a publicly reachable URL.";
    case "RATE_LIMITED":
      return "Free checks are rate-limited to keep the service fair. Wait a minute and try again.";
    case "VALIDATION_ERROR":
      return "The request was rejected before it was sent. Check the URL, header names and body.";
    case "NETWORK_ERROR":
      return "Your browser could not reach our checker. Check your connection and try again.";
    case "UNAVAILABLE":
      return "The checker service is temporarily unavailable. Please try again shortly.";
    default:
      return null;
  }
}

/** Returns an error message, or null when the URL is acceptable for the checker. */
export function validateProbeUrl(raw: string): string | null {
  const value = raw.trim();
  if (!value) return "Enter a URL to check.";
  if (/\s/.test(value)) return "The URL contains spaces. Encode them as %20.";
  let u: URL;
  try {
    u = new URL(value);
  } catch {
    if (!/^[a-z][a-z0-9+.-]*:/i.test(value)) return "Include the scheme, for example https://api.example.com/health.";
    return "This is not a valid URL.";
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    return `Only http:// and https:// URLs can be checked (got ${u.protocol}//).`;
  }
  if (!u.hostname) return "The URL has no host name.";
  if (u.username || u.password) return "Do not put credentials in the URL. Use an Authorization header instead.";
  return null;
}

/** Validates header rows; returns an error message or null. Empty rows are ignored. */
export function validateHeaders(headers: ProbeHeader[]): string | null {
  for (const h of headers) {
    if (!h.name.trim() && !h.value.trim()) continue;
    if (!h.name.trim()) return "A header has a value but no name.";
    if (!/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(h.name.trim())) return `"${h.name.trim()}" is not a valid header name.`;
    if (/[\r\n]/.test(h.value)) return `The value of "${h.name.trim()}" contains a line break.`;
  }
  return null;
}

export function cleanHeaders(headers: ProbeHeader[]): ProbeHeader[] {
  return headers.filter((h) => h.name.trim()).map((h) => ({ name: h.name.trim(), value: h.value }));
}

/** Header names whose values should be masked in the UI. */
export function isSensitiveHeader(name: string): boolean {
  return /^(authorization|proxy-authorization|cookie|x-api-key|api-key|x-auth-token|x-access-token)$/i.test(name.trim());
}

function isProbeResult(v: unknown): v is ProbeResult {
  return !!v && typeof v === "object" && "ok" in v && "timings" in v;
}

/** POST the probe through the same-origin proxy. Throws ProbeError on any failure. */
export async function runProbe(req: ProbeRequest, signal?: AbortSignal): Promise<ProbeResult> {
  const payload: ProbeRequest = {
    url: req.url.trim(),
    method: req.method,
    headers: cleanHeaders(req.headers),
    timeout_ms: Math.min(Math.max(Math.round(req.timeout_ms ?? MAX_TIMEOUT_MS), 1000), MAX_TIMEOUT_MS),
  };
  if (req.body && req.method !== "GET" && req.method !== "HEAD") payload.body = req.body;

  let res: Response;
  try {
    res = await fetch("/api/v1/public/probe", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      signal,
      cache: "no-store",
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === "AbortError") throw new ProbeError("ABORTED", "The check was cancelled.");
    throw new ProbeError("NETWORK_ERROR", "Could not reach the checker service.");
  }

  let json: unknown = null;
  try {
    json = await res.json();
  } catch {
    json = null;
  }

  if (json && typeof json === "object" && "success" in json) {
    const j = json as { success: boolean; data?: unknown; error?: { code?: string; message?: string } };
    if (j.success && isProbeResult(j.data)) return j.data;
    if (!j.success) {
      const code = j.error?.code ?? (res.status === 429 ? "RATE_LIMITED" : "UNAVAILABLE");
      throw new ProbeError(code, j.error?.message ?? "The check failed.", res.status);
    }
  }
  if (res.status === 429) throw new ProbeError("RATE_LIMITED", "Too many checks. Please wait and try again.", 429);
  throw new ProbeError(
    "UNAVAILABLE",
    res.ok ? "The checker returned an unexpected response." : `The checker service is unavailable (HTTP ${res.status}).`,
    res.status,
  );
}

/** POSIX shell single-quoting: wrap in '...' and encode ' as '\''. */
export function shellQuote(s: string): string {
  if (s !== "" && /^[A-Za-z0-9_@%+=:,./-]+$/.test(s)) return s;
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/** Render a probe request as a cURL command (multi-line, POSIX shell). */
export function toCurl(req: ProbeRequest): string {
  const parts: string[] = ["curl"];
  if (req.method === "HEAD") parts.push("--head");
  else if (req.method !== "GET") parts.push(`-X ${req.method}`);
  for (const h of cleanHeaders(req.headers)) parts.push(`-H ${shellQuote(`${h.name}: ${h.value}`)}`);
  if (req.body && req.method !== "GET" && req.method !== "HEAD") parts.push(`--data-raw ${shellQuote(req.body)}`);
  if (req.timeout_ms) parts.push(`--max-time ${Math.round(req.timeout_ms / 100) / 10}`);
  parts.push(shellQuote(req.url.trim()));
  return parts.join(" \\\n  ");
}

export type LatencyStats = { count: number; min: number; max: number; avg: number; p50: number };

/**
 * Summary statistics over latency samples (ms). p50 is the median computed with linear
 * interpolation between the two closest ranks (for an even count it is the mean of the middle two).
 * Returns null when there are no samples.
 */
export function latencyStats(samples: number[]): LatencyStats | null {
  const xs = samples.filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (!xs.length) return null;
  const sum = xs.reduce((a, b) => a + b, 0);
  return { count: xs.length, min: xs[0], max: xs[xs.length - 1], avg: sum / xs.length, p50: percentile(xs, 50) };
}

/** Percentile with linear interpolation on sorted input (0 ≤ p ≤ 100). */
export function percentile(sorted: number[], p: number): number {
  if (!sorted.length) return NaN;
  const rank = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (rank - lo);
}

export function formatBytes(n: number | null): string {
  if (n == null) return "not available";
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}

export function formatMs(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "not available";
  return n >= 1000 ? `${(n / 1000).toFixed(2)} s` : `${Math.round(n)} ms`;
}

/** Pretty-print JSON bodies; return raw text otherwise. */
export function prettyBody(body: string | null, contentType: string | null): { text: string; json: boolean } {
  if (body == null) return { text: "", json: false };
  const looksJson = /json/i.test(contentType ?? "") || /^\s*[[{]/.test(body);
  if (looksJson) {
    try {
      return { text: JSON.stringify(JSON.parse(body), null, 2), json: true };
    } catch {
      /* not valid JSON (possibly truncated) */
    }
  }
  return { text: body, json: false };
}
