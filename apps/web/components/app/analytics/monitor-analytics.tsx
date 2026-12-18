"use client";
/** Monitor detail → Analytics tab: deep latency, timing, failures, changes and recent checks. */
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { AlertTriangle, CalendarDays, CheckCircle2, ChevronDown, Clock, FileWarning, Gauge, GitPullRequestArrow, Grid3x3, Layers, ListChecks, Ruler, Siren, Timer, XCircle } from "lucide-react";
import { Fragment, useState } from "react";
import { useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtDateTime, timeAgo } from "@/lib/format";
import type { MonitorAnalytics, RecentCheck } from "@/lib/types";
import { ErrorState, RangePicker, type RangeValue } from "@/components/app/ui";
import { ChartCard, DeltaChip, KpiTile, RefreshVeil, RollupHint, SERIES, STATUS, SeverityChip, SlaMeter, TIMING_PHASES, bytes, compact, dur, ms, num, pct, titleCase, uptimeTone, EASE } from "./kit";
import { Histogram, PercentileChart, SizeChart, TimingInline, TimingSeries, TimingWaterfall } from "./charts";
import { CalendarHeatmap, WeekHourHeatmap } from "./heatmaps";
import { DashSkeleton, ErrorDonut, IncidentFeed, StatusDonut } from "./sections";

export function MonitorAnalyticsTab({ monitorId }: { monitorId: string }) {
  const [range, setRange] = useState<RangeValue>("7d");
  const [target, setTarget] = useState(99.9);
  const q = useApi<MonitorAnalytics>(`/analytics/monitors/${monitorId}`, { range, target });
  const d = q.data;
  return (
    <div className="flex flex-col gap-5">
      <RefreshVeil on={q.loading && !!d} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted">{d ? <><span>Deep analytics · {fmtDateTime(d.from)} – {fmtDateTime(d.to)} · vs previous {range}</span><RollupHint source={d.data_source} /></> : "Deep analytics"}</p>
        <RangePicker value={range} onChange={setRange} options={["24h", "7d", "30d", "90d"]} />
      </div>
      {q.error && !d ? (
        <section className="surface-elevated rounded-[14px] border border-line">
          <ErrorState error={q.error} onRetry={q.reload} />
        </section>
      ) : !d ? (
        <DashSkeleton />
      ) : (
        <div className={cn("flex flex-col gap-5 transition-opacity", q.loading && "opacity-75")}>
          <Body d={d} range={range} target={target} setTarget={setTarget} />
        </div>
      )}
    </div>
  );
}

function Body({ d, range, target, setTarget }: { d: MonitorAnalytics; range: string; target: number; setTarget: (t: number) => void }) {
  const k = d.kpis ?? {};
  const [heat, setHeat] = useState<"latency" | "failures">("latency");
  const pcts = [
    { label: "min", k: "min_latency_ms" },
    { label: "avg", k: "avg_latency_ms" },
    { label: "p50", k: "p50_latency_ms" },
    { label: "p90", k: "p90_latency_ms" },
    { label: "p95", k: "p95_latency_ms" },
    { label: "p99", k: "p99_latency_ms" },
    { label: "max", k: "max_latency_ms" },
  ];
  const maxV = k.max_latency_ms?.current ?? 1;
  const apdex = k.apdex?.current;
  const up = k.uptime_pct?.current;
  const ls = d.latency_series ?? [];
  const resolved = (d.incidents ?? []).filter((i) => i.resolved_at);
  return (
    <>
      <div className="grid gap-3 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
        <ChartCard title="Latency distribution at a glance" subtitle="Every percentile for the period, with change vs the previous period" icon={Ruler}>
          <ul className="space-y-2">
            {pcts.map((p, i) => {
              const v = k[p.k]?.current ?? null;
              return (
                <li key={p.k} className="grid grid-cols-[40px_minmax(0,1fr)_72px_76px] items-center gap-2.5">
                  <span className="font-mono text-[11.5px] font-medium uppercase text-muted">{p.label}</span>
                  <PBar v={v} max={maxV} i={i} hot={p.label === "p95" || p.label === "p99"} />
                  <span className="text-right font-mono text-[12.5px] font-semibold tabular-nums text-ink">{ms(v)}</span>
                  <DeltaChip kpi={k[p.k]} good="down" className="justify-self-end" />
                </li>
              );
            })}
          </ul>
        </ChartCard>
        <div className="grid grid-cols-2 gap-3">
          <ApdexGauge v={apdex} kpi={k.apdex} threshold={d.monitor?.apdex_threshold_ms} />
          <KpiTile label="Uptime" icon={CheckCircle2} value={pct(up, 3)} kpi={k.uptime_pct} good="up" mode="abs" unit=" pp" tone={uptimeTone(up)} spark={ls.map((p) => (p.count ? 100 - (p.failures / p.count) * 100 : null))} sparkColor={SERIES[2]} />
          <KpiTile label="Checks" icon={ListChecks} value={compact(k.checks?.current)} kpi={k.checks} good="up" sub={`${num(k.failures?.current)} failed · ${num(k.degraded_checks?.current)} slow`} />
          <KpiTile label="Response size" icon={Layers} value={bytes(k.avg_response_bytes?.current)} kpi={k.avg_response_bytes} good="down" sub="average body" />
        </div>
      </div>

      <ChartCard title="Latency percentiles" subtitle="p50 / p95 / p99 lines over the min–max band. Red dots mark intervals with failed checks." icon={Timer}>
        <PercentileChart series={ls} bucketSeconds={d.bucket_seconds} range={range} threshold={d.monitor?.apdex_threshold_ms} />
      </ChartCard>

      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard title="Where the time goes" subtitle="Average phases of one request" icon={Layers}>
          <TimingWaterfall avg={d.timing_breakdown?.avg} />
        </ChartCard>
        <ChartCard title="Phases over time" subtitle="Stacked averages per interval">
          <TimingSeries series={d.timing_breakdown?.series ?? []} bucketSeconds={d.bucket_seconds} range={range} />
        </ChartCard>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard title="Latency histogram" subtitle="How many checks fell into each response-time bucket (teal holds p50, violet holds p95)">
          <Histogram bins={(d.histogram ?? []).filter((b) => b.bin !== "no_response")} p50={k.p50_latency_ms?.current} p95={k.p95_latency_ms?.current} />
        </ChartCard>
        <ChartCard
          title="Weekday × hour"
          subtitle="Spot busy-hour slowdowns and recurring failure windows"
          icon={Grid3x3}
          action={
            <div role="radiogroup" aria-label="Heatmap metric" className="inline-flex rounded-[8px] border border-line bg-bg p-0.5 text-[12px]">
              {(["latency", "failures"] as const).map((m) => (
                <button key={m} role="radio" aria-checked={heat === m} onClick={() => setHeat(m)} className={cn("h-6 rounded-[6px] px-2 font-medium transition-colors", heat === m ? "bg-ink text-white" : "text-muted hover:text-ink")}>
                  {m === "latency" ? "Latency" : "Failure rate"}
                </button>
              ))}
            </div>
          }
        >
          <WeekHourHeatmap cells={d.heatmap?.cells ?? []} weekdays={d.heatmap?.weekdays} timezone={d.heatmap?.timezone} metric={heat} />
        </ChartCard>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <ChartCard title="Daily uptime" subtitle="Last 90 days" icon={CalendarDays}>
          <CalendarHeatmap days={d.uptime_calendar ?? []} />
        </ChartCard>
        <ChartCard title="SLA" subtitle={`This ${range} window`} icon={Gauge}>
          <SlaMeter sla={d.sla} target={target} onTarget={setTarget} compactLayout />
        </ChartCard>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard title="HTTP status codes">
          <StatusDonut codes={d.status_codes} />
        </ChartCard>
        <ChartCard title="Error types">
          <ErrorDonut rows={d.error_types ?? []} />
        </ChartCard>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard title="Most-failing checks" subtitle="Which rule failed, how often, and the last message" icon={FileWarning} bodyClass="px-0 pb-0 sm:px-0">
          <AssertionTable rows={d.assertion_failures ?? []} />
        </ChartCard>
        <ChartCard title="Breaking-change timeline" subtitle="Response shape changes detected by comparison" icon={GitPullRequestArrow}>
          <ChangeTimeline d={d} />
        </ChartCard>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <ChartCard title="Response size trend" icon={Layers}>
          <SizeChart series={d.response_size_series ?? []} bucketSeconds={d.bucket_seconds} range={range} />
        </ChartCard>
        <ChartCard
          title="Incidents"
          icon={Siren}
          subtitle={
            <>
              {d.incidents?.length ?? 0} in period · MTTR <span className="font-mono text-ink">{dur(k.mttr_seconds?.current)}</span> · MTTA <span className="font-mono text-ink">{dur(k.mtta_seconds?.current)}</span>
              {resolved.length ? ` · ${resolved.length} resolved` : ""}
            </>
          }
        >
          <div className="max-h-[260px] overflow-y-auto pr-1">
            <IncidentFeed items={d.incidents ?? []} showClient={false} />
          </div>
        </ChartCard>
      </div>

      <ChartCard title="Recent checks" subtitle="Last 50 checks with their timing waterfall. Expand a row for details." icon={Clock} bodyClass="px-0 pb-0 sm:px-0">
        <RecentChecks rows={d.recent_checks ?? []} />
      </ChartCard>
    </>
  );
}

function PBar({ v, max, i, hot }: { v: number | null; max: number; i: number; hot?: boolean }) {
  const reduce = useReducedMotion();
  const f = v == null ? 0 : Math.max(0.01, Math.min(1, Math.log1p(v) / Math.log1p(max || 1)));
  return (
    <div className="h-2 overflow-hidden rounded-full bg-[#eef0f4]" aria-hidden>
      <motion.div
        className="h-full origin-left rounded-full"
        style={{ background: hot ? `linear-gradient(90deg, ${SERIES[0]}, ${SERIES[5]})` : `linear-gradient(90deg, #9fb1ee, ${SERIES[0]})` }}
        initial={reduce ? false : { scaleX: 0 }}
        animate={{ scaleX: f }}
        transition={{ duration: 0.8, ease: EASE, delay: reduce ? 0 : 0.1 + i * 0.06 }}
      />
    </div>
  );
}

function ApdexGauge({ v, kpi, threshold }: { v: number | null | undefined; kpi: MonitorAnalytics["kpis"][string]; threshold?: number | null }) {
  const reduce = useReducedMotion();
  const r = 38;
  const half = Math.PI * r;
  const f = Math.max(0, Math.min(1, v ?? 0));
  const tone = v == null ? "#b6bcc8" : v >= 0.94 ? STATUS.ok : v >= 0.85 ? STATUS.warn : STATUS.bad;
  const word = v == null ? "No data" : v >= 0.94 ? "Excellent" : v >= 0.85 ? "Good" : v >= 0.7 ? "Fair" : "Poor";
  const Icon = v == null ? AlertTriangle : v >= 0.85 ? CheckCircle2 : v >= 0.7 ? AlertTriangle : XCircle;
  return (
    <div className="surface-elevated surface-lift flex h-full min-w-0 flex-col items-center justify-between rounded-[14px] border border-line/90 px-3 pb-3 pt-3.5">
      <p className="flex items-center gap-1.5 self-start text-[12px] font-medium text-muted">
        <Gauge className="size-3.5" aria-hidden /> Apdex
      </p>
      <div className="relative" role="img" aria-label={`Apdex ${v?.toFixed(3) ?? "no data"}: ${word}`}>
        <svg width={96} height={54} viewBox="0 0 96 54" aria-hidden>
          <path d="M10 48 A38 38 0 0 1 86 48" fill="none" stroke="#eef0f4" strokeWidth={8} strokeLinecap="round" />
          <motion.path
            d="M10 48 A38 38 0 0 1 86 48"
            fill="none"
            stroke={tone}
            strokeWidth={8}
            strokeLinecap="round"
            strokeDasharray={half}
            initial={reduce ? false : { strokeDashoffset: half }}
            animate={{ strokeDashoffset: half * (1 - f) }}
            transition={{ duration: 1.1, ease: EASE }}
          />
        </svg>
        <p className="absolute inset-x-0 bottom-0 text-center font-mono text-[17px] font-semibold tabular-nums text-ink">{v?.toFixed(3) ?? "—"}</p>
      </div>
      <p className="mt-1 flex items-center gap-1 text-[11.5px] font-medium" style={{ color: tone }}>
        <Icon className="size-3" aria-hidden /> {word}
      </p>
      <div className="mt-1 flex items-center gap-1.5">
        <DeltaChip kpi={kpi} good="up" mode="abs" digits={3} />
        {threshold != null && <span className="text-[10.5px] text-muted">T={ms(threshold)}</span>}
      </div>
    </div>
  );
}

function AssertionTable({ rows }: { rows: MonitorAnalytics["assertion_failures"] }) {
  if (!rows.length)
    return (
      <p className="flex items-center justify-center gap-1.5 px-4 py-10 text-[13px] text-muted">
        <CheckCircle2 className="size-4 text-ok" aria-hidden /> No failed rules in this period.
      </p>
    );
  const max = Math.max(...rows.map((r) => r.count));
  return (
    <ul className="divide-y divide-line">
      {rows.map((r, i) => (
        <li key={`${r.label}${i}`} className="px-4 py-3 sm:px-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="flex items-center gap-1.5 truncate text-[13px] font-medium text-ink">
                <XCircle className="size-3.5 shrink-0 text-bad" aria-hidden />
                <span className="truncate">{r.label}</span>
              </p>
              {r.example_message && <p className="mt-0.5 line-clamp-2 text-[12px] text-muted">“{r.example_message}”</p>}
            </div>
            <div className="shrink-0 text-right">
              <p className="font-mono text-[13px] font-semibold tabular-nums text-bad">{num(r.count)}×</p>
              <p className="text-[11px] text-muted">last {timeAgo(r.last_seen)}</p>
            </div>
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-[#f3f4f7]" aria-hidden>
            <div className="h-full rounded-full bg-gradient-to-r from-[#f29b6b] to-bad" style={{ width: `${(r.count / max) * 100}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function ChangeTimeline({ d }: { d: MonitorAnalytics }) {
  const ev = d.changes?.events_by_severity ?? {};
  const recent = d.changes?.recent ?? [];
  return (
    <div>
      <div className="mb-4 grid grid-cols-2 gap-3">
        <div className="rounded-[10px] border border-line bg-bad-soft/40 px-3 py-2">
          <p className="flex items-center gap-1 text-[11.5px] text-muted">
            <XCircle className="size-3 text-bad" aria-hidden /> Breaking
          </p>
          <p className="font-mono text-[20px] font-semibold tabular-nums text-ink">{ev.breaking ?? 0}</p>
        </div>
        <div className="rounded-[10px] border border-line bg-warn-soft/50 px-3 py-2">
          <p className="flex items-center gap-1 text-[11.5px] text-muted">
            <AlertTriangle className="size-3 text-warn" aria-hidden /> Warnings
          </p>
          <p className="font-mono text-[20px] font-semibold tabular-nums text-ink">{ev.warning ?? 0}</p>
        </div>
      </div>
      {!recent.length ? (
        <p className="flex items-center justify-center gap-1.5 py-6 text-[13px] text-muted">
          <CheckCircle2 className="size-4 text-ok" aria-hidden /> The response shape stayed stable.
        </p>
      ) : (
        <ol className="relative ml-2 max-h-[220px] overflow-y-auto border-l border-line pl-5">
          {recent.map((e, i) => (
            <li key={i} className="relative pb-3">
              <span aria-hidden className={cn("absolute -left-[26px] top-1 size-2.5 rounded-full ring-4 ring-white", e.severity === "breaking" ? "bg-bad" : "bg-warn")} />
              <div className="flex flex-wrap items-center gap-1.5">
                <SeverityChip severity={e.severity} />
                <span className="font-mono text-[11.5px] text-muted">{fmtDateTime(e.checked_at)}</span>
              </div>
              <p className="mt-0.5 text-[12.5px] text-ink">{e.summary}</p>
              {!!e.changes?.length && (
                <p className="mt-0.5 truncate font-mono text-[11px] text-muted">
                  {e.changes.slice(0, 3).map((c) => `${c.kind ?? "change"} ${c.path ?? ""}`).join(" · ")}
                </p>
              )}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

const OUTCOME: Record<string, { label: string; cls: string; Icon: typeof CheckCircle2 }> = {
  up: { label: "Up", cls: "bg-ok-soft text-ok", Icon: CheckCircle2 },
  degraded: { label: "Slow", cls: "bg-warn-soft text-[#a86513]", Icon: AlertTriangle },
  down: { label: "Down", cls: "bg-bad-soft text-bad", Icon: XCircle },
};

function RecentChecks({ rows }: { rows: RecentCheck[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const reduce = useReducedMotion();
  if (!rows.length) return <p className="px-4 py-10 text-center text-[13px] text-muted">No checks in this period.</p>;
  const scale = Math.max(...rows.map((r) => r.latency_ms ?? 0), 1);
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[12.5px]">
        <thead className="border-b border-line bg-[#fafbfd] text-left text-[11.5px] text-muted">
          <tr>
            <th className="px-4 py-2 font-medium sm:pl-5">Time</th>
            <th className="px-3 py-2 font-medium">Result</th>
            <th className="hidden px-3 py-2 font-medium sm:table-cell">Status</th>
            <th className="px-3 py-2 text-right font-medium">Latency</th>
            <th className="hidden w-[38%] px-3 py-2 font-medium md:table-cell">Timing waterfall</th>
            <th className="px-3 py-2 pr-5" aria-label="Expand" />
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => {
            const o = OUTCOME[r.outcome] ?? OUTCOME.down;
            const isOpen = open === r.id;
            return (
              <Fragment key={r.id}>
                <tr className={cn("row-hover cursor-pointer", r.outcome === "down" && "bg-bad-soft/25")} onClick={() => setOpen(isOpen ? null : r.id)}>
                  <td className="whitespace-nowrap px-4 py-2 font-mono tabular-nums text-ink sm:pl-5">{fmtDateTime(r.checked_at, { second: "2-digit" })}</td>
                  <td className="px-3 py-2">
                    <span className={cn("inline-flex items-center gap-1 rounded-full px-1.5 py-px text-[11px] font-medium", o.cls)}>
                      <o.Icon className="size-3" aria-hidden /> {o.label}
                    </span>
                  </td>
                  <td className="hidden px-3 py-2 font-mono tabular-nums text-ink sm:table-cell">{r.status_code ?? "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-mono tabular-nums text-ink">{ms(r.latency_ms)}</td>
                  <td className="hidden px-3 py-2 md:table-cell">
                    <TimingInline c={r} scale={scale} />
                  </td>
                  <td className="px-3 py-2 pr-5 text-right">
                    <button aria-expanded={isOpen} aria-label={isOpen ? "Hide details" : "Show details"} className="text-muted hover:text-ink">
                      <ChevronDown className={cn("size-4 transition-transform", isOpen && "rotate-180")} />
                    </button>
                  </td>
                </tr>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <tr className="bg-[#fafbfd]">
                      <td colSpan={6} className="p-0">
                        <motion.div initial={reduce ? false : { opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="grid gap-4 px-4 py-3 sm:grid-cols-[1fr_1fr] sm:px-5">
                          <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12px]">
                            {TIMING_PHASES.map((p) => (
                              <Fragment key={p.key}>
                                <dt className="flex items-center gap-1.5 text-muted">
                                  <span className="size-2 rounded-[3px]" style={{ background: p.color }} aria-hidden />
                                  {p.label}
                                </dt>
                                <dd className="text-right font-mono tabular-nums text-ink">{ms(r[p.key])}</dd>
                              </Fragment>
                            ))}
                          </dl>
                          <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[12px]">
                            <dt className="text-muted">Status code</dt>
                            <dd className="text-right font-mono text-ink">{r.status_code ?? "—"}</dd>
                            <dt className="text-muted">Body size</dt>
                            <dd className="text-right font-mono text-ink">{bytes(r.response_bytes)}</dd>
                            <dt className="text-muted">Validation</dt>
                            <dd className="text-right text-ink">{r.validation_passed == null ? "—" : r.validation_passed ? "Passed" : `Failed (${r.failure_count ?? 0})`}</dd>
                            <dt className="text-muted">Error</dt>
                            <dd className="text-right text-ink">{r.error_type ? titleCase(r.error_type) : "None"}</dd>
                            <dt className="text-muted">Change</dt>
                            <dd className="text-right text-ink">{r.change_severity ? titleCase(r.change_severity) : "None"}</dd>
                            <dt className="text-muted">Trigger · region</dt>
                            <dd className="text-right text-ink">{[r.trigger, r.region].filter(Boolean).join(" · ") || "—"}</dd>
                          </dl>
                          <div className="md:hidden sm:col-span-2">
                            <TimingInline c={r} scale={r.latency_ms || scale} />
                          </div>
                        </motion.div>
                      </td>
                    </tr>
                  )}
                </AnimatePresence>
              </Fragment>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
