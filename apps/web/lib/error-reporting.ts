/**
 * Dependency-free Sentry reporter for the web app (browser + Next server).
 *
 * Enabled only when a DSN is configured: NEXT_PUBLIC_SENTRY_DSN (browser, inlined at build time) or
 * SENTRY_DSN (server, read at runtime). Events carry only the error type/message/stack and a scrubbed
 * URL path: no cookies, headers, query strings, request bodies or user data. Shared-report tokens in
 * /r/<token> paths are replaced with /r/[token].
 */

type Envelope = { url: string; dsn: string };

function parseDsn(dsn: string | undefined): Envelope | null {
  if (!dsn) return null;
  try {
    const u = new URL(dsn);
    const projectId = u.pathname.replace(/^\/+/, "").split("/").pop();
    if (!u.username || !projectId) return null;
    return {
      dsn,
      url: `${u.protocol}//${u.host}/api/${projectId}/envelope/?sentry_key=${encodeURIComponent(u.username)}&sentry_version=7`,
    };
  } catch {
    return null;
  }
}

export function scrubPath(pathOrUrl: string): string {
  let path = pathOrUrl;
  try {
    path = new URL(pathOrUrl, "http://x").pathname;
  } catch {
    path = pathOrUrl.split("?")[0];
  }
  return path.replace(/\/(r|s)\/[^/?#]+/g, "/$1/[token]").replace(/token=[^&]+/g, "token=[Filtered]");
}

function eventId(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export type ReportInput = {
  error: unknown;
  component: "web-browser" | "web-server";
  path?: string;
  tags?: Record<string, string>;
};

let sent = 0;
const MAX_EVENTS_PER_PROCESS = 50;

export async function reportError({ error, component, path, tags }: ReportInput, dsn: string | undefined): Promise<void> {
  const target = parseDsn(dsn);
  if (!target || sent >= MAX_EVENTS_PER_PROCESS) return;
  sent += 1;
  const err = error instanceof Error ? error : new Error(typeof error === "string" ? error : "Non-Error thrown");
  const digest = typeof error === "object" && error !== null && "digest" in error ? String((error as { digest: unknown }).digest) : undefined;
  const id = eventId();
  const event = {
    event_id: id,
    timestamp: Date.now() / 1000,
    platform: "javascript",
    level: "error",
    environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT || process.env.NODE_ENV,
    server_name: component,
    tags: { component, ...(digest ? { digest } : {}), ...tags },
    request: path ? { url: scrubPath(path) } : undefined,
    exception: { values: [{ type: err.name || "Error", value: (err.message || "").slice(0, 1000) }] },
    extra: { stack: (err.stack || "").slice(0, 4000) },
  };
  const body = [
    JSON.stringify({ event_id: id, sent_at: new Date().toISOString(), dsn: target.dsn }),
    JSON.stringify({ type: "event" }),
    JSON.stringify(event),
  ].join("\n");
  try {
    await fetch(target.url, { method: "POST", body, headers: { "Content-Type": "application/x-sentry-envelope" }, keepalive: true });
  } catch {
    // Never let error reporting break the app.
  }
}
