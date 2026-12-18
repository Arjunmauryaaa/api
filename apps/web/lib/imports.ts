"use client";
/** Universal API import: shapes returned by /api/v1/imports/* and a multipart upload helper. */
import { ApiError, getApiWorkspace, type ApiResult } from "@/lib/api";

export type ImportVariable = {
  name: string;
  value: string | null;
  value_preview: string | null;
  secret: boolean;
  has_value: boolean;
  required: boolean;
  auth_only: boolean;
  source: string;
  used_by: number;
  /** filled: in the file · chained: set by another request's response · inferred: from a saved example · unknown */
  resolution?: "filled" | "chained" | "inferred" | "unknown";
  missing?: boolean;
  produced_by?: { key: string; name: string; method: string; source: string; path: string | null; header: string | null; runtime: boolean } | null;
  inferred_value?: string | null;
  inferred_from?: string | null;
};

export type AuthScheme = {
  id: string;
  type: "bearer" | "basic" | "api_key";
  header_name: string | null;
  label: string;
  source: string;
  value_found: boolean;
  applies_to: string[];
  count: number;
  /** The token is set by another request (e.g. Login): nothing to enter. */
  auto?: { var: string; from_key: string; from_name: string; path: string | null } | null;
};

export type Candidate = {
  key: string;
  name: string;
  folder: string[];
  method: string;
  url: string;
  url_template: string;
  base_url: string | null;
  headers: { name: string; value: string }[];
  query: { name: string; value: string }[];
  has_body: boolean;
  content_type: string | null;
  auth_scheme_id: string | null;
  auth_type: string;
  expected_status: number;
  max_latency_ms: number | null;
  has_schema: boolean;
  example_response: string | null;
  description: string | null;
  warnings: string[];
  needs_values: string[];
  produces?: { var: string; source: string; path: string | null; header: string | null }[];
  uses?: string[];
  safe?: boolean;
};

export type ImportPlan = {
  plan: string;
  plan_name: string;
  monitor_limit: number;
  monitors_used: number;
  remaining: number;
  min_interval_seconds: number;
  schema_validation: boolean;
};

export type ImportData = {
  import_id: string;
  format: string;
  format_label: string;
  title: string;
  source_name: string | null;
  variables: ImportVariable[];
  auth_schemes: AuthScheme[];
  base_urls: string[];
  candidates: Candidate[];
  warnings: string[];
  stats: { endpoints: number; folders: number; with_sign_in: number; need_values: number; with_warnings: number; skipped: number; methods: Record<string, number> };
  created_keys: string[];
  run?: RunState | null;
  expires_at: string;
  plan: ImportPlan;
};

export type RunPlanItem = {
  key: string;
  name: string;
  method: string;
  url: string;
  selected: boolean;
  helper: boolean;
  safe: boolean;
  will_run: boolean;
  needs: { var: string; from_key: string; from_name: string }[];
  produces: string[];
};

export type RunResult = {
  key: string;
  name: string;
  method: string;
  url: string;
  outcome: "passed" | "failed" | "skipped";
  message: string | null;
  status_code: number | null;
  latency_ms: number | null;
  captured: { var: string; value: string; from: string | null }[];
  checks: { label: string; passed: boolean }[];
  body_preview?: string | null;
  suggestions?: Suggestion[];
};

export type RunState = {
  id: string;
  plan: RunPlanItem[];
  results: RunResult[];
  index: number;
  total: number;
  done: boolean;
  summary: { passed: number; failed: number; skipped: number };
  captured_names: string[];
  new?: RunResult[];
};

export type Suggestion = {
  id: string;
  kind: "up" | "status" | "latency" | "field" | "schema" | "content_type";
  label: string;
  presets: string[];
  field?: string;
  locked?: boolean;
  locked_reason?: string;
  expected_statuses?: number[];
  max_response_ms?: number;
  expected_content_type?: string;
  json_schema?: Record<string, unknown>;
  assertion?: { source: "body" | "header"; path: string; operator: string; expected: unknown };
};

export type SampleResult = {
  key: string;
  method?: string;
  url?: string;
  state: "ok" | "http_error" | "error" | "blocked" | "needs_values" | "needs_credentials";
  message?: string | null;
  status_code?: number | null;
  latency_ms?: number | null;
  content_type?: string | null;
  body_preview?: string | null;
  truncated?: boolean;
  suggestions: Suggestion[];
};

export type CommitResult = {
  created: { key: string; monitor_id: string; name: string; signs_in_with?: string; changes_data?: boolean; allow_writes?: boolean }[];
  skipped: { key: string; name: string; reason: string }[];
  needs_credentials: {
    key: string;
    monitor_id: string;
    name: string;
    scheme_id: string | null;
    label: string | null;
    type: string | null;
    header_name: string | null;
    missing_values?: string[];
    setup_state?: "needs_credentials" | "needs_input";
  }[];
  notes: string[];
  project: { id: string; name: string; client_id: string; client_name: string };
  interval_seconds: number;
};

export type Preset = "basic" | "recommended" | "strict";

/** POST multipart to the API with the session cookie + workspace header (api() only sends JSON). */
export async function uploadImport(file: File, environment?: File | null): Promise<ApiResult<ImportData>> {
  const fd = new FormData();
  fd.append("file", file);
  if (environment) fd.append("environment", environment);
  const headers: Record<string, string> = { Accept: "application/json" };
  const ws = getApiWorkspace();
  if (ws) headers["X-Workspace-Id"] = ws;
  let res: Response;
  try {
    res = await fetch("/api/v1/imports/parse", { method: "POST", body: fd, headers, credentials: "same-origin", cache: "no-store" });
  } catch {
    throw new ApiError(0, "NETWORK_ERROR", "Can't reach the server. Check your connection and try again.");
  }
  let json: { success?: boolean; data?: ImportData; message?: string; error?: { code: string; message: string; details?: unknown } } = {};
  try {
    json = await res.json();
  } catch {
    /* non-JSON (e.g. proxy body limit) */
  }
  if (!res.ok || json.success === false) {
    const err = json.error ?? {
      code: res.status === 413 ? "FILE_TOO_LARGE" : "HTTP_ERROR",
      message: res.status === 413 ? "That file is too large (5 MB maximum)." : `Upload failed (${res.status}).`,
    };
    throw new ApiError(res.status, err.code, err.message, err.details);
  }
  return { data: json.data as ImportData, message: json.message };
}

/** Same merge the server does (import_checks.checks_for), for edited rows. */
export function checksFrom(items: Suggestion[], enabled: Set<string>, latency?: number | null) {
  const out = {
    expected_statuses: [] as number[],
    max_response_ms: null as number | null,
    expected_content_type: null as string | null,
    json_schema: null as Record<string, unknown> | null,
    assertions: [] as { source: "body" | "header"; path: string; operator: string; expected: unknown; enabled: boolean }[],
  };
  for (const it of items) {
    if (!enabled.has(it.id) || it.locked) continue;
    if (it.expected_statuses) out.expected_statuses = it.expected_statuses;
    if (it.max_response_ms != null) out.max_response_ms = latency ?? it.max_response_ms;
    if (it.expected_content_type) out.expected_content_type = it.expected_content_type;
    if (it.json_schema) out.json_schema = it.json_schema;
    if (it.assertion) out.assertions.push({ ...it.assertion, enabled: true });
  }
  return out;
}

export function presetIds(items: Suggestion[], preset: Preset) {
  return new Set(items.filter((i) => i.presets.includes(preset) && !i.locked).map((i) => i.id));
}

export const FORMAT_HELP: { id: string; title: string; how: string; ext: string }[] = [
  { id: "postman", title: "Postman", how: "In Postman: click ••• next to the collection → Export → Collection v2.1.", ext: ".json" },
  { id: "openapi", title: "Swagger / OpenAPI", how: "Ask your developer for the “Swagger” or “OpenAPI” link or file.", ext: ".json .yaml" },
  { id: "har", title: "Chrome DevTools", how: "Open DevTools (F12) → Network → use the site → right-click → Save all as HAR.", ext: ".har" },
  { id: "insomnia", title: "Insomnia", how: "Application menu → Export data → Insomnia v4 (JSON).", ext: ".json" },
  { id: "csv", title: "Spreadsheet", how: "Save your sheet as CSV with a URL column (Name, Method, Expected status are optional).", ext: ".csv" },
  { id: "curl", title: "cURL or a list", how: "Paste commands a developer sent you, or links copied from a doc.", ext: "paste" },
];

/** "group_id" -> "Group ID", "baseUrl" -> "Base URL". */
export function humanizeVar(name: string): string {
  const t = name
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[_\-.]+/g, " ")
    .trim()
    .replace(/\bid\b/gi, "ID")
    .replace(/\burl\b/gi, "URL");
  return t ? t[0].toUpperCase() + t.slice(1) : name;
}
