"use client";
/**
 * Monitor configuration model + form sections, shared by the "Add monitor" wizard and the
 * monitor Settings tab. Shapes mirror MonitorIn / MonitorPatch in apps/api/app/modules/monitors.py.
 */
import Link from "next/link";
import { ArrowUpRight, Globe, KeyRound, Lock, Plug, Plus, Server, X } from "lucide-react";
import { useId, useState } from "react";
import { z } from "zod";
import { useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtInterval } from "@/lib/format";
import type { Channel, Client, MonitorDetail, Project, Subscription } from "@/lib/types";
import { Field, Input, Select, inputClass } from "@/components/ui/field";
import { Tag } from "@/components/ui/status";
import { SkeletonRows } from "@/components/app/ui";
import { AssertionBuilder, emptyRule, fromAssertion, toAssertion, validateRules, type RuleRow } from "./assertion-builder";
import { INTERVAL_OPTIONS, METHODS, envLabel } from "./common";
import { Toggle } from "./controls";
import { WriteConsent, isWriteMethod } from "./write-guard";
import { JsonSchemaEditor, KVEditor, fromKVRows, parseSchemaText, toKVRows, type KVRow } from "./editors";
import { ProjectFormModal } from "./project-form";

// ------------------------------------------------------------------ model
export type AuthType = "none" | "bearer" | "basic" | "api_key";

export type MonitorConfig = {
  name: string;
  client_id: string;
  project_id: string;
  kind: "api" | "dependency";
  url: string;
  method: string;
  headers: KVRow[];
  query_params: KVRow[];
  body: string;
  body_content_type: string;
  auth: { type: AuthType; token: string; username: string; password: string; header_name: string; api_key: string };
  timeout_ms: number;
  interval_seconds: number;
  expected_statuses: number[];
  expected_content_type: string;
  max_response_ms: string;
  assertions: RuleRow[];
  json_schema: string;
  baseline_enabled: boolean;
  change_policy: "ignore" | "warn" | "fail";
  failure_threshold: number;
  confirm_failures: boolean;
  degraded_creates_incident: boolean;
  notification_channel_ids: string[];
  /** Write methods only: run it on a schedule (explicit); DELETE also needs confirm_delete. */
  allow_writes: boolean;
  confirm_delete: boolean;
};

export type FormCtx = {
  mode: "create" | "edit";
  /** Auth type with a stored secret on the server (edit mode). */
  storedAuthType?: AuthType | null;
  authHint?: string;
  monitorId?: string;
  sub?: Subscription;
};

export function defaultConfig(projectId = "", clientId = ""): MonitorConfig {
  return {
    name: "",
    client_id: clientId,
    project_id: projectId,
    kind: "api",
    url: "",
    method: "GET",
    headers: [],
    query_params: [],
    body: "",
    body_content_type: "application/json",
    auth: { type: "none", token: "", username: "", password: "", header_name: "X-API-Key", api_key: "" },
    timeout_ms: 10000,
    interval_seconds: 300,
    expected_statuses: [],
    expected_content_type: "",
    max_response_ms: "",
    assertions: [],
    json_schema: "",
    baseline_enabled: false,
    change_policy: "warn",
    failure_threshold: 1,
    confirm_failures: true,
    degraded_creates_incident: false,
    notification_channel_ids: [],
    allow_writes: false,
    confirm_delete: false,
  };
}

export function configFromDetail(m: MonitorDetail): MonitorConfig {
  // `header_name` is returned for api_key auth (header names aren't secret); lib/types doesn't declare it yet.
  const auth = m.auth as MonitorDetail["auth"] & { header_name?: string | null };
  const authHeader = (auth.type === "api_key" && auth.header_name) || "X-API-Key";
  return {
    name: m.name,
    client_id: m.client_id,
    project_id: m.project_id,
    kind: m.kind,
    url: m.url,
    method: m.method,
    headers: toKVRows(m.headers),
    query_params: toKVRows(m.query_params),
    body: m.body ?? "",
    body_content_type: m.body_content_type ?? "application/json",
    auth: { type: m.auth.type, token: "", username: "", password: "", header_name: authHeader, api_key: "" },
    timeout_ms: m.timeout_ms,
    interval_seconds: m.interval_seconds,
    expected_statuses: m.expected_statuses ?? [],
    expected_content_type: m.expected_content_type ?? "",
    max_response_ms: m.max_response_ms == null ? "" : String(m.max_response_ms),
    assertions: (m.assertions ?? []).map(fromAssertion),
    json_schema: m.json_schema ? JSON.stringify(m.json_schema, null, 2) : "",
    baseline_enabled: m.baseline_enabled,
    change_policy: m.change_policy,
    failure_threshold: m.failure_threshold,
    confirm_failures: m.confirm_failures ?? true,
    degraded_creates_incident: m.degraded_creates_incident,
    notification_channel_ids: m.notification_channel_ids ?? [],
    allow_writes: !!m.allow_writes,
    confirm_delete: !!m.allow_writes && m.method === "DELETE",
  };
}

const hasBody = (method: string) => method !== "GET" && method !== "HEAD";

function authPayload(a: MonitorConfig["auth"]) {
  switch (a.type) {
    case "bearer":
      return a.token ? { type: a.type, token: a.token } : { type: a.type };
    case "basic":
      return a.password ? { type: a.type, username: a.username, password: a.password } : { type: a.type };
    case "api_key":
      return a.api_key ? { type: a.type, header_name: a.header_name.trim() || "X-API-Key", api_key: a.api_key } : { type: a.type };
    default:
      return { type: "none" as const };
  }
}

export function requestPayload(c: MonitorConfig) {
  return {
    url: c.url.trim(),
    method: c.method,
    headers: fromKVRows(c.headers),
    query_params: fromKVRows(c.query_params),
    body: hasBody(c.method) && c.body.trim() ? c.body : null,
    body_content_type: hasBody(c.method) && c.body.trim() ? c.body_content_type || null : null,
    auth: authPayload(c.auth),
    timeout_ms: c.timeout_ms,
  };
}

export function expectPayload(c: MonitorConfig) {
  return {
    expected_statuses: c.expected_statuses,
    expected_content_type: c.expected_content_type.trim() || null,
    max_response_ms: c.max_response_ms.trim() ? Number(c.max_response_ms) : null,
    json_schema: parseSchemaText(c.json_schema).value,
    assertions: c.assertions.map(toAssertion),
  };
}

/** Full POST /monitors (or PATCH) body. */
export function monitorPayload(c: MonitorConfig) {
  return {
    name: c.name.trim(),
    project_id: c.project_id,
    kind: c.kind,
    ...requestPayload(c),
    interval_seconds: c.interval_seconds,
    ...expectPayload(c),
    baseline_enabled: c.baseline_enabled,
    change_policy: c.change_policy,
    failure_threshold: c.failure_threshold,
    confirm_failures: c.confirm_failures,
    degraded_creates_incident: c.degraded_creates_incident,
    notification_channel_ids: c.notification_channel_ids,
    allow_writes: isWriteMethod(c.method) && c.allow_writes,
    confirm_delete: c.method === "DELETE" && c.allow_writes && c.confirm_delete,
  };
}

export function testPayload(c: MonitorConfig, monitorId?: string) {
  return { ...requestPayload(c), ...expectPayload(c), ...(monitorId ? { monitor_id: monitorId } : {}) };
}

// ------------------------------------------------------------------ validation
export type Section = "basic" | "request" | "schedule" | "expect" | "notify";

const HEADER_NAME = /^[A-Za-z0-9!#$%&'*+.^_`|~-]{1,100}$/;
const SECRET_HEADER = /^(authorization|proxy-authorization|cookie)$/i;
const FORBIDDEN_HEADER = /^(host|content-length|transfer-encoding|connection|upgrade|te|trailer)$/i;

const basicSchema = z.object({
  name: z.string().trim().min(1, "Give the monitor a name.").max(160, "Keep it under 160 characters."),
  project_id: z.string().min(1, "Choose a project."),
  url: z
    .string()
    .trim()
    .min(8, "Enter the full URL, including https://")
    .max(2000, "URL is too long.")
    .refine((v) => {
      try {
        const u = new URL(v);
        return (u.protocol === "http:" || u.protocol === "https:") && !!u.hostname;
      } catch {
        return false;
      }
    }, "Enter a valid http:// or https:// URL."),
});

function issues(r: { success: boolean; error?: z.ZodError }, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  if (r.success || !r.error) return out;
  for (const i of r.error.issues) out[prefix + i.path.join(".")] ??= i.message;
  return out;
}

export function validateSection(s: Section, c: MonitorConfig, ctx: FormCtx): Record<string, string> {
  let e: Record<string, string> = {};
  if (s === "basic") {
    e = issues(basicSchema.safeParse(c));
    if (!c.client_id) e.client_id = "Choose a client.";
  }
  if (s === "request") {
    c.headers.forEach((h, i) => {
      const name = h.name.trim();
      if (!name && !h.value) return;
      if (!name) e[`headers.${i}.name`] = "Header name is required.";
      else if (!HEADER_NAME.test(name)) e[`headers.${i}.name`] = "Invalid header name.";
      else if (FORBIDDEN_HEADER.test(name)) e[`headers.${i}.name`] = `${name} is managed automatically.`;
      else if (SECRET_HEADER.test(name)) e[`headers.${i}.name`] = "Use the Authentication section so it is encrypted.";
      if (/[\r\n]/.test(h.value)) e[`headers.${i}.value`] = "Value can't contain line breaks.";
      if (h.value.length > 4000) e[`headers.${i}.value`] = "Value is too long.";
    });
    c.query_params.forEach((q, i) => {
      if (!q.name.trim() && q.value) e[`query_params.${i}.name`] = "Parameter name is required.";
    });
    if (hasBody(c.method) && c.body.trim()) {
      if (c.body.length > 100_000) e.body = "Body can be at most 100,000 characters.";
      else if (/json/i.test(c.body_content_type)) {
        try {
          JSON.parse(c.body);
        } catch (err) {
          e.body = `Body is not valid JSON: ${(err as Error).message}`;
        }
      }
    }
    if (!Number.isInteger(c.timeout_ms) || c.timeout_ms < 1000 || c.timeout_ms > 30000) e.timeout_ms = "Timeout must be between 1,000 and 30,000 ms.";
    const a = c.auth;
    const keeps = ctx.mode === "edit" && ctx.storedAuthType === a.type;
    if (a.type === "bearer" && !a.token && !keeps) e["auth.token"] = "Enter the bearer token.";
    if (a.type === "basic") {
      if (!a.username.trim() && (!keeps || a.password)) e["auth.username"] = "Enter the username.";
      if (!a.password && !keeps) e["auth.password"] = "Enter the password.";
    }
    if (a.type === "api_key") {
      if (!HEADER_NAME.test(a.header_name.trim() || "X-API-Key")) e["auth.header_name"] = "Invalid header name.";
      if (!a.api_key && !keeps) e["auth.api_key"] = "Enter the API key.";
    }
  }
  if (s === "schedule") {
    const min = ctx.sub?.limits?.min_interval_seconds;
    if (!(INTERVAL_OPTIONS as readonly number[]).includes(c.interval_seconds)) e.interval_seconds = "Choose a check interval.";
    else if (min && c.interval_seconds < min) e.interval_seconds = `Your plan allows checks every ${fmtInterval(min)} or slower.`;
  }
  if (s === "expect") {
    if (c.expected_statuses.some((x) => x < 100 || x > 599)) e.expected_statuses = "Status codes must be between 100 and 599.";
    if (c.expected_statuses.length > 20) e.expected_statuses = "At most 20 status codes.";
    if (c.max_response_ms.trim()) {
      const n = Number(c.max_response_ms);
      if (!Number.isInteger(n) || n < 50 || n > 60000) e.max_response_ms = "Use a whole number between 50 and 60,000 ms.";
    }
    for (const [k, v] of Object.entries(validateRules(c.assertions))) e[`assertions.${k}`] = v;
    const schema = parseSchemaText(c.json_schema);
    if (schema.error) e.json_schema = schema.error;
    else if (schema.value && ctx.sub && !ctx.sub.features?.schema_validation) e.json_schema = "JSON Schema validation isn't included in your plan. Remove the schema or upgrade.";
    if (c.baseline_enabled && ctx.sub && !ctx.sub.features?.response_comparison) e.baseline_enabled = "Change detection isn't included in your plan.";
    if (!Number.isInteger(c.failure_threshold) || c.failure_threshold < 1 || c.failure_threshold > 10) e.failure_threshold = "Use a number from 1 to 10.";
  }
  return e;
}

/** Which section a backend field error belongs to (to jump the wizard back to it). */
export function sectionOfField(key: string): Section {
  const k = key.split(".")[0];
  if (["name", "project_id", "client_id", "url", "kind"].includes(k)) return "basic";
  if (["method", "headers", "query_params", "body", "body_content_type", "auth", "timeout_ms", "allow_writes", "confirm_delete"].includes(k)) return "request";
  if (k === "interval_seconds") return "schedule";
  if (k === "notification_channel_ids") return "notify";
  return "expect";
}

export function sectionOfCode(code: string): Section | null {
  if (["BLOCKED_DESTINATION", "DNS_ERROR", "PROJECT_NOT_FOUND", "NOT_FOUND"].includes(code)) return "basic";
  if (["AUTH_INCOMPLETE", "INVALID_HEADER"].includes(code)) return "request";
  if (code === "INTERVAL_NOT_IN_PLAN") return "schedule";
  if (["INVALID_SCHEMA", "FEATURE_NOT_IN_PLAN"].includes(code)) return "expect";
  if (code === "INVALID_CHANNEL") return "notify";
  return null;
}

export type SectionProps = {
  cfg: MonitorConfig;
  set: (patch: Partial<MonitorConfig>) => void;
  errors: Record<string, string>;
  ctx: FormCtx;
  disabled?: boolean;
};

function sub(errors: Record<string, string>, prefix: string) {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(errors)) if (k.startsWith(prefix + ".")) out[k.slice(prefix.length + 1)] = v;
  return out;
}

export function SectionTitle({ title, description }: { title: string; description?: React.ReactNode }) {
  return (
    <div className="mb-4">
      <h3 className="text-[14.5px] font-semibold text-ink">{title}</h3>
      {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
    </div>
  );
}

function UpgradeHint({ children }: { children: React.ReactNode }) {
  return (
    <p className="mt-1.5 flex flex-wrap items-center gap-1 text-[12.5px] text-muted">
      <Lock className="size-3.5" aria-hidden /> {children}{" "}
      <Link href="/app/billing" className="inline-flex items-center gap-0.5 font-medium text-accent hover:underline">
        Upgrade <ArrowUpRight className="size-3" aria-hidden />
      </Link>
    </p>
  );
}

// ------------------------------------------------------------------ 1. basic
export function BasicSection({ cfg, set, errors, ctx, disabled }: SectionProps) {
  const clients = useApi<Client[]>("/clients", { page_size: 200, sort: "name" });
  const projects = useApi<Project[]>(cfg.client_id ? "/projects" : null, { client_id: cfg.client_id, page_size: 200 });
  const [newProject, setNewProject] = useState(false);
  const project = projects.data?.find((p) => p.id === cfg.project_id);

  return (
    <fieldset disabled={disabled} className="grid gap-4 sm:grid-cols-2">
      <legend className="sr-only">Basic information</legend>
      <Field label="Monitor name" required error={errors.name} className="sm:col-span-2">
        {(p) => <Input {...p} value={cfg.name} onChange={(e) => set({ name: e.target.value })} placeholder="Checkout: create order" />}
      </Field>
      <Field label="Client" required error={errors.client_id ?? (clients.error ? clients.error.message : undefined)}>
        {(p) => (
          <Select {...p} value={cfg.client_id} onChange={(e) => set({ client_id: e.target.value, project_id: "" })} disabled={clients.loading}>
            <option value="">{clients.loading ? "Loading…" : "Select a client"}</option>
            {(clients.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      <div>
        <Field
          label="Project"
          required
          error={errors.project_id ?? (projects.error ? projects.error.message : undefined)}
          hint={cfg.client_id ? undefined : "Choose a client first."}
        >
          {(p) => (
            <Select {...p} value={cfg.project_id} onChange={(e) => set({ project_id: e.target.value })} disabled={!cfg.client_id || projects.loading}>
              <option value="">{projects.loading ? "Loading…" : cfg.client_id && projects.data?.length === 0 ? "No projects for this client" : "Select a project"}</option>
              {(projects.data ?? []).map((pr) => (
                <option key={pr.id} value={pr.id}>
                  {pr.name} · {envLabel(pr.environment)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {cfg.client_id && ctx.mode === "create" && (
          <button type="button" onClick={() => setNewProject(true)} className="mt-1.5 inline-flex items-center gap-1 text-[12.5px] font-medium text-accent hover:underline">
            <Plus className="size-3.5" aria-hidden /> Create project
          </button>
        )}
      </div>
      {project && (
        <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted sm:col-span-2">
          Environment <Tag>{envLabel(project.environment)}</Tag>
          {project.base_url && !cfg.url && (
            <button type="button" className="font-medium text-accent hover:underline" onClick={() => set({ url: project.base_url ?? "" })}>
              Use base URL <span className="font-mono">{project.base_url}</span>
            </button>
          )}
        </div>
      )}
      <Field label="URL" required error={errors.url} hint="The full endpoint URL. Private and internal addresses are blocked." className="sm:col-span-2">
        {(p) => <Input {...p} value={cfg.url} onChange={(e) => set({ url: e.target.value })} placeholder="https://api.example.com/v1/health" inputMode="url" spellCheck={false} className="font-mono text-[13px]" />}
      </Field>
      <div className="sm:col-span-2">
        <p className="mb-1.5 text-[13px] font-medium text-ink" id="kind-label">
          Type
        </p>
        <div role="radiogroup" aria-labelledby="kind-label" className="grid gap-2 sm:grid-cols-2">
          {(
            [
              { v: "api", Icon: Server, t: "Your API", d: "An endpoint you or your client own." },
              { v: "dependency", Icon: Plug, t: "Third-party dependency", d: "Payment, auth, shipping or other external APIs you rely on." },
            ] as const
          ).map((o) => (
            <button
              key={o.v}
              type="button"
              role="radio"
              aria-checked={cfg.kind === o.v}
              onClick={() => set({ kind: o.v })}
              className={cn(
                "flex items-start gap-3 rounded-[9px] border px-3 py-2.5 text-left transition-colors",
                cfg.kind === o.v ? "border-accent bg-accent-soft" : "border-line bg-surface hover:border-line-strong",
              )}
            >
              <o.Icon className={cn("mt-0.5 size-4 shrink-0", cfg.kind === o.v ? "text-accent" : "text-muted")} aria-hidden />
              <span>
                <span className="block text-[13.5px] font-medium text-ink">{o.t}</span>
                <span className="block text-[12.5px] text-muted">{o.d}</span>
              </span>
            </button>
          ))}
        </div>
      </div>
      <ProjectFormModal
        open={newProject}
        onClose={() => setNewProject(false)}
        defaultClientId={cfg.client_id}
        lockClient
        onSaved={(p) => {
          projects.reload();
          set({ project_id: p.id });
        }}
      />
    </fieldset>
  );
}

// ------------------------------------------------------------------ 2. request
const CONTENT_TYPES = ["application/json", "application/x-www-form-urlencoded", "text/plain", "application/xml", "application/graphql"];

export function RequestSection({ cfg, set, errors, ctx, disabled }: SectionProps) {
  const listId = useId();
  const a = cfg.auth;
  const setAuth = (patch: Partial<MonitorConfig["auth"]>) => set({ auth: { ...a, ...patch } });
  const keeps = ctx.mode === "edit" && ctx.storedAuthType === a.type && a.type !== "none";
  const keepHint = keeps ? `Leave empty to keep the stored credential${ctx.authHint ? ` (${ctx.authHint})` : ""}.` : undefined;

  return (
    <fieldset disabled={disabled} className="flex flex-col gap-6">
      <legend className="sr-only">Request</legend>
      <div>
        <p className="mb-1.5 text-[13px] font-medium text-ink" id="method-label">
          Method
        </p>
        <div role="radiogroup" aria-labelledby="method-label" className="inline-flex flex-wrap rounded-[8px] border border-line bg-surface p-0.5">
          {METHODS.map((m) => (
            <button
              key={m}
              type="button"
              role="radio"
              aria-checked={cfg.method === m}
              onClick={() => set(m === cfg.method ? {} : { method: m, allow_writes: false, confirm_delete: false })}
              className={cn("h-7 rounded-[6px] px-2.5 font-mono text-[12px] font-semibold transition-colors", cfg.method === m ? "bg-ink text-white" : "text-muted hover:text-ink")}
            >
              {m}
            </button>
          ))}
        </div>
        {isWriteMethod(cfg.method) && (
          <div className="mt-2.5 max-w-xl">
            <WriteConsent
              method={cfg.method}
              allow={cfg.allow_writes}
              confirmDelete={cfg.confirm_delete}
              onChange={(v) => set({ allow_writes: v.allow, confirm_delete: v.confirmDelete })}
            />
          </div>
        )}
      </div>

      <KVEditor label="Headers" rows={cfg.headers} onChange={(headers) => set({ headers })} errors={sub(errors, "headers")} namePlaceholder="Accept" valuePlaceholder="application/json" addLabel="Add header" />
      <KVEditor label="Query parameters" rows={cfg.query_params} onChange={(query_params) => set({ query_params })} errors={sub(errors, "query_params")} namePlaceholder="limit" valuePlaceholder="10" addLabel="Add parameter" />

      {hasBody(cfg.method) && (
        <div className="grid gap-3">
          <Field label="Content type" error={errors.body_content_type}>
            {(p) => (
              <>
                <Input {...p} list={listId} value={cfg.body_content_type} onChange={(e) => set({ body_content_type: e.target.value })} className="font-mono text-[13px] sm:max-w-sm" />
                <datalist id={listId}>
                  {CONTENT_TYPES.map((t) => (
                    <option key={t} value={t} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <Field label="Request body" error={errors.body} hint="Sent with every check. Don't put secrets here; use Authentication.">
            {(p) => (
              <textarea
                {...p}
                value={cfg.body}
                onChange={(e) => set({ body: e.target.value })}
                rows={6}
                spellCheck={false}
                placeholder='{ "ping": true }'
                className={cn(inputClass, "code-area h-auto py-2")}
              />
            )}
          </Field>
        </div>
      )}

      <div>
        <p className="mb-1.5 flex items-center gap-1.5 text-[13px] font-medium text-ink" id="auth-label">
          <KeyRound className="size-3.5 text-muted" aria-hidden /> Authentication
        </p>
        <div role="radiogroup" aria-labelledby="auth-label" className="inline-flex flex-wrap rounded-[8px] border border-line bg-surface p-0.5">
          {(
            [
              ["none", "None"],
              ["bearer", "Bearer token"],
              ["basic", "Basic auth"],
              ["api_key", "API key"],
            ] as const
          ).map(([v, l]) => (
            <button
              key={v}
              type="button"
              role="radio"
              aria-checked={a.type === v}
              onClick={() => setAuth({ type: v })}
              className={cn("h-7 rounded-[6px] px-2.5 text-[12.5px] font-medium transition-colors", a.type === v ? "bg-ink text-white" : "text-muted hover:text-ink")}
            >
              {l}
            </button>
          ))}
        </div>
        {a.type !== "none" && (
          <div className="mt-3 grid gap-3 rounded-[9px] border border-line bg-bg/60 p-3 sm:grid-cols-2">
            {a.type === "bearer" && (
              <Field label="Token" required={!keeps} error={errors["auth.token"]} hint={keepHint} className="sm:col-span-2">
                {(p) => <Input {...p} type="password" autoComplete="new-password" value={a.token} onChange={(e) => setAuth({ token: e.target.value })} placeholder={keeps ? ctx.authHint : "eyJhbGciOi…"} className="font-mono text-[13px]" />}
              </Field>
            )}
            {a.type === "basic" && (
              <>
                <Field label="Username" required={!keeps} error={errors["auth.username"]}>
                  {(p) => <Input {...p} autoComplete="off" value={a.username} onChange={(e) => setAuth({ username: e.target.value })} placeholder={keeps ? ctx.authHint?.split(" /")[0] : ""} />}
                </Field>
                <Field label="Password" required={!keeps} error={errors["auth.password"]} hint={keepHint}>
                  {(p) => <Input {...p} type="password" autoComplete="new-password" value={a.password} onChange={(e) => setAuth({ password: e.target.value })} />}
                </Field>
              </>
            )}
            {a.type === "api_key" && (
              <>
                <Field label="Header name" error={errors["auth.header_name"]}>
                  {(p) => <Input {...p} value={a.header_name} onChange={(e) => setAuth({ header_name: e.target.value })} placeholder="X-API-Key" className="font-mono text-[13px]" />}
                </Field>
                <Field label="API key" required={!keeps} error={errors["auth.api_key"]} hint={keepHint}>
                  {(p) => <Input {...p} type="password" autoComplete="new-password" value={a.api_key} onChange={(e) => setAuth({ api_key: e.target.value })} className="font-mono text-[13px]" />}
                </Field>
              </>
            )}
            <p className="flex items-start gap-1.5 text-[12.5px] text-muted sm:col-span-2">
              <Lock className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              Credentials are encrypted at rest and are write-only: once saved they are never shown again, only a masked hint.
            </p>
          </div>
        )}
      </div>

      <Field label="Timeout" error={errors.timeout_ms} hint="The check fails if no complete response arrives in time.">
        {(p) => (
          <Select {...p} value={cfg.timeout_ms} onChange={(e) => set({ timeout_ms: Number(e.target.value) })} className="sm:max-w-[200px]">
            {Array.from(new Set([2000, 5000, 10000, 15000, 20000, 30000, cfg.timeout_ms]))
              .sort((x, y) => x - y)
              .map((t) => (
                <option key={t} value={t}>
                  {t / 1000} seconds
                </option>
              ))}
          </Select>
        )}
      </Field>
    </fieldset>
  );
}

// ------------------------------------------------------------------ 3. schedule
export function ScheduleSection({ cfg, set, errors, ctx, disabled }: SectionProps) {
  const min = ctx.sub?.limits?.min_interval_seconds;
  const anyLocked = !!min && INTERVAL_OPTIONS.some((s) => s < min);
  return (
    <fieldset disabled={disabled}>
      <legend className="mb-1.5 text-[13px] font-medium text-ink">Check every</legend>
      <div role="radiogroup" aria-label="Check interval" className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {INTERVAL_OPTIONS.map((s) => {
          const locked = !!min && s < min;
          return (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={cfg.interval_seconds === s}
              disabled={locked}
              title={locked ? "Not available on your plan" : undefined}
              onClick={() => set({ interval_seconds: s })}
              className={cn(
                "flex h-12 flex-col items-center justify-center rounded-[9px] border text-[13.5px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50",
                cfg.interval_seconds === s ? "border-accent bg-accent-soft text-ink" : "border-line bg-surface text-ink hover:border-line-strong",
              )}
            >
              <span className="font-mono tabular-nums">{fmtInterval(s)}</span>
              {locked && <Lock className="mt-0.5 size-3 text-muted" aria-label="Locked" />}
            </button>
          );
        })}
      </div>
      {errors.interval_seconds && (
        <p className="mt-1.5 text-[12px] text-bad" role="alert">
          {errors.interval_seconds}
        </p>
      )}
      {anyLocked && min && <UpgradeHint>Your plan checks at most every {fmtInterval(min)}.</UpgradeHint>}
      <p className="mt-3 text-[12.5px] text-muted">
        {Math.round(86400 / cfg.interval_seconds).toLocaleString()} checks per day. Checks run from one region; the first check runs right after you save.
      </p>
    </fieldset>
  );
}

// ------------------------------------------------------------------ 4. expectations
function StatusChips({ value, onChange, error }: { value: number[]; onChange: (v: number[]) => void; error?: string }) {
  const id = useId();
  const [text, setText] = useState("");
  const [local, setLocal] = useState<string | null>(null);
  const add = (raw: string) => {
    const parts = raw.split(/[\s,]+/).filter(Boolean);
    const next = [...value];
    for (const p of parts) {
      const n = Number(p);
      if (!Number.isInteger(n) || n < 100 || n > 599) {
        setLocal(`"${p}" is not a valid status code.`);
        return;
      }
      if (!next.includes(n)) next.push(n);
    }
    setLocal(null);
    onChange(next.sort((a, b) => a - b));
    setText("");
  };
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-medium text-ink">
        Expected status codes
      </label>
      <div className={cn(inputClass, "flex h-auto min-h-9 flex-wrap items-center gap-1.5 py-1.5", (error || local) && "border-bad")}>
        {value.map((c) => (
          <span key={c} className="inline-flex items-center gap-1 rounded-[5px] bg-bg px-1.5 py-0.5 font-mono text-[12px] text-ink ring-1 ring-line">
            {c}
            <button type="button" onClick={() => onChange(value.filter((x) => x !== c))} aria-label={`Remove ${c}`} className="text-muted hover:text-ink">
              <X className="size-3" />
            </button>
          </span>
        ))}
        <input
          id={id}
          value={text}
          inputMode="numeric"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if ((e.key === "Enter" || e.key === "," || e.key === " ") && text.trim()) {
              e.preventDefault();
              add(text);
            } else if (e.key === "Backspace" && !text && value.length) onChange(value.slice(0, -1));
          }}
          onBlur={() => text.trim() && add(text)}
          placeholder={value.length ? "" : "Any 2xx"}
          aria-describedby={`${id}-h`}
          className="min-w-[80px] flex-1 bg-transparent font-mono text-[13px] outline-none"
        />
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {[200, 201, 204, 301, 302, 404].filter((c) => !value.includes(c)).map((c) => (
          <button key={c} type="button" onClick={() => onChange([...value, c].sort((a, b) => a - b))} className="rounded-[5px] border border-dashed border-line px-1.5 py-px font-mono text-[11.5px] text-muted hover:border-line-strong hover:text-ink">
            + {c}
          </button>
        ))}
      </div>
      <p id={`${id}-h`} className={cn("text-[12px]", error || local ? "text-bad" : "text-muted")}>
        {error ?? local ?? "Press Enter to add. Leave empty to accept any 2xx status."}
      </p>
    </div>
  );
}

export function ExpectSection({ cfg, set, errors, ctx, disabled, showSchema = true }: SectionProps & { showSchema?: boolean }) {
  const schemaOn = ctx.sub ? !!ctx.sub.features?.schema_validation : true;
  const compareOn = ctx.sub ? !!ctx.sub.features?.response_comparison : true;
  const [advanced, setAdvanced] = useState(!!cfg.json_schema.trim());
  return (
    <fieldset disabled={disabled} className="flex flex-col gap-6">
      <legend className="sr-only">Expected response</legend>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <StatusChips value={cfg.expected_statuses} onChange={(expected_statuses) => set({ expected_statuses })} error={errors.expected_statuses} />
        </div>
        <Field label="Content type" error={errors.expected_content_type} hint="Optional, e.g. application/json">
          {(p) => <Input {...p} value={cfg.expected_content_type} onChange={(e) => set({ expected_content_type: e.target.value })} placeholder="application/json" className="font-mono text-[13px]" />}
        </Field>
        <Field label="Max response time (ms)" error={errors.max_response_ms} hint="Slower responses mark the check as degraded.">
          {(p) => <Input {...p} inputMode="numeric" value={cfg.max_response_ms} onChange={(e) => set({ max_response_ms: e.target.value.replace(/[^\d]/g, "") })} placeholder="e.g. 800" className="font-mono text-[13px]" />}
        </Field>
      </div>

      <div>
        <SectionTitle title="Validation rules" description={<>Check fields in the JSON body or headers. Paths use dot syntax, e.g. <code className="font-mono text-[12px] text-ink">data.items[0].id</code>.</>} />
        <AssertionBuilder rows={cfg.assertions} onChange={(assertions) => set({ assertions })} errors={sub(errors, "assertions")} disabled={disabled} />
        {cfg.assertions.length === 0 && (
          <button type="button" className="ml-2 text-[12.5px] font-medium text-accent hover:underline" onClick={() => set({ assertions: [{ ...emptyRule(), path: "", operator: "type", text: "object" }] })}>
            Start with “body is an object”
          </button>
        )}
      </div>

      {showSchema && (
        <div>
          <button type="button" aria-expanded={advanced} onClick={() => setAdvanced((x) => !x)} className="text-[13px] font-medium text-ink hover:text-accent">
            {advanced ? "▾" : "▸"} Advanced: JSON Schema
          </button>
          {advanced && (
            <div className="mt-3">
              <JsonSchemaEditor
                value={cfg.json_schema}
                onChange={(json_schema) => set({ json_schema })}
                error={errors.json_schema}
                disabled={disabled || (!schemaOn && !cfg.json_schema.trim())}
              />
              {!schemaOn && <UpgradeHint>JSON Schema validation isn&apos;t included in your plan.</UpgradeHint>}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-col gap-4 border-t border-line pt-5">
        <SectionTitle title="Change detection & alerting" />
        <div>
          <Toggle
            checked={cfg.baseline_enabled}
            onChange={(baseline_enabled) => set({ baseline_enabled })}
            disabled={disabled || (!compareOn && !cfg.baseline_enabled)}
            label="Detect response structure changes"
            description="Compares each JSON response's structure (fields and types) with an approved baseline. You approve the baseline on the monitor page after the first successful check."
          />
          {errors.baseline_enabled && <p className="mt-1 text-[12px] text-bad">{errors.baseline_enabled}</p>}
          {!compareOn && <UpgradeHint>Response comparison isn&apos;t included in your plan.</UpgradeHint>}
          {cfg.baseline_enabled && (
            <div className="mt-3 pl-12">
              <p className="mb-1.5 text-[13px] font-medium text-ink" id="policy-label">
                When the structure changes
              </p>
              <div role="radiogroup" aria-labelledby="policy-label" className="grid gap-2 sm:grid-cols-3">
                {(
                  [
                    ["ignore", "Ignore", "Record changes in history only."],
                    ["warn", "Warn", "Mark the check degraded on breaking changes."],
                    ["fail", "Fail", "Mark the check down on breaking changes."],
                  ] as const
                ).map(([v, t, d]) => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={cfg.change_policy === v}
                    onClick={() => set({ change_policy: v })}
                    className={cn("rounded-[9px] border px-3 py-2 text-left transition-colors", cfg.change_policy === v ? "border-accent bg-accent-soft" : "border-line hover:border-line-strong")}
                  >
                    <span className="block text-[13px] font-medium text-ink">{t}</span>
                    <span className="block text-[12px] text-muted">{d}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
        <Toggle
          checked={cfg.confirm_failures}
          onChange={(confirm_failures) => set({ confirm_failures })}
          label="Confirm failures before alerting"
          description="When a check fails, Pulseboard checks again (from another check location if one is running, otherwise after a short wait) before anyone is alerted. One-off blips are marked flaky instead of opening an incident."
        />
        <Field
          label="Alert after N failed checks in a row"
          error={errors.failure_threshold}
          hint={cfg.confirm_failures ? "With confirmation on, the first failure is always re-checked, so 1 means “one confirmed failure”." : "Consecutive failed checks needed to open an incident."}
        >
          {(p) => (
            <Select {...p} value={cfg.failure_threshold} onChange={(e) => set({ failure_threshold: Number(e.target.value) })} className="sm:max-w-[200px]">
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? "failure" : "consecutive failures"}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Toggle
          checked={cfg.degraded_creates_incident}
          onChange={(degraded_creates_incident) => set({ degraded_creates_incident })}
          label="Open incidents for degraded checks"
          description="By default only down checks open incidents. Turn on to also alert on slow responses or failed rules that only degrade."
        />
      </div>
    </fieldset>
  );
}

// ------------------------------------------------------------------ 5. notifications
export function NotifySection({ cfg, set, disabled }: SectionProps) {
  const channels = useApi<Channel[]>("/notification-channels");
  const toggle = (id: string) =>
    set({ notification_channel_ids: cfg.notification_channel_ids.includes(id) ? cfg.notification_channel_ids.filter((x) => x !== id) : [...cfg.notification_channel_ids, id] });
  return (
    <fieldset disabled={disabled}>
      <legend className="mb-1 text-[13px] font-medium text-ink">Notify these channels</legend>
      <p className="mb-3 text-[12.5px] text-muted">
        Leave all unchecked to use your workspace default channels. Manage channels in{" "}
        <Link href="/app/integrations" className="font-medium text-accent hover:underline">
          Integrations
        </Link>
        .
      </p>
      {channels.error ? (
        <p className="text-[13px] text-bad" role="alert">
          {channels.error.message}{" "}
          <button type="button" className="font-medium underline" onClick={channels.reload}>
            Retry
          </button>
        </p>
      ) : channels.loading && !channels.data ? (
        <SkeletonRows rows={2} cols={2} />
      ) : !channels.data?.length ? (
        <p className="rounded-[8px] border border-dashed border-line px-3 py-4 text-center text-[13px] text-muted">
          No notification channels yet.{" "}
          <Link href="/app/integrations" className="font-medium text-accent hover:underline">
            Add one
          </Link>
        </p>
      ) : (
        <ul className="divide-y divide-line rounded-[9px] border border-line">
          {channels.data.map((c) => (
            <li key={c.id}>
              <label className={cn("flex cursor-pointer items-center gap-3 px-3 py-2.5", !c.enabled && "opacity-60")}>
                <input type="checkbox" checked={cfg.notification_channel_ids.includes(c.id)} onChange={() => toggle(c.id)} className="size-4 accent-[#3859d6]" />
                <Globe className="size-4 text-muted" aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-medium text-ink">
                    {c.name} {c.is_default && <Tag className="ml-1">Default</Tag>} {!c.enabled && <Tag className="ml-1">Disabled</Tag>}
                  </span>
                  <span className="block truncate text-[12px] text-muted">
                    {c.kind === "email" ? c.recipients.join(", ") : <span className="font-mono">{c.url}</span>}
                    {c.client_name ? ` · ${c.client_name}` : ""}
                  </span>
                </span>
                <Tag>{c.kind === "email" ? "Email" : "Webhook"}</Tag>
              </label>
            </li>
          ))}
        </ul>
      )}
    </fieldset>
  );
}

export { hasBody };
