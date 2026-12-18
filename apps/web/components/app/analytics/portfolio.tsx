"use client";
/** /app/analytics: portfolio command center across every client. */
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { Activity, AlertOctagon, Building2, CheckCheck, Flame, Gauge, GitPullRequestArrow, Siren, Timer, Trophy, Wrench, Zap } from "lucide-react";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import type { Client, PortfolioAnalytics, Project } from "@/lib/types";
import { ErrorState, PageHeader, RangePicker, type RangeValue } from "@/components/app/ui";
import { FilterSelect } from "@/components/app/ops/shared";
import { Stagger, StaggerItem } from "@/components/motion/page-transition";
import { ChartCard, GradeBadge, KpiTile, RefreshVeil, RollupHint, SERIES, STATUS, compact, dur, ms, num, pct, uptimeTone } from "./kit";
import { TrendPanes } from "./charts";
import { DashSkeleton, ErrorDonut, IncidentFeed, Leaderboard, StatusDonut, TopList } from "./sections";

export function PortfolioAnalyticsView() {
  const [range, setRange] = useState<RangeValue>("7d");
  const [clientId, setClientId] = useState("");
  const [projectId, setProjectId] = useState("");
  const q = useApi<PortfolioAnalytics>("/analytics/portfolio", { range, client_id: clientId || undefined, project_id: projectId || undefined });
  const clients = useApi<Client[]>("/clients", { page_size: 200 });
  const projects = useApi<Project[]>(clientId ? "/projects" : null, { client_id: clientId, page_size: 200 });
  const d = q.data;

  return (
    <div>
      <RefreshVeil on={q.loading && !!d} />
      <PageHeader
        eyebrow={
          <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/20 bg-accent-soft px-2 py-0.5 text-[11.5px] font-medium text-accent">
            <Gauge className="size-3" aria-hidden /> Command center
          </span>
        }
        title="Analytics"
        description="Every client, endpoint and incident: health grades, SLA, latency percentiles and trends against the previous period."
        actions={<RangePicker value={range} onChange={setRange} options={["24h", "7d", "30d", "90d"]} />}
      />

      <div className="surface-elevated mb-5 flex flex-wrap items-end gap-3 rounded-[14px] border border-line/90 px-4 py-3">
        <FilterSelect label="Client" value={clientId} onChange={(v) => { setClientId(v); setProjectId(""); }}>
          <option value="">All clients</option>
          {(clients.data ?? []).map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </FilterSelect>
        <FilterSelect label="Project" value={projectId} onChange={setProjectId} className={clientId ? "" : "opacity-60"}>
          <option value="">{clientId ? "All projects" : "Choose a client first"}</option>
          {(projects.data ?? []).map((p) => (
            <option key={p.id} value={p.id}>{p.name}</option>
          ))}
        </FilterSelect>
        {d && (
          <p className="ml-auto text-[12px] text-muted">
            {fmtDateTime(d.from)} – {fmtDateTime(d.to)}
            {d.previous_period && <span className="hidden sm:inline"> · compared with the previous {range}</span>}{" "}
            <RollupHint source={d.data_source} />
          </p>
        )}
      </div>

      {q.error && !d ? (
        <section className="surface-elevated rounded-[14px] border border-line">
          <ErrorState error={q.error} onRetry={q.reload} />
        </section>
      ) : !d ? (
        <DashSkeleton />
      ) : (
        <div className={q.loading ? "opacity-75 transition-opacity" : "transition-opacity"} aria-busy={q.loading}>
          <PortfolioBody d={d} range={range} />
        </div>
      )}
    </div>
  );
}

function PortfolioBody({ d, range }: { d: PortfolioAnalytics; range: string }) {
  const reduce = useReducedMotion();
  const k = d.kpis ?? {};
  const s = d.series ?? [];
  const up = k.uptime_pct?.current;
  const bs = d.monitors_by_status ?? {};
  const tiles = [
    { label: "Uptime", icon: Activity, value: pct(up, 3), kpi: k.uptime_pct, good: "up" as const, mode: "abs" as const, unit: " pp", spark: s.map((p) => p.uptime_pct), color: SERIES[2], tone: uptimeTone(up) },
    { label: "p95 latency", icon: Timer, value: ms(k.p95_latency_ms?.current), kpi: k.p95_latency_ms, good: "down" as const, spark: s.map((p) => p.p95), color: SERIES[0], sub: `p50 ${ms(k.p50_latency_ms?.current)}` },
    { label: "Apdex", icon: Gauge, value: k.apdex?.current != null ? k.apdex.current.toFixed(3) : "—", kpi: k.apdex, good: "up" as const, sub: "user satisfaction" },
    { label: "Checks", icon: CheckCheck, value: compact(k.checks?.current), kpi: k.checks, good: "up" as const, spark: s.map((p) => p.checks), color: SERIES[5] },
    { label: "Failed checks", icon: AlertOctagon, value: num(k.failed_checks?.current), kpi: k.failed_checks, good: "down" as const, spark: s.map((p) => p.failures), color: STATUS.bad, tone: (k.failed_checks?.current ?? 0) > 0 ? ("bad" as const) : undefined },
    { label: "Incidents", icon: Siren, value: num(k.incidents_opened?.current), kpi: k.incidents_opened, good: "down" as const, sub: k.active_incidents?.current ? `${k.active_incidents.current} active now` : "none active" },
    { label: "MTTR", icon: Wrench, value: dur(k.mttr_seconds?.current), kpi: k.mttr_seconds, good: "down" as const, sub: `MTTA ${dur(k.mtta_seconds?.current)}` },
    { label: "Breaking changes", icon: GitPullRequestArrow, value: num(k.breaking_changes?.current), kpi: k.breaking_changes, good: "down" as const, sub: `${num(k.warning_changes?.current)} warnings`, tone: (k.breaking_changes?.current ?? 0) > 0 ? ("warn" as const) : undefined },
  ];
  const best = [...(d.clients ?? [])].filter((c) => c.health_score != null).sort((a, b) => (b.health_score ?? 0) - (a.health_score ?? 0));

  return (
    <div className="flex flex-col gap-5">
      {/* Hero band */}
      <motion.div
        initial="hidden"
        animate="show"
        variants={{ hidden: {}, show: { transition: { staggerChildren: reduce ? 0 : 0.045 } } }}
        className="grid grid-cols-2 gap-3 md:grid-cols-4"
      >
        {tiles.map((t) => (
          <motion.div key={t.label} variants={{ hidden: reduce ? { opacity: 0 } : { opacity: 0, y: 12 }, show: { opacity: 1, y: 0, transition: { duration: 0.42, ease: [0.16, 1, 0.3, 1] } } }} className="min-w-0">
            <KpiTile label={t.label} icon={t.icon} value={t.value} kpi={t.kpi ?? null} good={t.good} mode={t.mode} unit={t.unit} spark={t.spark} sparkColor={t.color} tone={t.tone} sub={t.sub} />
          </motion.div>
        ))}
      </motion.div>

      <Stagger className="flex flex-col gap-5" delay={0.15} step={0.07}>
        <StaggerItem className="grid gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <ChartCard
            title="Reliability over time"
            subtitle="Uptime and response time share the same timeline: hover one to read both."
            icon={Activity}
            className="ring-gradient border-transparent"
          >
            <TrendPanes series={s} bucketSeconds={d.bucket_seconds} range={range} />
          </ChartCard>
          <ChartCard title="Fleet status" subtitle={`${num(k.monitors_total?.current)} endpoints right now`} icon={Zap}>
            <FleetStatus byStatus={bs} paused={d.monitors_scheduling_paused} />
            {best.length > 0 && (
              <div className="mt-5 border-t border-line pt-4">
                <p className="mb-2.5 flex items-center gap-1.5 text-[12px] font-medium text-muted">
                  <Trophy className="size-3.5 text-[#c79100]" aria-hidden /> Healthiest clients
                </p>
                <ul className="space-y-2">
                  {best.slice(0, 3).map((c) => (
                    <li key={c.id}>
                      <Link href={`/app/clients/${c.id}`} className="flex items-center gap-2.5 rounded-[8px] -mx-1.5 px-1.5 py-1 hover:bg-[#f6f7fb]">
                        <GradeBadge grade={c.health_grade} score={c.health_score} size="sm" components={c.health_components} />
                        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink">{c.name}</span>
                        <span className="font-mono text-[12px] tabular-nums text-muted">{pct(c.uptime_pct, 2)}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </ChartCard>
        </StaggerItem>

        <StaggerItem>
          <ChartCard title="Client leaderboard" subtitle="Ranked by health score (uptime, latency vs target, incidents and breaking changes). Click a row for the deep dashboard." icon={Building2} bodyClass="px-0 pb-0 sm:px-0">
            <Leaderboard clients={d.clients} range={range} />
          </ChartCard>
        </StaggerItem>

        <StaggerItem className="grid gap-5 lg:grid-cols-2">
          <ChartCard title="Slowest endpoints" subtitle="By p95 response time" icon={Timer}>
            <TopList items={d.top_slowest} kind="slow" />
          </ChartCard>
          <ChartCard title="Most failing endpoints" subtitle="By failed checks" icon={Flame}>
            <TopList items={d.top_failing} kind="fail" />
          </ChartCard>
        </StaggerItem>

        <StaggerItem className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.15fr)]">
          <ChartCard title="Why checks failed" subtitle="Failed checks by error type">
            <ErrorDonut rows={d.error_breakdown} />
          </ChartCard>
          <ChartCard title="HTTP status codes" subtitle={`${compact(d.status_codes?.total)} responses`}>
            <StatusDonut codes={d.status_codes} />
          </ChartCard>
          <ChartCard
            title="Recent incidents"
            icon={Siren}
            action={
              <Link href="/app/incidents" className="text-[12.5px] font-medium text-accent hover:underline">
                All incidents
              </Link>
            }
          >
            <div className="max-h-[340px] overflow-y-auto pr-1">
              <IncidentFeed items={d.recent_incidents} />
            </div>
          </ChartCard>
        </StaggerItem>
      </Stagger>
    </div>
  );
}

function FleetStatus({ byStatus, paused }: { byStatus: Record<string, number>; paused?: number }) {
  const order = [
    { k: "operational", label: "Operational", color: STATUS.ok },
    { k: "degraded", label: "Degraded", color: STATUS.warn },
    { k: "down", label: "Down", color: STATUS.bad },
    { k: "paused", label: "Paused", color: "#b6bcc8" },
    { k: "pending", label: "Pending", color: "#dfe3ea" },
  ];
  const total = order.reduce((a, o) => a + (byStatus[o.k] ?? 0), 0);
  const reduce = useReducedMotion();
  return (
    <div>
      <div className="flex h-3 w-full gap-[2px] overflow-hidden rounded-full bg-[#eef0f4]" role="img" aria-label={order.map((o) => `${o.label} ${byStatus[o.k] ?? 0}`).join(", ")}>
        {order.map((o, i) =>
          byStatus[o.k] ? (
            <motion.span
              key={o.k}
              className="h-full origin-left"
              style={{ background: o.color, width: `${((byStatus[o.k] ?? 0) / Math.max(total, 1)) * 100}%` }}
              initial={reduce ? false : { scaleX: 0 }}
              animate={{ scaleX: 1 }}
              transition={{ duration: 0.7, delay: 0.2 + i * 0.1, ease: [0.16, 1, 0.3, 1] }}
            />
          ) : null,
        )}
      </div>
      <dl className="mt-4 grid grid-cols-3 gap-3">
        {order.slice(0, 3).map((o) => (
          <div key={o.k}>
            <dt className="flex items-center gap-1.5 text-[11.5px] text-muted">
              <span className="size-2 rounded-full" style={{ background: o.color }} aria-hidden />
              {o.label}
            </dt>
            <dd className="mt-0.5 font-mono text-[22px] font-semibold tabular-nums text-ink">{byStatus[o.k] ?? 0}</dd>
          </div>
        ))}
      </dl>
      {!!paused && <p className="mt-2 text-[11.5px] text-muted">{paused} endpoint{paused === 1 ? "" : "s"} with scheduling paused.</p>}
    </div>
  );
}
