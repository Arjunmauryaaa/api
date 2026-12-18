"use client";
/** CalendarHeatmap (GitHub-style daily uptime) and WeekHourHeatmap (weekday × hour). */
import { motion, useReducedMotion } from "motion/react";
import { useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import type { CalendarDay, HeatCell } from "@/lib/types";
import { EASE, GlassTooltip, UPTIME_LEGEND, ms, num, pct, uptimeStep, useSeen } from "./kit";

const WD = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const parseDay = (s: string) => new Date(`${s.slice(0, 10)}T00:00:00Z`);
const dayLabel = (s: string, o: Intl.DateTimeFormatOptions = { weekday: "short", month: "short", day: "numeric" }) => parseDay(s).toLocaleDateString(undefined, { ...o, timeZone: "UTC" });

type Tip = { x: number; y: number; w: number; node: React.ReactNode } | null;

function useTip() {
  const box = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<Tip>(null);
  const show = (e: React.MouseEvent | React.FocusEvent, node: React.ReactNode) => {
    const b = box.current?.getBoundingClientRect();
    const t = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (!b) return;
    setTip({ x: t.left - b.left + t.width / 2, y: t.top - b.top, w: b.width, node });
  };
  return { box, tip, show, hide: () => setTip(null) };
}

function TipLayer({ tip }: { tip: Tip }) {
  if (!tip) return null;
  const left = Math.max(90, Math.min(tip.x, tip.w - 90));
  return (
    <div className="pointer-events-none absolute z-20 -translate-x-1/2 -translate-y-full pb-2" style={{ left, top: tip.y }}>
      {tip.node}
    </div>
  );
}

/* ------------------------------------------------------------------ Calendar */
export function CalendarHeatmap({ days, className }: { days: CalendarDay[]; className?: string }) {
  const reduce = useReducedMotion();
  const [ref, seen] = useSeen<HTMLDivElement>();
  const { box, tip, show, hide } = useTip();
  const sorted = useMemo(() => [...(days ?? [])].sort((a, b) => a.date.localeCompare(b.date)), [days]);
  const { cells, months, weeks } = useMemo(() => {
    if (!sorted.length) return { cells: [], months: [], weeks: 0 };
    const lead = (parseDay(sorted[0].date).getUTCDay() + 6) % 7; // Monday-first
    const cells: ({ d: CalendarDay; col: number; row: number } | null)[] = Array.from({ length: lead }, () => null);
    sorted.forEach((d, i) => cells.push({ d, col: Math.floor((i + lead) / 7), row: (i + lead) % 7 }));
    const weeks = Math.ceil(cells.length / 7);
    const months: { col: number; label: string }[] = [];
    let last = "";
    cells.forEach((c) => {
      if (!c) return;
      const m = dayLabel(c.d.date, { month: "short" });
      if (m !== last && c.row <= 3) {
        months.push({ col: c.col, label: m });
        last = m;
      } else if (m !== last) last = m;
    });
    return { cells, months, weeks };
  }, [sorted]);

  if (!sorted.length) return <p className="py-8 text-center text-[13px] text-muted">No daily history yet.</p>;
  const withData = sorted.filter((d) => d.uptime_pct != null);
  const worst = withData.reduce<CalendarDay | null>((a, b) => (!a || (b.uptime_pct as number) < (a.uptime_pct as number) ? b : a), null);
  const perfect = withData.filter((d) => (d.uptime_pct as number) >= 99.95).length;
  const summary = `Daily uptime for ${sorted.length} days. ${perfect} days at 99.95% or better.${worst ? ` Lowest: ${dayLabel(worst.date)} at ${pct(worst.uptime_pct, 2)}.` : ""}`;

  return (
    <div ref={ref} className={cn("min-w-0", className)}>
      <div ref={box} className="relative overflow-x-auto pb-1 [--c:13px] sm:[--c:16px] lg:[--c:18px]">
        <div className="inline-flex gap-2">
          <div className="grid shrink-0 pt-[18px] text-[10px] leading-none text-muted" style={{ gridTemplateRows: "repeat(7, var(--c))", rowGap: 3 }} aria-hidden>
            {WD.map((w, i) => (
              <span key={w} className="flex items-center">{i % 2 === 0 ? w : ""}</span>
            ))}
          </div>
          <div>
            <div className="relative mb-1 h-[14px] text-[10.5px] text-muted" aria-hidden>
              {months.map((m) => (
                <span key={m.col + m.label} className="absolute" style={{ left: `calc(${m.col} * (var(--c) + 3px))` }}>
                  {m.label}
                </span>
              ))}
            </div>
            <div role="img" aria-label={summary} className="grid" style={{ gridTemplateRows: "repeat(7, var(--c))", gridAutoColumns: "var(--c)", gridAutoFlow: "column", gap: 3, width: `calc(${weeks} * (var(--c) + 3px))` }}>
              {cells.map((c, i) =>
                c ? (
                  <motion.span
                    key={c.d.date}
                    aria-hidden
                    onMouseEnter={(e) => show(e, <CalTip d={c.d} />)}
                    onMouseLeave={hide}
                    className="relative grid cursor-default place-items-center rounded-[4px] ring-ink/30 transition-shadow hover:ring-2"
                    style={{ background: uptimeStep(c.d.uptime_pct).fill }}
                    initial={reduce ? false : { opacity: 0, scale: 0.4 }}
                    animate={seen || reduce ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 0.4 }}
                    transition={{ duration: 0.35, ease: EASE, delay: reduce ? 0 : c.col * 0.03 + c.row * 0.01 }}
                  >
                    {(c.d.incident_count ?? 0) > 0 && <span className="size-[5px] rounded-full bg-white shadow-[0_0_0_1px_rgb(23_26_34/0.35)]" />}
                  </motion.span>
                ) : (
                  <span key={`pad${i}`} aria-hidden />
                ),
              )}
            </div>
          </div>
        </div>
        <TipLayer tip={tip} />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[11px] text-muted">
        <span className="flex flex-wrap items-center gap-2">
          {UPTIME_LEGEND.map((s) => (
            <span key={s.label} className="flex items-center gap-1">
              <span className="size-2.5 rounded-[3px]" style={{ background: s.fill }} aria-hidden />
              {s.label}
            </span>
          ))}
          <span className="flex items-center gap-1">
            <span className="size-2.5 rounded-[3px] bg-[#eef0f4]" aria-hidden /> No data
          </span>
        </span>
        <span className="flex items-center gap-1">
          <span className="grid size-2.5 place-items-center rounded-[3px] bg-[#5cb48d]" aria-hidden>
            <span className="size-[4px] rounded-full bg-white" />
          </span>
          Incident that day
        </span>
      </div>
      <details className="mt-2 text-[12px] text-muted">
        <summary className="cursor-pointer select-none hover:text-ink">View as table</summary>
        <div className="mt-2 max-h-56 overflow-auto rounded-[8px] border border-line">
          <table className="w-full text-[12px]">
            <thead className="sticky top-0 bg-[#fbfbfc] text-left">
              <tr>
                <th className="px-3 py-1.5 font-medium">Day</th>
                <th className="px-3 py-1.5 text-right font-medium">Uptime</th>
                <th className="px-3 py-1.5 text-right font-medium">Checks</th>
                <th className="px-3 py-1.5 text-right font-medium">Failures</th>
                <th className="px-3 py-1.5 text-right font-medium">Incidents</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line font-mono tabular-nums text-ink">
              {[...sorted].reverse().map((d) => (
                <tr key={d.date}>
                  <td className="px-3 py-1 font-sans">{dayLabel(d.date)}</td>
                  <td className="px-3 py-1 text-right">{pct(d.uptime_pct, 3)}</td>
                  <td className="px-3 py-1 text-right">{num(d.checks)}</td>
                  <td className="px-3 py-1 text-right">{num(d.failures)}</td>
                  <td className="px-3 py-1 text-right">{num(d.incident_count)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </div>
  );
}

function CalTip({ d }: { d: CalendarDay }) {
  return (
    <GlassTooltip
      title={dayLabel(d.date, { weekday: "long", month: "short", day: "numeric", year: "numeric" })}
      rows={[
        { label: "Uptime", value: pct(d.uptime_pct, 3), color: uptimeStep(d.uptime_pct).fill },
        { label: "Checks", value: num(d.checks) },
        { label: "Failures", value: num(d.failures) },
        ...(d.degraded != null ? [{ label: "Degraded", value: num(d.degraded) }] : []),
        ...(d.avg_latency_ms != null ? [{ label: "Avg response", value: ms(d.avg_latency_ms) }] : []),
        { label: "Incidents", value: num(d.incident_count ?? 0) },
      ]}
    />
  );
}

/* ------------------------------------------------------------------ Weekday × hour */
function hex(h: string) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function lerp(stops: string[], t: number) {
  const x = Math.max(0, Math.min(1, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  const f = x - i;
  const a = hex(stops[i]);
  const b = hex(stops[i + 1]);
  return `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * f)).join(",")})`;
}
const LAT_RAMP = ["#eef1fc", "#9fb1ee", "#3859d6", "#1c2f86"];
const FAIL_RAMP = ["#fbeeee", "#efa3a3", "#d94b4b", "#8f2323"];

export function WeekHourHeatmap({ cells, weekdays = WD, timezone, metric }: { cells: HeatCell[][]; weekdays?: string[]; timezone?: string; metric: "latency" | "failures" }) {
  const reduce = useReducedMotion();
  const [ref, seen] = useSeen<HTMLDivElement>();
  const { box, tip, show, hide } = useTip();
  const flat = (cells ?? []).flat();
  const vals = flat.map((c) => (metric === "latency" ? c.avg_latency : c.failure_rate)).filter((v): v is number => v != null);
  const lo = metric === "latency" ? Math.min(...vals) : 0;
  const hi = Math.max(...vals, metric === "latency" ? lo + 1 : 0.5);
  if (!vals.length) return <p className="py-8 text-center text-[13px] text-muted">Not enough checks to build the heatmap yet.</p>;
  const hot = flat.reduce<HeatCell | null>((a, c) => {
    const v = metric === "latency" ? c.avg_latency : c.failure_rate;
    const av = a ? (metric === "latency" ? a.avg_latency : a.failure_rate) : null;
    return v != null && (av == null || v > av) ? c : a;
  }, null);
  const fmtV = (v: number | null) => (v == null ? "—" : metric === "latency" ? ms(v) : `${v.toFixed(2)}%`);
  const summary = `${metric === "latency" ? "Average latency" : "Failure rate"} by weekday and hour${timezone ? ` (${timezone})` : ""}. Peak: ${hot ? `${weekdays[hot.weekday]} ${String(hot.hour).padStart(2, "0")}:00 at ${fmtV(metric === "latency" ? hot.avg_latency : hot.failure_rate)}` : "none"}.`;

  return (
    <div ref={ref} className="min-w-0">
      <div ref={box} className="relative">
        <div role="img" aria-label={summary} className="grid gap-[3px]" style={{ gridTemplateColumns: "28px repeat(24, minmax(0, 1fr))" }}>
          {(cells ?? []).map((row, d) => (
            <div key={d} className="contents">
              <span className="flex items-center text-[10.5px] text-muted" aria-hidden>
                {weekdays[d] ?? WD[d]}
              </span>
              {row.map((c) => {
                const v = metric === "latency" ? c.avg_latency : c.failure_rate;
                const t = v == null ? null : hi === lo ? 0.5 : (v - lo) / (hi - lo);
                const fill = t == null ? "#f3f4f7" : metric === "failures" && v === 0 ? "#eef6f2" : lerp(metric === "latency" ? LAT_RAMP : FAIL_RAMP, metric === "failures" ? Math.sqrt(t) : t);
                return (
                  <motion.span
                    key={c.hour}
                    aria-hidden
                    onMouseEnter={(e) =>
                      show(
                        e,
                        <GlassTooltip
                          title={`${weekdays[c.weekday] ?? WD[c.weekday]} ${String(c.hour).padStart(2, "0")}:00–${String(c.hour).padStart(2, "0")}:59`}
                          rows={[
                            { label: "Avg latency", value: ms(c.avg_latency) },
                            { label: "Failure rate", value: c.failure_rate == null ? "—" : `${c.failure_rate.toFixed(2)}%` },
                            { label: "Checks", value: num(c.checks) },
                          ]}
                        />,
                      )
                    }
                    onMouseLeave={hide}
                    className="aspect-square min-h-[10px] rounded-[3px] ring-ink/30 transition-shadow hover:ring-2"
                    style={{ background: fill }}
                    initial={reduce ? false : { opacity: 0 }}
                    animate={{ opacity: seen || reduce ? 1 : 0 }}
                    transition={{ duration: 0.4, delay: reduce ? 0 : c.hour * 0.018 + d * 0.03 }}
                  />
                );
              })}
            </div>
          ))}
          <span aria-hidden />
          {Array.from({ length: 24 }, (_, h) => (
            <span key={h} className="pt-1 text-center font-mono text-[9.5px] text-muted" aria-hidden>
              {h % 3 === 0 ? String(h).padStart(2, "0") : ""}
            </span>
          ))}
        </div>
        <TipLayer tip={tip} />
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
        <span className="flex items-center gap-2">
          <span className="font-mono">{fmtV(lo)}</span>
          <span aria-hidden className="h-2 w-28 rounded-full" style={{ background: `linear-gradient(90deg, ${(metric === "latency" ? LAT_RAMP : FAIL_RAMP).join(",")})` }} />
          <span className="font-mono">{fmtV(hi)}</span>
        </span>
        {timezone && <span>Hours in {timezone}</span>}
      </div>
    </div>
  );
}
