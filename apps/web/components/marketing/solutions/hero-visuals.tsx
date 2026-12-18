import { AlertTriangle, Bell, CheckCircle2, FileText, Mail, XCircle } from "lucide-react";
import { cn } from "@/lib/cn";
import { PreviewFrame } from "../section";

/** Persona-specific hero previews for the solution pages. Fixed sample data, labelled as such. */

type S = "operational" | "degraded" | "down";
const ST: Record<S, { label: string; Icon: typeof CheckCircle2; cls: string }> = {
  operational: { label: "Operational", Icon: CheckCircle2, cls: "text-ok" },
  degraded: { label: "Degraded", Icon: AlertTriangle, cls: "text-[#a86513]" },
  down: { label: "Down", Icon: XCircle, cls: "text-bad" },
};

function Status({ s }: { s: S }) {
  const { label, Icon, cls } = ST[s];
  return (
    <span className={cn("inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium", cls)}>
      <Icon className="size-3.5" aria-hidden />
      {label}
    </span>
  );
}

function Row({ title, sub, s }: { title: string; sub: string; s: S }) {
  return (
    <li className="flex items-center justify-between gap-3 px-3 py-2">
      <span className="min-w-0">
        <span className="block truncate text-[12.5px] font-medium text-ink">{title}</span>
        <span className="block truncate font-mono text-[11px] text-muted">{sub}</span>
      </span>
      <Status s={s} />
    </li>
  );
}

export function AgencyVisual() {
  return (
    <PreviewFrame title="Agency workspace · 12 clients">
      <div className="grid grid-cols-3 gap-2">
        {[
          ["Clients", "12"],
          ["Monitors", "64"],
          ["Open incidents", "1"],
        ].map(([k, v]) => (
          <div key={k} className="rounded-[8px] border border-line px-2.5 py-2">
            <p className="text-[11px] text-muted">{k}</p>
            <p className="text-[18px] font-semibold text-ink">{v}</p>
          </div>
        ))}
      </div>
      <ul className="mt-3 divide-y divide-line rounded-[8px] border border-line">
        <Row title="Northwind Retail" sub="8 monitors · 100% this month" s="operational" />
        <Row title="Kestrel Health" sub="6 monitors · 99.97%" s="degraded" />
        <Row title="Orbit Logistics" sub="5 monitors · 100%" s="operational" />
        <Row title="Harbor Travel" sub="4 monitors · 100%" s="operational" />
      </ul>
      <div className="mt-3 flex items-center justify-between rounded-[8px] bg-bg px-3 py-2 text-[12px]">
        <span className="inline-flex items-center gap-1.5 text-ink">
          <FileText className="size-3.5 text-muted" aria-hidden /> November reports ready
        </span>
        <span className="font-medium text-accent">12 links</span>
      </div>
    </PreviewFrame>
  );
}

export function FreelancerVisual() {
  return (
    <PreviewFrame title="Your monitors · 3 clients">
      <div className="rounded-[10px] border border-[#f1cccc] bg-bad-soft p-3">
        <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-bad">
          <Bell className="size-3.5" aria-hidden /> Incident opened · Saturday 07:42
        </p>
        <p className="mt-1 text-[12px] text-ink">Bloom Bakery · GET /api/menu returned HTTP 500 three times in a row.</p>
        <p className="mt-2 inline-flex items-center gap-1 rounded-[5px] border border-line bg-surface px-1.5 py-px text-[11px] text-muted">
          <Mail className="size-3" aria-hidden /> sent to you@dev.example
        </p>
      </div>
      <ul className="mt-3 divide-y divide-line rounded-[8px] border border-line">
        <Row title="Bloom Bakery · menu API" sub="every 5 min · 241 ms" s="down" />
        <Row title="Pixel Studio · booking API" sub="every 5 min · 188 ms" s="operational" />
        <Row title="GreenLeaf · inventory API" sub="every 5 min · 304 ms" s="operational" />
      </ul>
    </PreviewFrame>
  );
}

export function StartupVisual() {
  return (
    <PreviewFrame title="Product + providers">
      <p className="text-[11px] font-semibold uppercase tracking-wide text-muted">Your API</p>
      <ul className="mt-1.5 divide-y divide-line rounded-[8px] border border-line">
        <Row title="POST /v1/auth/login" sub="schema ✓ · 142 ms" s="operational" />
        <Row title="GET /v1/projects" sub="schema changed: $.items[].owner removed" s="degraded" />
      </ul>
      <p className="mt-3 text-[11px] font-semibold uppercase tracking-wide text-muted">Providers you depend on</p>
      <ul className="mt-1.5 divide-y divide-line rounded-[8px] border border-line">
        <Row title="Payments provider" sub="GET /health · 96 ms" s="operational" />
        <Row title="Email provider" sub="GET /status · 2,310 ms" s="degraded" />
      </ul>
    </PreviewFrame>
  );
}

export function ManagerVisual() {
  return (
    <PreviewFrame title="Simple view · plain English">
      <div className="rounded-[10px] border border-[#cde8dc] bg-ok-soft p-3">
        <p className="flex items-center gap-1.5 text-[13px] font-semibold text-ok">
          <CheckCircle2 className="size-4" aria-hidden /> 11 of 12 APIs are working
        </p>
        <p className="mt-0.5 text-[12px] text-muted">Last checked 1 min ago · checks run every 5 minutes</p>
      </div>
      <div className="mt-3 rounded-[10px] border border-[#f1cccc] bg-surface p-3">
        <p className="flex items-center gap-1.5 text-[12.5px] font-semibold text-bad">
          <XCircle className="size-3.5" aria-hidden /> Not working · Booking API for Harbor Travel
        </p>
        <p className="mt-1 text-[12.5px] font-medium text-ink">The API&apos;s login key was rejected.</p>
        <p className="mt-0.5 text-[12px] leading-relaxed text-muted">The key we use may have expired or been changed.</p>
        <p className="mt-2 inline-flex items-center rounded-full border border-line px-2 py-px text-[11px] font-medium text-ink">Whose side: your settings</p>
      </div>
      <div className="mt-3 flex items-center justify-between rounded-[8px] bg-bg px-3 py-2 text-[12px]">
        <span className="inline-flex items-center gap-1.5 text-ink">
          <FileText className="size-3.5 text-muted" aria-hidden /> Harbor Travel · monthly report
        </span>
        <span className="font-medium text-accent">Worked 99.9%</span>
      </div>
    </PreviewFrame>
  );
}

export const HERO_VISUALS = {
  agency: AgencyVisual,
  freelancer: FreelancerVisual,
  startup: StartupVisual,
  manager: ManagerVisual,
} as const;
