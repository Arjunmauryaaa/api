"use client";
import { ByViewMode } from "@/components/app/view-mode";
import { SimpleHome } from "@/components/app/simple/home";
import Link from "next/link";
import { useState } from "react";
import { Activity, ArrowRight, Building2, CheckCircle2, FolderKanban, Plus, ShieldAlert, Siren, UserPlus, XCircle } from "lucide-react";
import { useApi } from "@/lib/api";
import { fmtDateTime, fmtMs, fmtPct, timeAgo } from "@/lib/format";
import { useSession } from "@/components/app/session";
import { Card, EmptyState, ErrorState, PageHeader, RangePicker, SkeletonBlock, Stat, StatRow, type RangeValue } from "@/components/app/ui";
import { ButtonLink } from "@/components/ui/button";
import { greeting, type ActivityItem, type OverviewData } from "@/components/app/monitoring/common";
import { ChartSkeleton, IncidentsChart, LatencyChart, OutcomesChart, StatusDistribution } from "@/components/app/monitoring/charts";
import { HealthBadge } from "@/components/app/monitoring/controls";
import { ApiNetwork } from "@/components/motion/api-network";
import { Stagger, StaggerItem } from "@/components/motion/page-transition";
import { PortfolioHealthStrip } from "@/components/app/analytics/portfolio-strip";
import { NeedsCredentialsNotice } from "@/components/app/import/needs-credentials";

function DetailedOverviewPage() {
  const { user, can } = useSession();
  const [range, setRange] = useState<RangeValue>("24h");
  const { data, error, loading, reload } = useApi<OverviewData>("/overview", { range }, { refreshMs: 30000 });
  const [now] = useState(() => new Date());

  return (
    <div>
      <PageHeader
        title={`${greeting(now)}, ${user.first_name || user.full_name.split(" ")[0] || "there"}`}
        eyebrow={
          <span className="inline-flex items-center gap-1.5 rounded-full border border-ok/20 bg-ok-soft px-2 py-0.5 text-[11.5px] font-medium text-ok">
            <span className="dot-ping size-1.5 rounded-full bg-ok text-ok" aria-hidden /> Live · refreshes every 30s
          </span>
        }
        description="Here is the reliability overview of your agency."
        actions={<RangePicker value={range} onChange={setRange} />}
      />

      {error && !data ? (
        <Card>
          <ErrorState error={error} onRetry={reload} />
        </Card>
      ) : !data ? (
        <OverviewSkeleton />
      ) : data.counts.monitors === 0 ? (
        <FirstRun clients={data.counts.clients} projects={data.counts.projects} canManage={can("manage")} />
      ) : (
        <div className={loading ? "opacity-70 transition-opacity" : "transition-opacity"} aria-busy={loading}>
          <div className="mb-5 empty:hidden">
            <NeedsCredentialsNotice />
          </div>
          <StatRow>
            <Stat label="Clients" value={data.counts.clients} />
            <Stat label="Projects" value={data.counts.projects} />
            <Stat label="Monitors" value={data.counts.active_monitors} sub={`${data.counts.monitors} total · ${data.counts.paused} paused`} />
            <Stat label="Operational" value={data.counts.operational} tone={data.counts.operational > 0 ? "ok" : undefined} sub={data.counts.degraded ? `${data.counts.degraded} degraded` : undefined} />
            <Stat label="Failing" value={data.counts.failing} tone={data.counts.failing > 0 ? "bad" : undefined} />
            <Stat label="Active incidents" value={data.counts.active_incidents} tone={data.counts.active_incidents > 0 ? "bad" : undefined} />
            <Stat label="Overall uptime" value={fmtPct(data.uptime_pct)} sub={`${data.total_checks.toLocaleString()} checks`} />
            <Stat label="Avg latency" value={fmtMs(data.avg_latency_ms)} sub={data.p95_latency_ms != null ? `p95 ${fmtMs(data.p95_latency_ms)}` : undefined} />
          </StatRow>

          <PortfolioHealthStrip />

          <Stagger className="mt-5 flex flex-col gap-5" delay={0.12} step={0.07}>
            <StaggerItem className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
              <ApiNetwork />
              <ClientsCard clients={data.clients} total={data.counts.clients} />
            </StaggerItem>
            <StaggerItem className="grid gap-5 lg:grid-cols-2">
              <LatencyChart series={data.series} bucket={data.bucket} />
              <OutcomesChart series={data.series} bucket={data.bucket} title="Uptime & check outcomes" />
            </StaggerItem>
            <StaggerItem className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.2fr)]">
              <IncidentsChart data={data.incident_series} bucket={data.bucket} />
              <StatusDistribution dist={data.status_distribution} />
              <ActivityCard items={data.activity} />
            </StaggerItem>
          </Stagger>
          <p className="mt-3 text-right text-[12px] text-muted">
            {fmtDateTime(data.range_start)} – {fmtDateTime(data.range_end)} · refreshes every 30 seconds
          </p>
        </div>
      )}
    </div>
  );
}

function OverviewSkeleton() {
  return (
    <div aria-busy aria-label="Loading overview">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(150px,1fr))]">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="surface-elevated rounded-[12px] border border-line px-4 py-3.5">
            <SkeletonBlock className="h-3 w-16" />
            <SkeletonBlock className="mt-2.5 h-6 w-14" />
          </div>
        ))}
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <ChartSkeleton title="response time" />
        <ChartSkeleton title="check outcomes" />
      </div>
      <div className="mt-5 grid gap-5 lg:grid-cols-3">
        <ChartSkeleton height={180} />
        <ChartSkeleton height={180} />
        <ChartSkeleton height={180} />
      </div>
    </div>
  );
}

function ClientsCard({ clients, total }: { clients: OverviewData["clients"]; total: number }) {
  return (
    <Card
      lift
      className="h-full"
      title="Client status"
      pad={false}
      action={
        <Link href="/app/clients" className="text-[12.5px] font-medium text-accent hover:underline">
          All clients
        </Link>
      }
    >
      {clients.length === 0 ? (
        <EmptyState icon={Building2} title="No active clients" />
      ) : (
        <ul className="divide-y divide-line">
          {clients.map((c) => (
            <li key={c.id}>
              <Link href={`/app/clients/${c.id}`} className="row-hover group flex items-center justify-between gap-3 px-4 py-2.5">
                <span className="flex min-w-0 items-center gap-3">
                  <span className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-gradient-to-br from-accent-soft to-[#e6f6f2] text-[12px] font-semibold text-accent ring-1 ring-line transition-transform group-hover:scale-105">
                    {c.name.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="min-w-0">
                  <span className="block truncate text-[13.5px] font-medium text-ink">{c.name}</span>
                  <span className="text-[12px] text-muted">
                    {c.monitors} monitor{c.monitors === 1 ? "" : "s"}
                  </span>
                  </span>
                </span>
                <HealthBadge health={c.health} />
              </Link>
            </li>
          ))}
          {total > clients.length && (
            <li className="px-4 py-2 text-[12px] text-muted">
              Showing {clients.length} of {total}.{" "}
              <Link href="/app/clients" className="font-medium text-accent hover:underline">
                View all
              </Link>
            </li>
          )}
        </ul>
      )}
    </Card>
  );
}

const ACTIVITY_ICON: Record<string, { Icon: typeof Activity; cls: string; label: string }> = {
  incident_opened: { Icon: Siren, cls: "text-bad", label: "Incident opened" },
  incident_acknowledged: { Icon: ShieldAlert, cls: "text-[#a86513]", label: "Acknowledged" },
  monitor_recovered: { Icon: CheckCircle2, cls: "text-ok", label: "Recovered" },
  validation_failed: { Icon: XCircle, cls: "text-bad", label: "Validation failed" },
  client_created: { Icon: Building2, cls: "text-muted", label: "Client added" },
  project_created: { Icon: FolderKanban, cls: "text-muted", label: "Project added" },
  monitor_created: { Icon: Activity, cls: "text-muted", label: "Monitor added" },
  member_joined: { Icon: UserPlus, cls: "text-muted", label: "Member joined" },
  monitor_baseline_approved: { Icon: CheckCircle2, cls: "text-info", label: "Baseline approved" },
};

function ActivityCard({ items }: { items: ActivityItem[] }) {
  return (
    <Card title="Recent activity" pad={false} className="h-full">
      {items.length === 0 ? (
        <EmptyState icon={Activity} title="No activity yet" description="Incidents, recoveries, validation failures and changes will appear here." />
      ) : (
        <ul className="max-h-[360px] divide-y divide-line overflow-y-auto">
          {items.map((a, i) => {
            const meta = ACTIVITY_ICON[a.kind] ?? { Icon: Activity, cls: "text-muted", label: a.kind.replace(/_/g, " ") };
            const body = (
              <>
                <meta.Icon className={`mt-0.5 size-4 shrink-0 ${meta.cls}`} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] text-ink">{a.message}</span>
                  <span className="text-[12px] text-muted">{meta.label}</span>
                </span>
                <time dateTime={a.at} title={fmtDateTime(a.at)} className="shrink-0 whitespace-nowrap text-[12px] text-muted">
                  {timeAgo(a.at)}
                </time>
              </>
            );
            return (
              <li key={`${a.at}-${i}`}>
                {a.link ? (
                  <Link href={a.link} className="row-hover flex items-start gap-3 px-4 py-2.5">
                    {body}
                  </Link>
                ) : (
                  <div className="flex items-start gap-3 px-4 py-2.5">{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function FirstRun({ clients, projects, canManage }: { clients: number; projects: number; canManage: boolean }) {
  const steps = [
    { done: clients > 0, title: "Add a client", desc: "The customer you run APIs for.", href: "/app/clients", cta: "Add client" },
    { done: projects > 0, title: "Add a project", desc: "An application or environment for that client.", href: "/app/projects", cta: "Add project" },
    { done: false, title: "Add a monitor", desc: "An endpoint checked on a schedule, with response validation.", href: "/app/monitors/new", cta: "Add monitor" },
  ];
  const next = steps.findIndex((s) => !s.done);
  return (
    <Card pad={false} emphasis="accent">
      <div className="border-b border-line px-5 py-4">
        <h2 className="text-[15px] font-semibold text-ink">Set up monitoring in three steps</h2>
        <p className="mt-0.5 text-[13px] text-muted">There are no monitors yet, so there&apos;s nothing to report. Start here.</p>
      </div>
      <ol className="divide-y divide-line">
        {steps.map((s, i) => (
          <li key={s.title} className="flex flex-wrap items-center gap-4 px-5 py-4">
            <span
              className={`grid size-7 shrink-0 place-items-center rounded-full border text-[12.5px] font-semibold ${s.done ? "border-ok bg-ok-soft text-ok" : i === next ? "border-accent text-accent" : "border-line text-muted"}`}
              aria-hidden
            >
              {s.done ? <CheckCircle2 className="size-4" /> : i + 1}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[14px] font-medium text-ink">
                {s.title} {s.done && <span className="sr-only">(done)</span>}
              </p>
              <p className="text-[13px] text-muted">{s.desc}</p>
            </div>
            {canManage && !s.done && (
              <ButtonLink href={s.href} variant={i === next ? "primary" : "secondary"} size="sm">
                {i === next ? <Plus className="size-3.5" /> : null}
                {s.cta}
                {i !== next && <ArrowRight className="size-3.5" />}
              </ButtonLink>
            )}
          </li>
        ))}
      </ol>
      {!canManage && <p className="border-t border-line px-5 py-3 text-[12.5px] text-muted">Ask a workspace admin to add clients, projects and monitors.</p>}
    </Card>
  );
}

/** Simple mode (plain-English) by default; the full technical page in Detailed mode. */
export default function OverviewPage() {
  return <ByViewMode simple={<SimpleHome />} detailed={<DetailedOverviewPage />} />;
}
