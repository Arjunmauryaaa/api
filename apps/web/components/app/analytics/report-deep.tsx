"use client";
/**
 * Client-facing deep analytics for a report snapshot (`ReportData.deep`). Read-only, session-free,
 * print-friendly: charts reveal on mount (RevealAll) and sections avoid page breaks.
 */
import { cn } from "@/lib/cn";
import type { ReportDeep } from "@/lib/types";
import { DeltaChip, GradeBadge, HEALTH_PARTS, RevealAll, SlaMeter, TONE_TEXT, compact, dur, gradeWord, ms, num, pct, uptimeTone } from "./kit";
import { TimingWaterfall } from "./charts";
import { CalendarHeatmap } from "./heatmaps";
import { StatusDonut } from "./sections";

const COMPONENTS = HEALTH_PARTS;

export function ReportDeepSection({ deep, brand }: { deep: ReportDeep; brand: string }) {
  const k = deep.kpis ?? {};
  const h = deep.health;
  const kpis = [
    { label: "Uptime", value: pct(k.uptime_pct?.current, 3), kpi: k.uptime_pct, good: "up" as const, mode: "abs" as const, unit: " pp", tone: uptimeTone(k.uptime_pct?.current) },
    { label: "p95 response", value: ms(k.p95_latency_ms?.current), kpi: k.p95_latency_ms, good: "down" as const },
    { label: "p50 response", value: ms(k.p50_latency_ms?.current), kpi: k.p50_latency_ms, good: "down" as const },
    { label: "Apdex", value: k.apdex?.current?.toFixed(3) ?? "—", kpi: k.apdex, good: "up" as const },
    { label: "Checks", value: compact(k.checks?.current), kpi: k.checks, good: "up" as const },
    { label: "Failed checks", value: num(k.failed_checks?.current), kpi: k.failed_checks, good: "down" as const },
    { label: "Incidents", value: num(k.incidents?.current), kpi: k.incidents, good: "down" as const },
    { label: "Mean time to recover", value: dur(k.mttr_seconds?.current), kpi: k.mttr_seconds, good: "down" as const },
  ];
  return (
    <RevealAll.Provider value>
      <div className="flex flex-col gap-10">
        {/* Health + SLA */}
        <section className="grid gap-6 break-inside-avoid md:grid-cols-[minmax(0,1fr)_minmax(0,1.5fr)]">
          <div className="rounded-[12px] border border-line p-5">
            <h3 className="mb-4 text-[13px] font-semibold uppercase tracking-[0.06em] text-ink">Health grade</h3>
            <div className="flex items-center gap-4">
              <GradeBadge grade={h?.grade} score={h?.score} size="xl" />
              <div>
                <p className="text-[20px] font-semibold text-ink">{gradeWord(h?.grade)}</p>
                <p className="font-mono text-[13px] text-muted">
                  <span className="text-ink">{h?.score?.toFixed(1) ?? "—"}</span> / 100
                </p>
              </div>
            </div>
            <dl className="mt-5 space-y-2">
              {COMPONENTS.map((c) => {
                const v = (h?.components as Record<string, number | undefined> | null | undefined)?.[c.k];
                return (
                  <div key={c.k} className="grid grid-cols-[100px_minmax(0,1fr)_52px] items-center gap-2 text-[12px]">
                    <dt className="text-muted">{c.label}</dt>
                    <dd className="h-1.5 overflow-hidden rounded-full bg-[#eef0f4]" aria-hidden>
                      <div className="h-full rounded-full" style={{ width: `${((v ?? 0) / c.max) * 100}%`, background: brand }} />
                    </dd>
                    <dd className="text-right font-mono tabular-nums text-ink">
                      {v?.toFixed(1) ?? "—"}
                      <span className="text-muted">/{c.max}</span>
                    </dd>
                  </div>
                );
              })}
            </dl>
          </div>
          <div className="rounded-[12px] border border-line p-5">
            <h3 className="mb-4 text-[13px] font-semibold uppercase tracking-[0.06em] text-ink">Service level</h3>
            <SlaMeter sla={deep.sla} compactLayout />
          </div>
        </section>

        {/* Period deltas */}
        <section className="break-inside-avoid">
          <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.06em] text-ink">Compared with the previous period</h3>
          <div className="grid grid-cols-2 overflow-hidden rounded-[12px] border border-line sm:grid-cols-4">
            {kpis.map((t, i) => (
              <div key={t.label} className={cn("border-line px-4 py-3", i % 2 === 0 && "border-r", i < 6 && "border-b", "sm:border-r sm:[&:nth-child(4n)]:border-r-0", i >= 4 && "sm:border-b-0")}>
                <p className="text-[11.5px] text-muted">{t.label}</p>
                <p className={cn("mt-0.5 font-mono text-[18px] font-semibold tabular-nums text-ink", t.tone && TONE_TEXT[t.tone])}>{t.value}</p>
                <div className="mt-1">
                  {deep.previous_period?.available === false ? <span className="text-[11px] text-muted">first period</span> : <DeltaChip kpi={t.kpi} good={t.good} mode={t.mode} unit={t.unit} digits={t.mode === "abs" ? 2 : 1} />}
                </div>
              </div>
            ))}
          </div>
          {(deep.breaking_changes ?? 0) > 0 && (
            <p className="mt-2 text-[12.5px] text-muted">
              <span className="font-medium text-ink">{deep.breaking_changes}</span> breaking API change{deep.breaking_changes === 1 ? " was" : "s were"} detected in responses during this period.
            </p>
          )}
        </section>

        {!!deep.uptime_calendar?.length && (
          <section className="break-inside-avoid">
            <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.06em] text-ink">Uptime calendar</h3>
            <CalendarHeatmap days={deep.uptime_calendar} />
          </section>
        )}

        {!!deep.monitors?.length && (
          <section className="break-inside-avoid">
            <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.06em] text-ink">Response time by API</h3>
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-[12.5px]">
                <thead>
                  <tr className="border-b border-line text-left text-[11.5px] text-muted">
                    <th className="py-2 pr-3 font-medium">API</th>
                    <th className="py-2 pr-3 text-right font-medium">Uptime</th>
                    <th className="py-2 pr-3 text-right font-medium">p50</th>
                    <th className="py-2 pr-3 text-right font-medium">p95</th>
                    <th className="py-2 pr-3 text-right font-medium">p99</th>
                    <th className="py-2 pr-3 text-right font-medium">Apdex</th>
                    <th className="py-2 text-right font-medium">Checks</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line font-mono tabular-nums">
                  {deep.monitors.map((m, i) => {
                    const t = uptimeTone(m.uptime_pct);
                    return (
                      <tr key={i}>
                        <td className="py-2 pr-3 font-sans">
                          <span className="text-[10.5px] font-semibold text-muted">{m.method}</span> <span className="font-medium text-ink">{m.name}</span>
                          {m.project && <span className="block text-[11px] text-muted">{m.project}</span>}
                        </td>
                        <td className={cn("py-2 pr-3 text-right", t ? TONE_TEXT[t] : "text-ink")}>{pct(m.uptime_pct, 3)}</td>
                        <td className="py-2 pr-3 text-right text-ink">{ms(m.p50_latency_ms)}</td>
                        <td className="py-2 pr-3 text-right text-ink">{ms(m.p95_latency_ms)}</td>
                        <td className="py-2 pr-3 text-right text-ink">{ms(m.p99_latency_ms)}</td>
                        <td className="py-2 pr-3 text-right text-ink">{m.apdex?.toFixed(3) ?? "—"}</td>
                        <td className="py-2 text-right text-ink">{compact(m.checks)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        )}

        <section className="grid gap-8 break-inside-avoid md:grid-cols-2">
          {deep.timing_breakdown && (
            <div>
              <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.06em] text-ink">Where request time goes</h3>
              <TimingWaterfall avg={deep.timing_breakdown} />
            </div>
          )}
          {deep.status_codes && (
            <div>
              <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.06em] text-ink">Response status codes</h3>
              <StatusDonut codes={deep.status_codes} />
            </div>
          )}
        </section>

        {!!deep.incidents?.length && (
          <section className="break-inside-avoid">
            <h3 className="mb-1 text-[13px] font-semibold uppercase tracking-[0.06em] text-ink">Incident recovery</h3>
            <p className="mb-3 text-[12.5px] text-muted">
              {deep.incidents.length} incident{deep.incidents.length === 1 ? "" : "s"} · mean time to recover <span className="font-mono text-ink">{dur(deep.mttr_seconds)}</span>
            </p>
            <ul className="divide-y divide-line rounded-[12px] border border-line">
              {deep.incidents.map((i, n) => (
                <li key={n} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-[12.5px]">
                  <span className="min-w-0">
                    <span className="font-medium text-ink">{i.title}</span>
                    <span className="block text-[11.5px] capitalize text-muted">
                      {i.cause} · {i.severity}
                    </span>
                  </span>
                  <span className="font-mono tabular-nums text-ink">{i.resolved_at ? dur(i.duration_seconds) : <span className="font-sans text-bad">Ongoing</span>}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    </RevealAll.Provider>
  );
}
