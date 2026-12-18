"use client";
/** Client detail → Analytics tab: health grade, SLA, 90-day calendar, project and endpoint rollups. */
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Activity, AlertOctagon, CalendarDays, Check, ChevronDown, FolderKanban, Gauge, Layers, Link2, Loader2, Share2, Siren, Timer, Wrench } from "lucide-react";
import { Fragment, useState } from "react";
import { api, useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtDateTime, timeAgo } from "@/lib/format";
import type { ClientAnalytics, MonitorRollup, Report } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { MethodTag, StatusBadge } from "@/components/ui/status";
import { useToast } from "@/components/ui/toast";
import { ErrorState, RangePicker, type RangeValue } from "@/components/app/ui";
import { ChartCard, DeltaChip, GradeBadge, HEALTH_PARTS, RollupHint, KpiTile, Meter, RefreshVeil, SERIES, SlaMeter, Sparkline, TONE_TEXT, compact, dur, gradeWord, ms, num, pct, uptimeTone, EASE } from "./kit";
import { TrendPanes } from "./charts";
import { CalendarHeatmap } from "./heatmaps";
import { DashSkeleton, ErrorDonut, IncidentFeed, StatusDonut } from "./sections";

const RANGE_DAYS: Record<RangeValue, number> = { "24h": 1, "7d": 7, "30d": 30, "90d": 90 };

export function ClientAnalyticsTab({ clientId, canShare }: { clientId: string; canShare: boolean }) {
  const [range, setRange] = useState<RangeValue>("30d");
  const [target, setTarget] = useState(99.9);
  const q = useApi<ClientAnalytics>(`/analytics/clients/${clientId}`, { range, target });
  const d = q.data;
  return (
    <div className="flex flex-col gap-5">
      <RefreshVeil on={q.loading && !!d} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex flex-wrap items-center gap-2 text-[13px] text-muted">{d ? <><span>{fmtDateTime(d.from)} – {fmtDateTime(d.to)} · vs previous {range}</span><RollupHint source={d.data_source} /></> : "Loading analytics…"}</p>
        <div className="flex flex-wrap items-center gap-2">
          {canShare && <ShareButton clientId={clientId} range={range} />}
          <RangePicker value={range} onChange={setRange} options={["24h", "7d", "30d", "90d"]} />
        </div>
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

function Body({ d, range, target, setTarget }: { d: ClientAnalytics; range: RangeValue; target: number; setTarget: (t: number) => void }) {
  const reduce = useReducedMotion();
  const k = d.kpis ?? {};
  const s = d.series ?? [];
  const up = k.uptime_pct?.current;
  const hc = d.client?.health_components;
  const comps = HEALTH_PARTS.map((p) => ({ label: p.label, max: p.max, v: (hc as Record<string, number | undefined> | null | undefined)?.[p.k] }));
  return (
    <>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
        <section className="surface-elevated relative overflow-hidden rounded-[14px] border border-line/90 p-5">
          <span aria-hidden className="pointer-events-none absolute -right-16 -top-20 size-56 rounded-full bg-[radial-gradient(circle,rgb(56_89_214/0.12),transparent_70%)]" />
          <div className="relative flex items-center gap-5">
            <GradeBadge grade={d.client?.health_grade} score={d.client?.health_score} size="xl" />
            <div className="min-w-0">
              <p className="text-[12px] font-medium uppercase tracking-[0.06em] text-muted">Health grade</p>
              <p className="text-[22px] font-semibold tracking-tight text-ink">{gradeWord(d.client?.health_grade)}</p>
              <p className="font-mono text-[13px] text-muted">
                <span className="text-ink">{d.client?.health_score?.toFixed(1) ?? "—"}</span> / 100
              </p>
            </div>
          </div>
          <ul className="relative mt-5 space-y-2.5">
            {comps.map((c, i) => (
              <li key={c.label} className="grid grid-cols-[92px_minmax(0,1fr)_56px] items-center gap-2.5 text-[12px]">
                <span className="text-muted">{c.label}</span>
                <Meter value={c.v ?? 0} max={c.max} color="linear-gradient(90deg,#17a78b,#3859d6)" label={`${c.label} contributes ${c.v ?? 0} of ${c.max} points`} delay={0.2 + i * 0.08} />
                <span className="text-right font-mono tabular-nums text-ink">
                  {c.v?.toFixed(1) ?? "—"}
                  <span className="text-muted">/{c.max}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>
        <ChartCard title="SLA" subtitle={`Availability commitment for this ${range} window`} icon={Gauge} className="ring-gradient border-transparent">
          <SlaMeter sla={d.sla} target={target} onTarget={setTarget} />
          {!!d.sla?.per_monitor?.length && (
            <div className="mt-4 border-t border-line pt-3">
              <p className="mb-2 text-[12px] font-medium text-muted">Downtime by endpoint</p>
              <ul className="grid gap-x-5 gap-y-1.5 sm:grid-cols-2">
                {d.sla.per_monitor.slice(0, 6).map((m) => (
                  <li key={m.monitor_name} className="flex items-center justify-between gap-2 text-[12px]">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <StatusBadge status={m.met ? "operational" : "down"} label={m.met ? "Met" : "Missed"} className="!px-1.5 !py-0 !text-[10.5px]" />
                      <span className="truncate text-ink">{m.monitor_name}</span>
                    </span>
                    <span className="shrink-0 font-mono tabular-nums text-muted">{dur(m.downtime_seconds)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </ChartCard>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <KpiTile label="Uptime" icon={Activity} value={pct(up, 3)} kpi={k.uptime_pct} good="up" mode="abs" unit=" pp" tone={uptimeTone(up)} spark={s.map((p) => p.uptime_pct)} sparkColor={SERIES[2]} />
        <KpiTile label="p95 latency" icon={Timer} value={ms(k.p95_latency_ms?.current)} kpi={k.p95_latency_ms} good="down" spark={s.map((p) => p.p95)} sparkColor={SERIES[0]} />
        <KpiTile label="Apdex" icon={Gauge} value={k.apdex?.current?.toFixed(3) ?? "—"} kpi={k.apdex} good="up" />
        <KpiTile label="Failed checks" icon={AlertOctagon} value={num(k.failed_checks?.current)} kpi={k.failed_checks} good="down" sub={`of ${compact(k.checks?.current)}`} />
        <KpiTile label="Incidents" icon={Siren} value={num(k.incidents_opened?.current)} kpi={k.incidents_opened} good="down" sub={k.active_incidents?.current ? `${k.active_incidents.current} active` : undefined} />
        <KpiTile label="MTTR" icon={Wrench} value={dur(k.mttr_seconds?.current)} kpi={k.mttr_seconds} good="down" />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <ChartCard title="Daily uptime" subtitle="Last 90 days · hover a day for details" icon={CalendarDays}>
          <CalendarHeatmap days={d.uptime_calendar ?? []} />
        </ChartCard>
        <ChartCard title="Reliability over time" icon={Activity}>
          <TrendPanes series={s} bucketSeconds={d.bucket_seconds} range={range} />
        </ChartCard>
      </div>

      {!!d.projects?.length && (
        <section>
          <h2 className="mb-3 flex items-center gap-1.5 text-[13.5px] font-semibold text-ink">
            <FolderKanban className="size-3.5 text-accent" aria-hidden /> Projects
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {d.projects.map((p, i) => {
              const t = uptimeTone(p.uptime_pct);
              return (
                <motion.div key={p.id} initial={reduce ? false : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.35, ease: EASE, delay: Math.min(i * 0.06, 0.4) }}>
                  <Link href={`/app/projects/${p.id}`} className="surface-elevated surface-lift block rounded-[14px] border border-line/90 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-[14px] font-semibold text-ink">{p.name}</p>
                        <p className="text-[11.5px] capitalize text-muted">
                          {p.environment ?? "—"} · {p.monitors} endpoint{p.monitors === 1 ? "" : "s"}
                        </p>
                      </div>
                      <GradeBadge grade={p.health_grade} score={p.health_score} size="md" components={p.health_components} />
                    </div>
                    <dl className="mt-3 grid grid-cols-3 gap-2 text-[11.5px]">
                      <div>
                        <dt className="text-muted">Uptime</dt>
                        <dd className={cn("font-mono text-[13px] font-semibold tabular-nums", t && TONE_TEXT[t])}>{pct(p.uptime_pct, 2)}</dd>
                      </div>
                      <div>
                        <dt className="text-muted">p95</dt>
                        <dd className="font-mono text-[13px] font-semibold tabular-nums text-ink">{ms(p.p95_latency_ms)}</dd>
                      </div>
                      <div>
                        <dt className="text-muted">Incidents</dt>
                        <dd className="font-mono text-[13px] font-semibold tabular-nums text-ink">{p.incidents}</dd>
                      </div>
                    </dl>
                    <div className="mt-3 flex items-center justify-between">
                      <StatusBadge status={p.worst_status} />
                      <span className="font-mono text-[11px] text-muted">{compact(p.checks)} checks</span>
                    </div>
                  </Link>
                </motion.div>
              );
            })}
          </div>
        </section>
      )}

      <ChartCard title="Endpoints" subtitle="Every monitored API for this client. Expand a row for quick stats." icon={Layers} bodyClass="px-0 pb-0 sm:px-0">
        <MonitorTable rows={d.monitors ?? []} />
      </ChartCard>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)]">
        <ChartCard title="Incidents" icon={Siren}>
          <div className="max-h-[320px] overflow-y-auto pr-1">
            <IncidentFeed items={d.recent_incidents ?? []} showClient={false} />
          </div>
        </ChartCard>
        <ChartCard title="HTTP status codes">
          <StatusDonut codes={d.status_codes} />
        </ChartCard>
        <ChartCard title="Why checks failed">
          <ErrorDonut rows={d.error_breakdown ?? []} />
        </ChartCard>
      </div>
    </>
  );
}

function MonitorTable({ rows }: { rows: MonitorRollup[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const reduce = useReducedMotion();
  if (!rows.length) return <p className="px-4 py-10 text-center text-[13px] text-muted">No endpoints yet.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-[12.5px]">
        <thead className="border-b border-line bg-[#fafbfd] text-left text-[11.5px] text-muted">
          <tr>
            <th className="px-4 py-2 font-medium sm:pl-5">Endpoint</th>
            <th className="px-3 py-2 font-medium">Uptime</th>
            <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">p50 / p95</th>
            <th className="hidden px-3 py-2 text-right font-medium md:table-cell">Checks</th>
            <th className="hidden px-3 py-2 text-right font-medium md:table-cell">Fails</th>
            <th className="hidden px-3 py-2 text-right font-medium lg:table-cell">Incidents</th>
            <th className="hidden px-3 py-2 font-medium lg:table-cell">Latency trend</th>
            <th className="px-3 py-2 font-medium">Last</th>
            <th className="px-3 py-2 pr-5" aria-label="Expand" />
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((m, i) => {
            const t = uptimeTone(m.uptime_pct);
            const isOpen = open === m.id;
            return (
              <Fragment key={m.id}>
                <motion.tr
                  initial={reduce ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.3, ease: EASE, delay: reduce ? 0 : Math.min(i * 0.035, 0.4) }}
                  className={cn("row-hover cursor-pointer", m.last_status === "down" && "bg-bad-soft/25")}
                  onClick={() => setOpen(isOpen ? null : m.id)}
                >
                  <td className="max-w-[260px] px-4 py-2.5 sm:pl-5">
                    <div className="flex items-center gap-1.5">
                      <MethodTag method={m.method} />
                      <Link href={`/app/monitors/${m.id}?tab=analytics`} onClick={(e) => e.stopPropagation()} className="truncate font-medium text-ink hover:text-accent">
                        {m.name}
                      </Link>
                    </div>
                    <p className="truncate text-[11px] text-muted">{m.project_name}</p>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">
                    <p className={cn("font-mono font-semibold tabular-nums", t && TONE_TEXT[t])}>{pct(m.uptime_pct, 3)}</p>
                  </td>
                  <td className="hidden whitespace-nowrap px-3 py-2.5 text-right font-mono tabular-nums text-ink sm:table-cell">
                    {ms(m.p50_latency_ms)} <span className="text-muted">/</span> {ms(m.p95_latency_ms)}
                  </td>
                  <td className="hidden px-3 py-2.5 text-right font-mono tabular-nums text-ink md:table-cell">{compact(m.checks)}</td>
                  <td className={cn("hidden px-3 py-2.5 text-right font-mono tabular-nums md:table-cell", m.failures ? "text-bad" : "text-muted")}>{num(m.failures)}</td>
                  <td className="hidden px-3 py-2.5 text-right font-mono tabular-nums text-ink lg:table-cell">
                    {m.incidents}
                    {m.open_incidents > 0 && <span className="ml-1 text-[11px] text-bad">({m.open_incidents} open)</span>}
                  </td>
                  <td className="hidden px-3 py-2.5 lg:table-cell">
                    <Sparkline values={(m.sparkline ?? []).map((p) => p.v)} width={96} height={24} color={SERIES[0]} label={`${m.name} latency trend`} />
                  </td>
                  <td className="px-3 py-2.5">
                    <StatusBadge status={m.last_status} />
                  </td>
                  <td className="px-3 py-2.5 pr-5 text-right">
                    <button aria-expanded={isOpen} aria-label={isOpen ? "Hide quick stats" : "Show quick stats"} className="text-muted hover:text-ink">
                      <ChevronDown className={cn("size-4 transition-transform", isOpen && "rotate-180")} />
                    </button>
                  </td>
                </motion.tr>
                <AnimatePresence initial={false}>
                  {isOpen && (
                    <tr className="bg-[#fafbfd]">
                      <td colSpan={9} className="p-0">
                        <motion.div initial={reduce ? false : { opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }} className="grid grid-cols-2 gap-3 px-4 py-3 sm:grid-cols-4 sm:px-5 lg:grid-cols-6">
                          <Q label="Avg latency" v={ms(m.avg_latency_ms)} />
                          <Q label="Apdex" v={m.apdex?.toFixed(3) ?? "—"} />
                          <Q label="Degraded checks" v={num(m.degraded)} />
                          <Q label="Prev. uptime" v={<span className="inline-flex items-center gap-1">{pct(m.prev_uptime_pct, 3)} <DeltaChip kpi={{ current: m.uptime_pct, previous: m.prev_uptime_pct, change: m.uptime_pct != null && m.prev_uptime_pct != null ? m.uptime_pct - m.prev_uptime_pct : null }} good="up" mode="abs" unit=" pp" digits={2} /></span>} />
                          <Q label="Last check" v={`${m.last_status_code ?? "—"} · ${ms(m.last_latency_ms)}`} sub={timeAgo(m.last_checked_at)} />
                          <Q label="Interval" v={m.interval_seconds ? `${Math.round(m.interval_seconds / 60)} min` : "—"} sub={m.is_paused ? "scheduling paused" : undefined} />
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

function Q({ label, v, sub }: { label: string; v: React.ReactNode; sub?: string }) {
  return (
    <div>
      <p className="text-[11px] text-muted">{label}</p>
      <p className="font-mono text-[12.5px] font-semibold tabular-nums text-ink">{v}</p>
      {sub && <p className="text-[10.5px] text-muted">{sub}</p>}
    </div>
  );
}

/** Generates a client report for the current range, creates a share link and copies it. */
function ShareButton({ clientId, range }: { clientId: string; range: RangeValue }) {
  const toast = useToast();
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [url, setUrl] = useState<string | null>(null);
  async function share() {
    setState("busy");
    try {
      const end = new Date();
      const start = new Date(end.getTime() - RANGE_DAYS[range] * 86400000);
      const r = await api<Report>("/reports", {
        body: { kind: "client", title: null, client_id: clientId, project_id: null, period_start: start.toISOString(), period_end: end.toISOString(), generate: true },
      });
      const s = await api<{ url: string }>(`/reports/${r.data.id}/share`, { body: { expires_in_days: 30 } });
      setUrl(s.data.url);
      try {
        await navigator.clipboard.writeText(s.data.url);
        toast({ kind: "success", title: "Share link copied", description: "Valid for 30 days. Your client can open it without an account." });
      } catch {
        toast({ kind: "success", title: "Share link created", description: s.data.url });
      }
      setState("done");
      setTimeout(() => setState("idle"), 2400);
    } catch (e) {
      setState("idle");
      toast({ kind: "error", title: "Couldn't create the share link", description: (e as Error).message });
    }
  }
  return (
    <div className="flex items-center gap-2">
      {url && (
        <a href={url} target="_blank" rel="noreferrer" className="hidden items-center gap-1 text-[12px] font-medium text-accent hover:underline sm:inline-flex">
          <Link2 className="size-3.5" aria-hidden /> Open link
        </a>
      )}
      <Button size="sm" onClick={share} disabled={state === "busy"} aria-live="polite">
        {state === "busy" ? <Loader2 className="size-3.5 animate-spin" /> : state === "done" ? <Check className="size-3.5" /> : <Share2 className="size-3.5" />}
        {state === "busy" ? "Generating report…" : state === "done" ? "Link copied" : "Share with client"}
      </Button>
    </div>
  );
}

