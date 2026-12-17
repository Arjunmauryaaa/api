import { AlertTriangle, Bell, CheckCircle2, FileText, Mail, Minus, Plus, Webhook, XCircle } from "lucide-react";
import { cn } from "@/lib/cn";

/** Small static UI previews for feature blocks. Sample values only; status uses icon + text. */

function Frame({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-[10px] border border-line bg-surface p-3 text-[12.5px]", className)} aria-hidden>
      {children}
    </div>
  );
}

export function ClientsPreview() {
  const rows = [
    { c: "Northwind Retail", p: "Storefront API", m: 6 },
    { c: "Northwind Retail", p: "Partner webhooks", m: 2 },
    { c: "Kestrel Health", p: "Patient portal API", m: 5 },
  ];
  return (
    <Frame>
      <div className="grid grid-cols-[1fr_1fr_auto] gap-x-3 border-b border-line pb-1.5 text-[11px] font-medium uppercase tracking-wide text-muted">
        <span>Client</span>
        <span>Project</span>
        <span>Monitors</span>
      </div>
      {rows.map((r) => (
        <div key={r.p} className="grid grid-cols-[1fr_1fr_auto] gap-x-3 border-b border-line py-1.5 last:border-0">
          <span className="truncate font-medium text-ink">{r.c}</span>
          <span className="truncate text-muted">{r.p}</span>
          <span className="text-right font-mono text-ink">{r.m}</span>
        </div>
      ))}
    </Frame>
  );
}

export function UptimePreview() {
  // 30 days; index 11 degraded, 22 down (sample).
  const days = Array.from({ length: 30 }, (_, i) => (i === 22 ? "down" : i === 11 ? "degraded" : "ok"));
  return (
    <Frame>
      <div className="flex items-baseline justify-between">
        <span className="font-medium text-ink">GET /v2/orders</span>
        <span className="font-mono text-muted">99.93% · 30 days</span>
      </div>
      <div className="mt-2.5 flex h-7 gap-[3px]">
        {days.map((d, i) => (
          <span
            key={i}
            className={cn(
              "flex-1 rounded-[2px]",
              d === "ok" ? "bg-ok/75" : d === "degraded" ? "bg-warn" : "bg-bad",
            )}
          />
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11.5px] text-muted">
        <span className="inline-flex items-center gap-1">
          <CheckCircle2 className="size-3 text-ok" /> Up
        </span>
        <span className="inline-flex items-center gap-1">
          <AlertTriangle className="size-3 text-warn" /> Slow
        </span>
        <span className="inline-flex items-center gap-1">
          <XCircle className="size-3 text-bad" /> Down 14 min
        </span>
      </div>
    </Frame>
  );
}

export function ValidationPreview() {
  const rows = [
    { ok: true, t: "Status code is 200" },
    { ok: true, t: "Response time < 800 ms (412 ms)" },
    { ok: true, t: "$.data[*].id is integer" },
    { ok: false, t: "$.data[3].total: expected number, got string" },
  ];
  return (
    <Frame>
      <ul className="flex flex-col gap-1.5">
        {rows.map((r) => (
          <li key={r.t} className="flex items-start gap-2">
            {r.ok ? (
              <CheckCircle2 className="mt-px size-3.5 shrink-0 text-ok" />
            ) : (
              <XCircle className="mt-px size-3.5 shrink-0 text-bad" />
            )}
            <span className={cn("font-mono text-[11.5px]", r.ok ? "text-ink" : "text-bad")}>
              <span className="sr-only">{r.ok ? "Passed: " : "Failed: "}</span>
              {r.t}
            </span>
          </li>
        ))}
      </ul>
    </Frame>
  );
}

export function ContractPreview() {
  return (
    <Frame className="font-mono text-[11.5px]">
      <p className="mb-1.5 font-sans text-[12px] font-medium text-ink">Response shape changed · GET /v1/users/:id</p>
      <p className="flex items-center gap-1.5 rounded-[4px] bg-bad-soft px-1.5 py-0.5 text-bad">
        <Minus className="size-3" /> removed $.user.phone (string)
      </p>
      <p className="mt-1 flex items-center gap-1.5 rounded-[4px] bg-warn-soft px-1.5 py-0.5 text-[#a86513]">
        <AlertTriangle className="size-3" /> type $.user.id: integer → string
      </p>
      <p className="mt-1 flex items-center gap-1.5 rounded-[4px] bg-ok-soft px-1.5 py-0.5 text-ok">
        <Plus className="size-3" /> added $.user.locale (string)
      </p>
    </Frame>
  );
}

export function AlertPreview() {
  return (
    <Frame>
      <div className="flex items-start gap-2">
        <span className="grid size-6 shrink-0 place-items-center rounded-[6px] bg-bad-soft text-bad">
          <Bell className="size-3.5" />
        </span>
        <div className="min-w-0">
          <p className="font-medium text-ink">Incident opened: Lumen Finance</p>
          <p className="text-muted">POST /payments/intent failed 3 checks in a row: HTTP 503</p>
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11.5px]">
        <span className="inline-flex items-center gap-1 rounded-[5px] border border-line bg-bg px-1.5 py-px text-muted">
          <Mail className="size-3" /> ops@agency.example
        </span>
        <span className="inline-flex items-center gap-1 rounded-[5px] border border-line bg-bg px-1.5 py-px text-muted">
          <Webhook className="size-3" /> incident.opened
        </span>
      </div>
    </Frame>
  );
}

export function ReportPreview() {
  return (
    <Frame>
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 font-medium text-ink">
          <FileText className="size-3.5 text-muted" /> Kestrel Health · November
        </span>
        <span className="text-[11px] text-muted">Shareable link</span>
      </div>
      <dl className="mt-2.5 grid grid-cols-3 gap-2">
        {[
          ["Uptime", "99.97%"],
          ["Incidents", "1"],
          ["Avg. response", "231 ms"],
        ].map(([k, v]) => (
          <div key={k} className="rounded-[6px] bg-bg px-2 py-1.5">
            <dt className="text-[11px] text-muted">{k}</dt>
            <dd className="font-semibold text-ink">{v}</dd>
          </div>
        ))}
      </dl>
    </Frame>
  );
}

export const FEATURE_BLOCKS = [
  {
    id: "multi-client",
    title: "Multi-client management",
    body: "Organise monitors by client and project, so a single workspace holds every API you look after without mixing them up.",
    Preview: ClientsPreview,
  },
  {
    id: "uptime",
    title: "Uptime monitoring",
    body: "Scheduled HTTP checks with timeouts, retries before alerting and a day-by-day history of availability and response time.",
    Preview: UptimePreview,
  },
  {
    id: "validation",
    title: "Response validation",
    body: "Assert status codes, latency budgets, JSON paths and full JSON Schemas, so a 200 with the wrong body still counts as a failure.",
    Preview: ValidationPreview,
  },
  {
    id: "contract",
    title: "Contract change detection",
    body: "Each response's structure is compared with the last known shape. Removed fields and type changes are flagged before clients notice.",
    Preview: ContractPreview,
  },
  {
    id: "alerts",
    title: "Incident alerts",
    body: "Incidents open after consecutive failures and resolve on recovery. Notify by email or a signed webhook into your own tools.",
    Preview: AlertPreview,
  },
  {
    id: "reports",
    title: "Client reliability reports",
    body: "Monthly uptime, incidents and response times per client, shared as a read-only link you can send with your invoice.",
    Preview: ReportPreview,
  },
] as const;
