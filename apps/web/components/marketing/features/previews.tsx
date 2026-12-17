import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CheckCircle2,
  CircleDot,
  FileText,
  Minus,
  Plus,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { cn } from "@/lib/cn";
import { SITE } from "@/lib/site";
import { PreviewFrame } from "../section";

/** Detailed HTML/CSS previews for /features. All values are fixed sample data and labelled as such. */

type S = "operational" | "degraded" | "down";
const ST: Record<S, { label: string; Icon: typeof CheckCircle2; cls: string }> = {
  operational: { label: "Operational", Icon: CheckCircle2, cls: "bg-ok-soft text-ok" },
  degraded: { label: "Degraded", Icon: AlertTriangle, cls: "bg-warn-soft text-[#a86513]" },
  down: { label: "Down", Icon: XCircle, cls: "bg-bad-soft text-bad" },
};

function Pill({ s }: { s: S }) {
  const { label, Icon, cls } = ST[s];
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium whitespace-nowrap", cls)}>
      <Icon className="size-3.5" aria-hidden />
      {label}
    </span>
  );
}

export function MonitorTablePreview() {
  const rows: { client: string; project: string; monitor: string; method: string; s: S; up: string; ms: string }[] = [
    { client: "Northwind Retail", project: "Storefront API", monitor: "/v2/orders", method: "GET", s: "operational", up: "100%", ms: "182" },
    { client: "Northwind Retail", project: "Storefront API", monitor: "/v2/checkout", method: "POST", s: "operational", up: "99.99%", ms: "264" },
    { client: "Kestrel Health", project: "Patient portal", monitor: "/appointments", method: "GET", s: "degraded", up: "99.97%", ms: "1,240" },
    { client: "Lumen Finance", project: "Payments", monitor: "/payments/intent", method: "POST", s: "down", up: "99.91%", ms: "—" },
    { client: "Harbor Travel", project: "Booking API", monitor: "/search", method: "GET", s: "operational", up: "100%", ms: "311" },
  ];
  return (
    <PreviewFrame title="Monitors · all clients">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-[12px]">
        <span className="rounded-full bg-ink px-2.5 py-0.5 font-medium text-white">All clients</span>
        <span className="rounded-full border border-line px-2.5 py-0.5 text-muted">Northwind Retail</span>
        <span className="rounded-full border border-line px-2.5 py-0.5 text-muted">Kestrel Health</span>
        <span className="hidden rounded-full border border-line px-2.5 py-0.5 text-muted sm:inline">+3</span>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[460px] text-left text-[12px]">
          <thead className="text-[11px] uppercase tracking-wide text-muted">
            <tr className="border-b border-line">
              <th className="py-1.5 pr-2 font-medium">Client</th>
              <th className="py-1.5 pr-3 font-medium">Monitor</th>
              <th className="py-1.5 pr-3 font-medium">Status</th>
              <th className="py-1.5 pr-3 text-right font-medium">Uptime</th>
              <th className="py-1.5 text-right font-medium">p50 ms</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.monitor}>
                <td className="py-2 pr-2">
                  <span className="block font-medium text-ink">{r.client}</span>
                  <span className="block text-[11.5px] text-muted">{r.project}</span>
                </td>
                <td className="py-2 pr-3 font-mono text-[11.5px] text-ink">
                  <span className="mr-1.5 font-semibold text-info">{r.method}</span>
                  {r.monitor}
                </td>
                <td className="py-2 pr-3">
                  <Pill s={r.s} />
                </td>
                <td className="py-2 pr-3 text-right font-mono text-ink">{r.up}</td>
                <td className="py-2 text-right font-mono text-ink">{r.ms}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </PreviewFrame>
  );
}

export function AssertionBuilderPreview() {
  const rules: { field: string; op: string; value: string; result: "pass" | "fail"; note: string }[] = [
    { field: "Status code", op: "equals", value: "200", result: "pass", note: "200 OK" },
    { field: "Response time", op: "less than", value: "800 ms", result: "pass", note: "412 ms" },
    { field: "JSON path $.data", op: "exists", value: "", result: "pass", note: "array, 24 items" },
    { field: "JSON Schema", op: "matches", value: "order-list.schema.json", result: "fail", note: "$.data[3].total: expected number, got string" },
  ];
  return (
    <PreviewFrame title="GET /v2/orders · Assertions">
      <ul className="flex flex-col gap-2">
        {rules.map((r) => (
          <li key={r.field} className="rounded-[8px] border border-line bg-[#fbfbfc] p-2.5">
            <div className="flex flex-wrap items-center gap-1.5 text-[12.5px]">
              <span className="rounded-[6px] border border-line bg-surface px-2 py-0.5 font-medium text-ink">{r.field}</span>
              <span className="rounded-[6px] border border-line bg-surface px-2 py-0.5 text-muted">{r.op}</span>
              {r.value && <span className="rounded-[6px] border border-line bg-surface px-2 py-0.5 font-mono text-[11.5px] text-ink">{r.value}</span>}
              <span
                className={cn(
                  "ml-auto inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium",
                  r.result === "pass" ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad",
                )}
              >
                {r.result === "pass" ? <CheckCircle2 className="size-3.5" aria-hidden /> : <XCircle className="size-3.5" aria-hidden />}
                {r.result === "pass" ? "Passed" : "Failed"}
              </span>
            </div>
            <p className={cn("mt-1.5 font-mono text-[11.5px]", r.result === "pass" ? "text-muted" : "text-bad")}>{r.note}</p>
          </li>
        ))}
      </ul>
      <p className="mt-3 flex items-center gap-1.5 text-[12px] text-muted">
        <Plus className="size-3.5" aria-hidden /> Add assertion
      </p>
    </PreviewFrame>
  );
}

export function BreakingDiffPreview() {
  const lines: { kind: "removed" | "type" | "added" | "same"; path: string; detail: string }[] = [
    { kind: "same", path: "$.user.name", detail: "string" },
    { kind: "removed", path: "$.user.phone", detail: "string, was present in last 214 checks" },
    { kind: "type", path: "$.user.id", detail: "integer → string" },
    { kind: "added", path: "$.user.locale", detail: "string" },
    { kind: "same", path: "$.user.roles[]", detail: "array of string" },
  ];
  const meta = {
    removed: { label: "Removed", Icon: Minus, cls: "bg-bad-soft text-bad", badge: "Breaking" },
    type: { label: "Type changed", Icon: AlertTriangle, cls: "bg-warn-soft text-[#a86513]", badge: "Breaking" },
    added: { label: "Added", Icon: Plus, cls: "bg-ok-soft text-ok", badge: "Safe" },
    same: { label: "Unchanged", Icon: CircleDot, cls: "text-muted", badge: "" },
  };
  return (
    <PreviewFrame title="Response shape changed · GET /v1/users/:id">
      <div className="mb-3 flex flex-wrap items-center gap-2 text-[12px]">
        <span className="inline-flex items-center gap-1 rounded-full bg-bad-soft px-2 py-0.5 font-medium text-bad">
          <XCircle className="size-3.5" aria-hidden /> 2 breaking
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-ok-soft px-2 py-0.5 font-medium text-ok">
          <CheckCircle2 className="size-3.5" aria-hidden /> 1 additive
        </span>
        <span className="text-muted">compared with shape from 16 Dec, 09:12</span>
      </div>
      <ul className="overflow-hidden rounded-[8px] border border-line font-mono text-[11.5px]">
        {lines.map((l) => {
          const m = meta[l.kind];
          return (
            <li key={l.path} className={cn("flex flex-wrap items-center gap-2 border-b border-line px-2.5 py-1.5 last:border-0", l.kind !== "same" && m.cls)}>
              <m.Icon className="size-3.5 shrink-0" aria-hidden />
              <span className="sr-only">{m.label}: </span>
              <span className={cn("font-semibold", l.kind === "same" && "text-ink")}>{l.path}</span>
              <span className={cn(l.kind === "same" ? "text-muted" : "opacity-90")}>{l.detail}</span>
              {m.badge && <span className="ml-auto font-sans text-[11px] font-semibold uppercase tracking-wide">{m.badge}</span>}
            </li>
          );
        })}
      </ul>
    </PreviewFrame>
  );
}

export function IncidentTimelinePreview() {
  const steps: { t: string; title: string; body: string; Icon: typeof Bell; cls: string }[] = [
    { t: "10:24:00", title: "First failed check", body: "HTTP 503 Service Unavailable · 2,104 ms", Icon: XCircle, cls: "text-bad" },
    { t: "10:26:00", title: "Retried, still failing", body: "2 of 3 consecutive failures", Icon: RefreshCw, cls: "text-[#a86513]" },
    { t: "10:28:00", title: "Incident opened", body: "3 consecutive failures · Lumen Finance / Payments", Icon: AlertTriangle, cls: "text-bad" },
    { t: "10:28:02", title: "Team notified", body: "Email to ops@agency.example · webhook incident.opened", Icon: Bell, cls: "text-info" },
    { t: "10:41:00", title: "Resolved", body: "Check passed · 214 ms · downtime 17 min", Icon: CheckCircle2, cls: "text-ok" },
  ];
  return (
    <PreviewFrame title="Incident · POST /payments/intent">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1 rounded-full bg-ok-soft px-2 py-0.5 text-[11.5px] font-medium text-ok">
          <CheckCircle2 className="size-3.5" aria-hidden /> Resolved
        </span>
        <span className="font-mono text-[11.5px] text-muted">Duration 17 min · 17 Dec 2026</span>
      </div>
      <ol className="relative ml-2 border-l border-line pl-5">
        {steps.map((s) => (
          <li key={s.t} className="relative pb-3.5 last:pb-0">
            <span className={cn("absolute -left-[29px] grid size-[18px] place-items-center rounded-full border border-line bg-surface", s.cls)}>
              <s.Icon className="size-3" aria-hidden />
            </span>
            <p className="flex flex-wrap items-baseline gap-x-2 text-[12.5px]">
              <span className="font-mono text-[11.5px] text-muted">{s.t}</span>
              <span className="font-medium text-ink">{s.title}</span>
            </p>
            <p className="text-[12px] text-muted">{s.body}</p>
          </li>
        ))}
      </ol>
    </PreviewFrame>
  );
}

export function ReportThumbnailPreview() {
  const bars = [100, 100, 100, 99.4, 100, 100, 100, 100, 100, 100, 98.8, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 100, 99.9, 100, 100, 100, 100, 100, 100, 100];
  return (
    <PreviewFrame title="Kestrel Health · November 2026 report">
      <div className="mx-auto max-w-[420px] rounded-[6px] border border-line bg-surface p-5 shadow-[0_2px_8px_-2px_rgb(23_26_34/0.12)]">
        <div className="flex items-start justify-between border-b border-line pb-3">
          <div>
            <p className="text-[10.5px] font-semibold uppercase tracking-wide text-muted">Reliability report</p>
            <p className="mt-0.5 text-[15px] font-semibold text-ink">Kestrel Health</p>
            <p className="text-[11.5px] text-muted">1 – 30 November 2026 · 5 monitors</p>
          </div>
          <FileText className="size-5 text-muted" aria-hidden />
        </div>
        <dl className="mt-3 grid grid-cols-3 gap-2">
          {[
            ["Uptime", "99.97%"],
            ["Incidents", "2"],
            ["p50 response", "231 ms"],
          ].map(([k, v]) => (
            <div key={k} className="rounded-[6px] bg-bg px-2 py-1.5">
              <dt className="text-[10.5px] text-muted">{k}</dt>
              <dd className="text-[14px] font-semibold text-ink">{v}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-3 text-[10.5px] font-medium text-muted">Daily availability</p>
        <div className="mt-1 flex h-8 items-end gap-[2px]" aria-hidden>
          {bars.map((b, i) => (
            <span
              key={i}
              className={cn("flex-1 rounded-[1px]", b === 100 ? "bg-ok/70" : b > 99.5 ? "bg-warn" : "bg-bad")}
              style={{ height: `${Math.max(30, (b - 97) * 33)}%` }}
            />
          ))}
        </div>
        <table className="mt-3 w-full text-left text-[11px]">
          <thead className="text-muted">
            <tr className="border-b border-line">
              <th className="py-1 font-medium">Incident</th>
              <th className="py-1 font-medium">Date</th>
              <th className="py-1 text-right font-medium">Duration</th>
            </tr>
          </thead>
          <tbody className="text-ink">
            <tr className="border-b border-line">
              <td className="py-1">GET /appointments slow</td>
              <td className="py-1">4 Nov</td>
              <td className="py-1 text-right font-mono">9 min</td>
            </tr>
            <tr>
              <td className="py-1">POST /login HTTP 502</td>
              <td className="py-1">11 Nov</td>
              <td className="py-1 text-right font-mono">6 min</td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-3 flex items-center justify-center gap-1.5 text-[12px] text-muted">
        Read-only link <ArrowRight className="size-3.5" aria-hidden /> no client account needed
      </p>
    </PreviewFrame>
  );
}

export const WEBHOOK_PAYLOAD = `{
  "version": "2026-12-01",
  "event": "incident.opened",
  "incident_id": "inc_8f2c41",
  "monitor_id": "mon_51ab07",
  "client_id": "cli_2d9e10",
  "project_id": "prj_77c3a2",
  "status": "down",
  "reason": "3 consecutive failures: HTTP 503",
  "timestamp": "2026-12-17T10:30:00Z"
}`;

export function WebhookPreview() {
  return (
    <PreviewFrame title="Webhook delivery · incident.opened">
      <div className="overflow-hidden rounded-[8px] bg-[#141821] font-mono text-[11.5px] leading-[1.65] text-[#e3e7ef]">
        <div className="border-b border-white/10 px-3 py-2 text-[#9aa3b5]">
          <p>
            <span className="text-[#7fd1b9]">POST</span> https://hooks.agency.example/pulse
          </p>
          <p>Content-Type: application/json</p>
          <p className="break-all">
            X-{SITE.name}-Signature: <span className="text-[#f0c27b]">t=1797503400,v1=5d41a1f0c3…e9b2</span>
          </p>
        </div>
        <pre className="overflow-x-auto px-3 py-2.5">
          <code>{WEBHOOK_PAYLOAD}</code>
        </pre>
      </div>
      <p className="mt-3 text-[12px] leading-relaxed text-muted">
        <span className="font-mono text-ink">v1</span> = hex HMAC-SHA256 of <span className="font-mono text-ink">&quot;&lt;t&gt;.&lt;raw body&gt;&quot;</span> with your
        webhook secret. Verify it before trusting the payload.
      </p>
    </PreviewFrame>
  );
}
