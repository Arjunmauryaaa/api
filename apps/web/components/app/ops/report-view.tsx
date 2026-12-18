"use client";
/**
 * Read-only rendering of a report snapshot (`Report.data`). Used inside the app and on the public
 * share page, so it must not depend on the session.
 */
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { useReducedMotion } from "motion/react";
import { cn } from "@/lib/cn";
import { displayTimezone, fmtMs, fmtPct, humanDuration } from "@/lib/format";
import type { ReportData } from "@/lib/types";
import { REPORT_KINDS } from "./shared";
import { ReportDeepSection } from "@/components/app/analytics/report-deep";

const ACCENT = "#3859d6";

function fmtDay(iso: string, opts: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) {
  // Snapshot days are UTC calendar days ("YYYY-MM-DD"): format in UTC so they don't shift.
  return new Date(`${iso.slice(0, 10)}T00:00:00Z`).toLocaleDateString(undefined, { ...opts, timeZone: "UTC" });
}
function fmtLong(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric", timeZone: displayTimezone() });
}
function fmtShortDT(iso: string | null | undefined) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit", timeZone: displayTimezone() });
}

function uptimeTone(p: number | null | undefined) {
  if (p == null) return "text-muted";
  if (p >= 99.9) return "text-ok";
  if (p >= 99) return "text-[#a86513]";
  return "text-bad";
}

export function ReportView({ data, className }: { data: ReportData; className?: string }) {
  const brand = data.agency.brand_color || ACCENT;
  const s = data.summary;
  const subject = [data.client?.name, data.project?.name].filter(Boolean).join(" · ");

  return (
    <article className={cn("overflow-hidden surface-elevated rounded-[12px] border border-line", className)} aria-label={data.title}>
      <div className="h-1" style={{ background: brand }} aria-hidden />
      {/* Letterhead */}
      <header className="flex flex-col gap-6 border-b border-line px-6 py-7 sm:flex-row sm:items-start sm:justify-between sm:px-10 sm:py-9">
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            {data.agency.logo_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={data.agency.logo_url} alt={`${data.agency.name} logo`} className="h-8 max-w-[160px] object-contain" />
            ) : (
              <span className="grid size-8 place-items-center rounded-[7px] text-[13px] font-semibold text-white" style={{ background: brand }} aria-hidden>
                {data.agency.name.slice(0, 1).toUpperCase()}
              </span>
            )}
            <span className="text-[14px] font-semibold text-ink">{data.agency.name}</span>
          </div>
          <p className="mt-6 text-[11.5px] font-semibold uppercase tracking-[0.08em]" style={{ color: brand }}>
            {REPORT_KINDS[data.kind] ?? data.kind} report
          </p>
          <h2 className="mt-1.5 text-[24px] font-semibold leading-tight tracking-[-0.015em] text-ink sm:text-[28px]">{data.title}</h2>
          {subject && <p className="mt-1.5 text-[15px] text-ink">{subject}</p>}
        </div>
        <dl className="grid shrink-0 grid-cols-2 gap-x-6 gap-y-3 text-[13px] sm:grid-cols-1 sm:text-right">
          <div>
            <dt className="text-muted">Reporting period</dt>
            <dd className="mt-0.5 font-medium text-ink">
              {fmtLong(data.period.start)} – {fmtLong(data.period.end)}
            </dd>
          </div>
          <div>
            <dt className="text-muted">Prepared</dt>
            <dd className="mt-0.5 font-medium text-ink">{fmtLong(data.generated_at)}</dd>
          </div>
        </dl>
      </header>

      {/* KPI summary */}
      <section aria-label="Summary" className="grid grid-cols-2 border-b border-line sm:grid-cols-3 lg:grid-cols-6 [&>*]:border-line max-lg:[&>*]:border-b lg:divide-x lg:divide-line">
        <Kpi label="Uptime" value={fmtPct(s.uptime_pct, 3)} tone={uptimeTone(s.uptime_pct)} />
        <Kpi label="Incidents" value={String(s.incidents)} sub={`${s.resolved_incidents} resolved`} />
        <Kpi label="Downtime (worst API)" value={humanDuration(s.downtime_seconds)} />
        <Kpi label="Avg response" value={fmtMs(s.avg_latency_ms)} />
        <Kpi label="Checks run" value={s.total_checks.toLocaleString()} sub={`${s.monitors} API${s.monitors === 1 ? "" : "s"}`} />
        <Kpi label="Validation failures" value={s.validation_failures.toLocaleString()} />
      </section>

      <div className="flex flex-col gap-10 px-6 py-8 sm:px-10">
        {s.slowest_api && (
          <p className="text-[13.5px] leading-relaxed text-muted">
            Over this period, <span className="font-medium text-ink">{s.monitors}</span> monitored API{s.monitors === 1 ? "" : "s"} ran{" "}
            <span className="font-medium text-ink">{s.total_checks.toLocaleString()}</span> checks with an overall availability of{" "}
            <span className="font-medium text-ink">{fmtPct(s.uptime_pct, 3)}</span>. The slowest endpoint was{" "}
            <span className="font-medium text-ink">{s.slowest_api.name}</span> at an average of{" "}
            <span className="font-mono text-ink">{fmtMs(s.slowest_api.avg_latency_ms)}</span>.
          </p>
        )}

        {data.deep && <ReportDeepSection deep={data.deep} brand={brand} />}

        <Section title="Daily uptime">
          <DailyChart daily={data.daily} color={brand} />
        </Section>

        <Section title="Monitored APIs">
          {data.monitors.length ? (
            <div className="relative overflow-x-auto">
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-[12px] text-muted">
                    <th className="py-2 pr-4 font-medium">API</th>
                    <th className="py-2 pr-4 font-medium">Project</th>
                    <th className="py-2 pr-4 text-right font-medium">Checks</th>
                    <th className="py-2 pr-4 text-right font-medium">Uptime</th>
                    <th className="py-2 pr-4 text-right font-medium">Avg</th>
                    <th className="py-2 pr-4 text-right font-medium">p95</th>
                    <th className="py-2 pr-4 text-right font-medium">Incidents</th>
                    <th className="py-2 text-right font-medium">Validation</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.monitors.map((m, i) => (
                    <tr key={i}>
                      <td className="py-2.5 pr-4">
                        <span className="font-mono text-[11px] font-semibold text-muted">{m.method}</span>{" "}
                        <span className="font-medium text-ink">{m.name}</span>
                      </td>
                      <td className="py-2.5 pr-4 text-muted">{[m.client, m.project].filter(Boolean).join(" · ") || "—"}</td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-ink">{m.checks.toLocaleString()}</td>
                      <td className={cn("py-2.5 pr-4 text-right font-mono tabular-nums", uptimeTone(m.uptime_pct))}>{fmtPct(m.uptime_pct, 2)}</td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-ink">{fmtMs(m.avg_latency_ms)}</td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-ink">{fmtMs(m.p95_latency_ms)}</td>
                      <td className="py-2.5 pr-4 text-right font-mono tabular-nums text-ink">{m.incidents}</td>
                      <td className="py-2.5 text-right font-mono tabular-nums text-ink">{m.validation_failures}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[13px] text-muted">No APIs were monitored in this scope during the period.</p>
          )}
        </Section>

        <Section title="Incidents">
          {data.incidents.length ? (
            <div className="relative overflow-x-auto">
              <table className="w-full border-collapse text-[13px]">
                <thead>
                  <tr className="border-b border-line text-left text-[12px] text-muted">
                    <th className="py-2 pr-4 font-medium">Incident</th>
                    <th className="py-2 pr-4 font-medium">Cause</th>
                    <th className="py-2 pr-4 font-medium">Started</th>
                    <th className="py-2 pr-4 font-medium">Resolved</th>
                    <th className="py-2 text-right font-medium">Downtime</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {data.incidents.map((inc, i) => (
                    <tr key={i} className="align-top">
                      <td className="py-2.5 pr-4">
                        <p className="font-medium text-ink">{inc.title}</p>
                        {inc.reason && <p className="mt-0.5 text-[12.5px] text-muted">{inc.reason}</p>}
                      </td>
                      <td className="py-2.5 pr-4 capitalize text-muted">{inc.cause}</td>
                      <td className="whitespace-nowrap py-2.5 pr-4 font-mono text-[12px] tabular-nums text-ink">{fmtShortDT(inc.started_at)}</td>
                      <td className="whitespace-nowrap py-2.5 pr-4 font-mono text-[12px] tabular-nums text-ink">
                        {inc.resolved_at ? fmtShortDT(inc.resolved_at) : <span className="font-sans text-bad">Ongoing</span>}
                      </td>
                      <td className="whitespace-nowrap py-2.5 text-right font-mono tabular-nums text-ink">{humanDuration(inc.duration_seconds)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="text-[13px] text-muted">No incidents during this period.</p>
          )}
        </Section>

        <Section title="Methodology">
          <p className="max-w-[75ch] text-[12.5px] leading-relaxed text-muted">{data.methodology}</p>
        </Section>
      </div>

      <footer className="flex flex-wrap justify-between gap-2 border-t border-line bg-[#fbfbfc] px-6 py-3.5 text-[12px] text-muted sm:px-10">
        <span>Prepared by {data.agency.name}</span>
        <span className="font-mono tabular-nums">Generated {fmtShortDT(data.generated_at)}</span>
      </footer>
    </article>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="min-w-0 px-6 py-4 sm:px-5 lg:first:pl-10">
      <p className="text-[12px] font-medium text-muted">{label}</p>
      <p className={cn("mt-1 font-mono text-[20px] font-semibold tabular-nums tracking-tight text-ink", tone)}>{value}</p>
      {sub && <p className="mt-0.5 text-[12px] text-muted">{sub}</p>}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-3 text-[13px] font-semibold uppercase tracking-[0.06em] text-ink">{title}</h3>
      {children}
    </section>
  );
}

function DailyChart({ daily, color }: { daily: ReportData["daily"]; color: string }) {
  const reduce = useReducedMotion();
  const points = daily.filter((d) => d.uptime_pct != null);
  if (!points.length) return <p className="text-[13px] text-muted">No checks ran during this period.</p>;
  const min = Math.min(...points.map((d) => d.uptime_pct as number));
  // Zoom the axis to the data (a line, not bars, so a non-zero baseline doesn't mislead).
  const lo = Math.max(0, Math.floor(Math.min(min, 99.5) - (100 - Math.min(min, 99.5)) * 0.25));
  const worst = points.reduce((a, b) => ((b.uptime_pct as number) < (a.uptime_pct as number) ? b : a));
  return (
    <figure>
      <div className="h-[220px] w-full" role="img" aria-label={`Daily uptime from ${fmtDay(daily[0].date)} to ${fmtDay(daily[daily.length - 1].date)}. Lowest day ${fmtDay(worst.date)} at ${fmtPct(worst.uptime_pct, 2)}.`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={daily} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid vertical={false} stroke="#eef0f4" />
            <XAxis
              dataKey="date"
              tickFormatter={(d: string) => fmtDay(d)}
              tick={{ fontSize: 11, fill: "#687080" }}
              axisLine={{ stroke: "#e5e8ee" }}
              tickLine={false}
              minTickGap={24}
            />
            <YAxis
              domain={[lo, 100]}
              tickFormatter={(v: number) => `${v}%`}
              tick={{ fontSize: 11, fill: "#687080" }}
              axisLine={false}
              tickLine={false}
              width={48}
              allowDecimals
            />
            <Tooltip
              cursor={{ stroke: "#d4d8e1" }}
              content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const d = payload[0].payload as ReportData["daily"][number];
                return (
                  <div className="rounded-[8px] border border-line bg-surface px-3 py-2 text-[12px] shadow-[var(--shadow-pop)]">
                    <p className="font-medium text-ink">{fmtDay(d.date, { weekday: "short", month: "short", day: "numeric" })}</p>
                    <p className="mt-1 flex justify-between gap-4 text-muted">
                      Uptime <span className="font-mono text-ink">{fmtPct(d.uptime_pct, 3)}</span>
                    </p>
                    <p className="flex justify-between gap-4 text-muted">
                      Avg response <span className="font-mono text-ink">{fmtMs(d.avg_latency_ms)}</span>
                    </p>
                    <p className="flex justify-between gap-4 text-muted">
                      Checks <span className="font-mono text-ink">{d.checks.toLocaleString()}</span>
                    </p>
                  </div>
                );
              }}
            />
            <Line
              type="monotone"
              dataKey="uptime_pct"
              stroke={color}
              strokeWidth={2}
              dot={daily.length <= 31 ? { r: 2.5, fill: color, strokeWidth: 0 } : false}
              activeDot={{ r: 4.5, stroke: "#fff", strokeWidth: 2 }}
              connectNulls
              isAnimationActive={!reduce}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-2 text-[12.5px] text-muted">
        <summary className="cursor-pointer select-none hover:text-ink">View daily figures as a table</summary>
        <div className="mt-2 max-h-64 overflow-auto rounded-[8px] border border-line">
          <table className="w-full text-[12.5px]">
            <thead className="sticky top-0 bg-[#fbfbfc]">
              <tr className="text-left text-muted">
                <th className="px-3 py-1.5 font-medium">Day</th>
                <th className="px-3 py-1.5 text-right font-medium">Uptime</th>
                <th className="px-3 py-1.5 text-right font-medium">Avg response</th>
                <th className="px-3 py-1.5 text-right font-medium">Checks</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {daily.map((d) => (
                <tr key={d.date}>
                  <td className="px-3 py-1.5 text-ink">{fmtDay(d.date, { year: "numeric", month: "short", day: "numeric" })}</td>
                  <td className="px-3 py-1.5 text-right font-mono tabular-nums text-ink">{fmtPct(d.uptime_pct, 3)}</td>
                  <td className="px-3 py-1.5 text-right font-mono tabular-nums text-ink">{fmtMs(d.avg_latency_ms)}</td>
                  <td className="px-3 py-1.5 text-right font-mono tabular-nums text-ink">{d.checks.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
