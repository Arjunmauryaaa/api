"use client";
/**
 * Typed client for the FastAPI backend. Requests go to same-origin `/api/v1/*`, which Next.js
 * rewrites to FastAPI, so the httpOnly session cookie stays first-party.
 */
import { useCallback, useEffect, useRef, useState } from "react";

export class ApiError extends Error {
  status: number;
  code: string;
  details?: unknown;
  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
  /** Field errors from a 422 VALIDATION_ERROR, keyed by field path. */
  get fieldErrors(): Record<string, string> {
    if (this.code !== "VALIDATION_ERROR" || !Array.isArray(this.details)) return {};
    const out: Record<string, string> = {};
    for (const d of this.details as { field: string; message: string }[]) out[d.field] = d.message.replace(/^Value error, /, "");
    return out;
  }
}

export type Meta = { page: number; page_size: number; total: number; pages: number };
export type ApiResult<T> = { data: T; meta?: Meta; message?: string };

let workspaceId: string | null = null;
export function setApiWorkspace(id: string | null) {
  workspaceId = id;
}
export function getApiWorkspace() {
  return workspaceId;
}

type Opts = {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  query?: Record<string, string | number | boolean | null | undefined>;
  signal?: AbortSignal;
  /** Don't redirect to /login on 401 (used by auth pages). */
  noRedirect?: boolean;
};

export function buildQuery(query?: Opts["query"]) {
  if (!query) return "";
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(query)) if (v !== undefined && v !== null && v !== "") p.set(k, String(v));
  const s = p.toString();
  return s ? `?${s}` : "";
}

export async function api<T = unknown>(path: string, opts: Opts = {}): Promise<ApiResult<T>> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (workspaceId) headers["X-Workspace-Id"] = workspaceId;
  let res: Response;
  try {
    res = await fetch(`/api/v1${path}${buildQuery(opts.query)}`, {
      method: opts.method ?? (opts.body !== undefined ? "POST" : "GET"),
      headers,
      body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
      credentials: "same-origin",
      signal: opts.signal,
      cache: "no-store",
    });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, "NETWORK_ERROR", "Can't reach the server. Check your connection and try again.");
  }
  let json: { success?: boolean; data?: T; meta?: Meta; message?: string; error?: { code: string; message: string; details?: unknown } } = {};
  try {
    json = await res.json();
  } catch {
    /* non-JSON */
  }
  if (!res.ok || json.success === false) {
    const err = json.error ?? { code: "HTTP_ERROR", message: `Request failed (${res.status}).` };
    if (typeof window !== "undefined" && !opts.noRedirect) {
      if (res.status === 401) {
        const next = encodeURIComponent(window.location.pathname + window.location.search);
        window.location.href = `/login?next=${next}`;
      } else if (err.code === "EMAIL_NOT_VERIFIED" && !window.location.pathname.startsWith("/verify-email")) {
        window.location.href = "/verify-email";
      }
    }
    throw new ApiError(res.status, err.code, err.message, err.details);
  }
  return { data: json.data as T, meta: json.meta, message: json.message };
}

/** Download a binary endpoint (e.g. PDF) using the session + workspace header. */
export async function download(path: string, filename: string) {
  const headers: Record<string, string> = {};
  if (workspaceId) headers["X-Workspace-Id"] = workspaceId;
  const res = await fetch(`/api/v1${path}`, { headers, credentials: "same-origin" });
  if (!res.ok) {
    let msg = "Download failed.";
    try {
      msg = (await res.json()).error?.message ?? msg;
    } catch {}
    throw new ApiError(res.status, "DOWNLOAD_FAILED", msg);
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Small data hook: loading / error / data / reload, with abort on change.
 * Pass `null` as path to skip. `deps` re-trigger the fetch.
 */
export function useApi<T>(path: string | null, query?: Opts["query"], opts?: { refreshMs?: number }) {
  const key = path ? path + buildQuery(query) : null;
  const [nonce, setNonce] = useState(0);
  const reqKey = key ? `${key}#${nonce}#${workspaceId ?? ""}` : null;
  const [state, setState] = useState<{ doneKey?: string; data?: T; meta?: Meta; error?: ApiError }>({});
  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const latest = useRef<string | null>(null);

  useEffect(() => {
    latest.current = reqKey;
    if (!path || !reqKey) return;
    const ctrl = new AbortController();
    api<T>(path, { query, signal: ctrl.signal })
      .then((r) => latest.current === reqKey && setState({ doneKey: reqKey, data: r.data, meta: r.meta }))
      .catch((e) => {
        if ((e as Error).name === "AbortError") return;
        if (latest.current === reqKey) setState((s) => ({ ...s, doneKey: reqKey, error: e as ApiError }));
      });
    return () => ctrl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reqKey]);

  // Optional background refresh (silent: keeps showing current data).
  useEffect(() => {
    if (!path || !opts?.refreshMs) return;
    const t = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const k = latest.current;
      api<T>(path, { query })
        .then((r) => latest.current === k && setState({ doneKey: k ?? undefined, data: r.data, meta: r.meta }))
        .catch(() => {});
    }, opts.refreshMs);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, opts?.refreshMs]);

  const done = !!reqKey && state.doneKey === reqKey;
  return {
    data: state.data,
    meta: state.meta,
    error: done ? state.error : undefined,
    loading: !!reqKey && !done,
    reload,
    setData: (d: T) => setState((s) => ({ ...s, data: d })),
  };
}
