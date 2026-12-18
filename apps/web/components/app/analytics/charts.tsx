"use client";
/**
 * Recharts-based analytics charts. Each mounts only once on screen (so the draw-in animation is
 * seen), has an aria-label summary, a glass tooltip and recessive axes. One y-scale per chart:
 * measures with different units are shown as synchronised panes, never on a dual axis.
 */
import { useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cn } from "@/lib/cn";
import { fmtDateTime } from "@/lib/format";
import type { AnalyticsSeriesPoint, LatencyPoint, TimingAvg } from "@/lib/types";
import { GlassTooltip, Legend, SERIES, STATUS, TIMING_PHASES, axisTick, bytes, compact, ms, num, pct, useSeen } from "./kit";

export function tickFor(bucketSeconds: number, rangeLabel?: string) {
  return (t: string) =>
    rangeLabel === "24h" || bucketSeconds < 3600
      ? fmtDateTime(t, { month: undefined, day: undefined })
      : fmtDateTime(t, { hour: undefined, minute: undefined });
}
const tipTime = (t: string) => fmtDateTime(t, { weekday: "short" });

/** Renders children only once scrolled into view; reserves the height before. */
export function OnScreen({ height, children, className }: { height: number; children: (animate: boolean) => React.ReactNode; className?: string }) {
  const reduce = useReducedMotion();
  const [ref, seen] = useSeen<HTMLDivElement>("120px");
  // Draw in once; later resizes / data swaps update in place instead of redrawing from zero.
  const [drawn, setDrawn] = useState(false);
  useEffect(() => {
    if (!seen) return;
    const t = setTimeout(() => setDrawn(true), 1600);
    return () => clearTimeout(t);
  }, [seen]);
  return (
    <div ref={ref} className={cn("w-full", className)} style={{ height }}>
      {seen ? children(!reduce && !drawn) : <div className="h-full w-full rounded-[8px] bg-[#f7f8fb]" aria-hidden />}
    </div>
  );
}

const grid = <CartesianGrid vertical={false} stroke={STATUS.grid} />;

/* ------------------------------------------------------------------ Portfolio trend (2 synced panes) */
export function TrendPanes({ series, bucketSeconds, range }: { series: AnalyticsSeriesPoint[]; bucketSeconds: number; range: string }) {
  const tick = tickFor(bucketSeconds, range);
  const pts = series.filter((p) => p.uptime_pct != null);
  const minUp = pts.length ? Math.min(...pts.map((p) => p.uptime_pct as number)) : 99;
  const lo = Math.max(0, Math.floor(Math.min(minUp, 99.5) - (100 - Math.min(minUp, 99.5)) * 0.3));
  const worst = pts.reduce<AnalyticsSeriesPoint | null>((a, b) => (!a || (b.uptime_pct as number) < (a.uptime_pct as number) ? b : a), null);
  const p95s = series.map((p) => p.p95).filter((v): v is number => v != null);
  const peak = p95s.length ? Math.max(...p95s) : null;
  const tooltip = (
    <Tooltip
      cursor={{ stroke: "#c9d1ea", strokeDasharray: "3 3" }}
      content={({ active, payload }) => {
        if (!active || !payload?.length) return null;
        const d = payload[0].payload as AnalyticsSeriesPoint;
        return (
          <GlassTooltip
            title={tipTime(d.t)}
            rows={[
              { label: "Uptime", value: pct(d.uptime_pct, 3), color: SERIES[2] },
              { label: "p95", value: ms(d.p95), color: SERIES[0] },
              { label: "p50", value: ms(d.p50), color: "#9fb1ee" },
              { label: "Checks", value: num(d.checks) },
              { label: "Failures", value: num(d.failures) },
            ]}
          />
        );
      }}
    />
  );
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1">
        <p className="text-[11.5px] font-medium uppercase tracking-[0.06em] text-muted">Uptime</p>
        <Legend items={[{ label: "Uptime %", color: SERIES[2] }]} />
      </div>
      <OnScreen height={150}>
        {(animate) => (
          <div className="h-full" role="img" aria-label={`Uptime over time. Lowest ${worst ? `${pct(worst.uptime_pct, 2)} at ${tipTime(worst.t)}` : "n/a"}.`}>
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={series} syncId="trend" margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="upFill" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor={SERIES[2]} stopOpacity={0.28} />
                    <stop offset="100%" stopColor={SERIES[2]} stopOpacity={0.02} />
                  </linearGradient>
                </defs>
                {grid}
                <XAxis dataKey="t" hide />
                <YAxis domain={[lo, 100]} tick={axisTick} axisLine={false} tickLine={false} width={46} tickFormatter={(v: number) => `${v}%`} allowDecimals />
                {tooltip}
                <Area type="monotone" dataKey="uptime_pct" stroke={SERIES[2]} strokeWidth={2} fill="url(#upFill)" connectNulls isAnimationActive={animate} animationDuration={1100} activeDot={{ r: 4, stroke: "#fff", strokeWidth: 2 }} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        )}
      </OnScreen>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2 px-1">
        <p className="text-[11.5px] font-medium uppercase tracking-[0.06em] text-muted">Response time</p>
        <Legend items={[{ label: "p95", color: SERIES[0] }, { label: "p50", color: "#9fb1ee", dashed: true }]} />
      </div>
      <OnScreen height={170}>
        {(animate) => (
          <div className="h-full" role="img" aria-label={`p95 and p50 response time over time. Peak p95 ${ms(peak)}.`}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={series} syncId="trend" margin={{ top: 6, right: 8, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="p95Fill" x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0%" stopColor={SERIES[0]} stopOpacity={0.2} />
                    <stop offset="100%" stopColor={SERIES[0]} stopOpacity={0} />
                  </linearGradient>
                </defs>
                {grid}
                <XAxis dataKey="t" tickFormatter={tick} tick={axisTick} axisLine={{ stroke: "#e5e8ee" }} tickLine={false} minTickGap={36} />
                <YAxis tick={axisTick} axisLine={false} tickLine={false} width={46} tickFormatter={(v: number) => compact(v)} />
                {tooltip}
                <Area type="monotone" dataKey="p95" stroke={SERIES[0]} strokeWidth={2} fill="url(#p95Fill)" connectNulls isAnimationActive={animate} animationDuration={1100} activeDot={{ r: 4, stroke: "#fff", strokeWidth: 2 }} />
                <Line type="monotone" dataKey="p50" stroke="#9fb1ee" strokeWidth={1.6} strokeDasharray="4 3" dot={false} connectNulls isAnimationActive={animate} animationDuration={1300} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </OnScreen>
    </div>
  );
}

/* ------------------------------------------------------------------ Percentile bands */
export function PercentileChart({ series, bucketSeconds, range, threshold }: { series: LatencyPoint[]; bucketSeconds: number; range: string; threshold?: number | null }) {
  const tick = tickFor(bucketSeconds, range);
  const data = series.map((p) => ({ ...p, band: p.min != null && p.max != null ? [p.min, p.max] : null, fail: p.failures > 0 ? (p.p99 ?? p.max ?? p.p95) : null }));
  const p95 = series.map((p) => p.p95).filter((v): v is number => v != null);
  const failBuckets = series.filter((p) => p.failures > 0).length;
  return (
    <div>
      <div className="mb-2 flex justify-end">
        <Legend
          items={[
            { label: "p50", color: SERIES[2] },
            { label: "p95", color: SERIES[0] },
            { label: "p99", color: SERIES[5], dashed: true },
            { label: "min–max", color: "#d9def0" },
            { label: "failures", color: STATUS.bad },
          ]}
        />
      </div>
      <OnScreen height={280}>
        {(animate) => (
          <div className="h-full" role="img" aria-label={`Latency percentiles over time. p95 ranged ${ms(Math.min(...p95))} to ${ms(Math.max(...p95))}. ${failBuckets} intervals had failures (red dots).`}>
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={data} margin={{ top: 10, right: 8, left: 0, bottom: 0 }}>
                {grid}
                <XAxis dataKey="t" tickFormatter={tick} tick={axisTick} axisLine={{ stroke: "#e5e8ee" }} tickLine={false} minTickGap={36} />
                <YAxis tick={axisTick} axisLine={false} tickLine={false} width={46} tickFormatter={(v: number) => compact(v)} scale="auto" />
                {threshold ? <ReferenceLine y={threshold} stroke={STATUS.warn} strokeDasharray="4 4" label={{ value: `apdex T ${ms(threshold)}`, position: "insideTopRight", fill: "#a86513", fontSize: 10.5 }} /> : null}
                <Tooltip
                  cursor={{ stroke: "#c9d1ea", strokeDasharray: "3 3" }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const d = payload[0].payload as LatencyPoint;
                    return (
                      <GlassTooltip
                        title={tipTime(d.t)}
                        rows={[
                          { label: "p99", value: ms(d.p99), color: SERIES[5] },
                          { label: "p95", value: ms(d.p95), color: SERIES[0] },
                          { label: "p50", value: ms(d.p50), color: SERIES[2] },
                          { label: "min / max", value: `${ms(d.min)} / ${ms(d.max)}` },
                          { label: "Checks", value: num(d.count) },
                        ]}
                        foot={d.failures ? <span className="text-bad">{d.failures} failed check{d.failures === 1 ? "" : "s"}</span> : undefined}
                      />
                    );
                  }}
                />
                <Area type="monotone" dataKey="band" stroke="none" fill="#dfe4f5" fillOpacity={0.7} connectNulls isAnimationActive={animate} animationDuration={900} activeDot={false} />
                <Line type="monotone" dataKey="p99" stroke={SERIES[5]} strokeWidth={1.4} strokeDasharray="4 3" dot={false} connectNulls isAnimationActive={animate} animationDuration={1300} />
                <Line type="monotone" dataKey="p95" stroke={SERIES[0]} strokeWidth={2} dot={false} connectNulls isAnimationActive={animate} animationDuration={1200} activeDot={{ r: 4, stroke: "#fff", strokeWidth: 2 }} />
                <Line type="monotone" dataKey="p50" stroke={SERIES[2]} strokeWidth={2} dot={false} connectNulls isAnimationActive={animate} animationDuration={1100} />
                <Line
                  dataKey="fail"
                  stroke="none"
                  isAnimationActive={false}
                  legendType="none"
                  dot={(p: { cx?: number; cy?: number; value?: number | null; index?: number }) =>
                    p.value != null && p.cx != null && p.cy != null ? <circle key={p.index} cx={p.cx} cy={p.cy} r={4} fill={STATUS.bad} stroke="#fff" strokeWidth={1.5} /> : <g key={p.index} />
                  }
                  activeDot={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        )}
      </OnScreen>
    </div>
  );
}

/* ------------------------------------------------------------------ Histogram */
export function Histogram({ bins, p50, p95 }: { bins: { bin: string; min_ms: number; max_ms: number | null; count: number; pct: number | null }[]; p50?: number | null; p95?: number | null }) {
  const peak = bins.reduce((a, b) => (b.count > a.count ? b : a), bins[0] ?? { bin: "—", count: 0 });
  const inBin = (v: number | null | undefined, b: { min_ms: number; max_ms: number | null }) => v != null && v >= b.min_ms && (b.max_ms == null || v < b.max_ms);
  return (
    <OnScreen height={220}>
      {(animate) => (
        <div className="h-full" role="img" aria-label={`Latency distribution. Most checks (${pct(peak.pct, 1)}) took ${peak.bin} ms.`}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={bins} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barCategoryGap={3}>
              {grid}
              <XAxis dataKey="bin" tick={{ ...axisTick, fontSize: 10 }} axisLine={{ stroke: "#e5e8ee" }} tickLine={false} interval={0} angle={-30} textAnchor="end" height={44} />
              <YAxis tick={axisTick} axisLine={false} tickLine={false} width={40} tickFormatter={(v: number) => compact(v)} />
              <Tooltip
                cursor={{ fill: "rgb(56 89 214 / 0.06)" }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const d = payload[0].payload as (typeof bins)[number];
                  return <GlassTooltip title={`${d.bin} ms`} rows={[{ label: "Checks", value: num(d.count) }, { label: "Share", value: pct(d.pct, 2) }]} foot={[inBin(p50, d) && "Contains p50", inBin(p95, d) && "Contains p95"].filter(Boolean).join(" · ") || undefined} />;
                }}
              />
              <Bar dataKey="count" radius={[4, 4, 0, 0]} isAnimationActive={animate} animationDuration={900}>
                {bins.map((b) => (
                  <Cell key={b.bin} fill={inBin(p95, b) ? SERIES[5] : inBin(p50, b) ? SERIES[2] : SERIES[0]} fillOpacity={inBin(p95, b) || inBin(p50, b) ? 1 : 0.75} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </OnScreen>
  );
}

/* ------------------------------------------------------------------ Timing */
/** Horizontal stacked bar of the average request phases, labelled, with a plain-English key. */
export function TimingWaterfall({ avg, explain = true }: { avg: TimingAvg | null | undefined; explain?: boolean }) {
  const parts = TIMING_PHASES.map((p) => ({ ...p, v: Math.max(0, (avg?.[p.key] as number | null) ?? 0) }));
  const total = parts.reduce((a, p) => a + p.v, 0);
  const reduce = useReducedMotion();
  const [ref, seen] = useSeen<HTMLDivElement>();
  if (!total) return <p className="py-6 text-center text-[13px] text-muted">No timing data yet.</p>;
  const biggest = parts.reduce((a, b) => (b.v > a.v ? b : a));
  return (
    <div ref={ref}>
      <div className="mb-2 flex items-baseline justify-between text-[12px] text-muted">
        <span>Average request, start to finish</span>
        <span className="font-mono text-[13px] font-semibold text-ink">{ms(avg?.total_ms ?? total)}</span>
      </div>
      <div role="img" aria-label={`Average request timing: ${parts.map((p) => `${p.label} ${ms(p.v)}`).join(", ")}. ${biggest.label} is the largest part.`} className="flex h-9 w-full overflow-hidden rounded-[9px] bg-[#eef0f4]">
        {parts.map((p, i) => {
          const w = (p.v / total) * 100;
          return (
            <div
              key={p.key}
              className="relative h-full overflow-hidden border-r-2 border-white last:border-r-0"
              style={{
                width: `${w}%`,
                background: p.color,
                clipPath: reduce || seen ? "inset(0 0 0 0)" : "inset(0 100% 0 0)",
                transition: reduce ? undefined : `clip-path 600ms cubic-bezier(0.16,1,0.3,1) ${150 + i * 140}ms`,
              }}
              title={`${p.label}: ${ms(p.v)}`}
            >
              {w > 9 && <span className={cn("absolute inset-0 grid place-items-center font-mono text-[11px] font-semibold", i === 3 ? "text-[#2b2200]" : "text-white")}>{ms(p.v)}</span>}
            </div>
          );
        })}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-5">
        {parts.map((p) => (
          <li key={p.key} className="min-w-0">
            <p className="flex items-center gap-1.5 text-[11.5px] text-muted">
              <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: p.color }} aria-hidden />
              {p.label}
            </p>
            <p className="font-mono text-[13px] font-semibold tabular-nums text-ink">
              {ms(p.v)} <span className="text-[11px] font-normal text-muted">{((p.v / total) * 100).toFixed(0)}%</span>
            </p>
          </li>
        ))}
      </ul>
      {explain && (
        <details className="group mt-3 rounded-[9px] border border-line bg-[#fafbfd] px-3 py-2 text-[12.5px]">
          <summary className="cursor-pointer select-none font-medium text-ink">What do these phases mean?</summary>
          <ul className="mt-2 space-y-1.5 text-muted">
            {TIMING_PHASES.map((p) => (
              <li key={p.key} className="flex gap-2">
                <span className="mt-1 size-2 shrink-0 rounded-[3px]" style={{ background: p.color }} aria-hidden />
                <span>{p.explain}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

/** Compact inline waterfall for a single check row (phases offset in sequence). */
export function TimingInline({ c, scale }: { c: TimingAvg & { latency_ms?: number | null }; scale: number }) {
  const vs = TIMING_PHASES.map((p) => Math.max(0, (c[p.key] as number | null) ?? 0));
  const parts = TIMING_PHASES.map((p, i) => ({ ...p, v: vs[i], start: vs.slice(0, i).reduce((x, y) => x + y, 0) }));
  const total = vs.reduce((x, y) => x + y, 0) || c.latency_ms || 0;
  if (!total) return <span className="text-[11px] text-muted">—</span>;
  return (
    <div className="relative h-2.5 w-full min-w-[90px] rounded-full bg-[#f1f3f7]" role="img" aria-label={parts.map((p) => `${p.label} ${ms(p.v)}`).join(", ")}>
      {parts.map((p) =>
        p.v > 0 ? (
          <span key={p.key} className="absolute top-0 h-full rounded-[2px]" style={{ left: `${(p.start / scale) * 100}%`, width: `${Math.max(0.6, (p.v / scale) * 100)}%`, background: p.color }} />
        ) : null,
      )}
    </div>
  );
}

/** Stacked phase averages over time. */
export function TimingSeries({ series, bucketSeconds, range }: { series: (TimingAvg & { t: string })[]; bucketSeconds: number; range: string }) {
  const tick = tickFor(bucketSeconds, range);
  return (
    <OnScreen height={220}>
      {(animate) => (
        <div className="h-full" role="img" aria-label="Average request phases over time, stacked: DNS, connect, TLS, server wait and transfer.">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              {grid}
              <XAxis dataKey="t" tickFormatter={tick} tick={axisTick} axisLine={{ stroke: "#e5e8ee" }} tickLine={false} minTickGap={36} />
              <YAxis tick={axisTick} axisLine={false} tickLine={false} width={46} tickFormatter={(v: number) => compact(v)} />
              <Tooltip
                cursor={{ stroke: "#c9d1ea", strokeDasharray: "3 3" }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const d = payload[0].payload as TimingAvg & { t: string };
                  return <GlassTooltip title={tipTime(d.t)} rows={[...TIMING_PHASES].reverse().map((p) => ({ label: p.label, value: ms(d[p.key] as number | null), color: p.color }))} />;
                }}
              />
              {TIMING_PHASES.map((p) => (
                <Area key={p.key} type="monotone" dataKey={p.key} stackId="t" stroke={p.color} strokeWidth={1} fill={p.color} fillOpacity={0.55} connectNulls isAnimationActive={animate} animationDuration={1000} />
              ))}
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </OnScreen>
  );
}

/* ------------------------------------------------------------------ Response size */
export function SizeChart({ series, bucketSeconds, range }: { series: { t: string; avg_bytes: number | null; min_bytes: number | null; max_bytes: number | null }[]; bucketSeconds: number; range: string }) {
  const tick = tickFor(bucketSeconds, range);
  const vals = series.map((s) => s.avg_bytes).filter((v): v is number => v != null);
  return (
    <OnScreen height={180}>
      {(animate) => (
        <div className="h-full" role="img" aria-label={`Average response size over time, between ${bytes(Math.min(...vals))} and ${bytes(Math.max(...vals))}.`}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={series} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
              <defs>
                <linearGradient id="szFill" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor={SERIES[5]} stopOpacity={0.22} />
                  <stop offset="100%" stopColor={SERIES[5]} stopOpacity={0} />
                </linearGradient>
              </defs>
              {grid}
              <XAxis dataKey="t" tickFormatter={tick} tick={axisTick} axisLine={{ stroke: "#e5e8ee" }} tickLine={false} minTickGap={36} />
              <YAxis tick={axisTick} axisLine={false} tickLine={false} width={52} tickFormatter={(v: number) => bytes(v)} domain={["auto", "auto"]} />
              <Tooltip
                cursor={{ stroke: "#c9d1ea", strokeDasharray: "3 3" }}
                content={({ active, payload }) => {
                  if (!active || !payload?.length) return null;
                  const d = payload[0].payload as (typeof series)[number];
                  return <GlassTooltip title={tipTime(d.t)} rows={[{ label: "Average", value: bytes(d.avg_bytes), color: SERIES[5] }, { label: "Min", value: bytes(d.min_bytes) }, { label: "Max", value: bytes(d.max_bytes) }]} />;
                }}
              />
              <Area type="monotone" dataKey="avg_bytes" stroke={SERIES[5]} strokeWidth={2} fill="url(#szFill)" connectNulls isAnimationActive={animate} animationDuration={1000} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
    </OnScreen>
  );
}
