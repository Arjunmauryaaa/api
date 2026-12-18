"use client";
/**
 * Analytics kit: shared colours, formatters and small primitives (Sparkline, DeltaChip, GradeBadge,
 * Donut, SlaMeter, KpiTile, ChartCard, GlassTooltip). Flat motion only (transform / opacity /
 * stroke-dashoffset), always gated by useReducedMotion, and draws start when the chart is on screen.
 *
 * Colour jobs: SERIES = categorical identity (validated order, never cycled), STATUS = state only
 * (always paired with an icon + text), ACCENT ramp = sequential magnitude.
 */
import { motion, useInView, useReducedMotion } from "motion/react";
import { AlertTriangle, ArrowDownRight, ArrowUpRight, CheckCircle2, Minus, XCircle } from "lucide-react";
import { createContext, useContext, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/cn";
import { humanDuration } from "@/lib/format";
import type { HealthComponents, HealthGrade, Kpi, SlaBlock } from "@/lib/types";
import { AnimatedValue } from "@/components/motion/counter";

/* ------------------------------------------------------------------ tokens */
export const SERIES = ["#3859d6", "#f47230", "#17a78b", "#f2a600", "#ee7fac", "#6a4ce2"] as const;
export const STATUS = { ok: "#16845b", warn: "#d88a24", bad: "#d94b4b", info: "#3978c8", muted: "#b6bcc8", grid: "#eef0f4", axis: "#8f98ab" } as const;
export const EASE = [0.16, 1, 0.3, 1] as const;
export const axisTick = { fill: STATUS.axis, fontSize: 11, fontFamily: "var(--font-mono)" };

export const TIMING_PHASES = [
  { key: "dns_ms", label: "DNS", color: SERIES[0], explain: "DNS: finding the server's address from its name, like looking up a phone number." },
  { key: "connect_ms", label: "Connect", color: SERIES[1], explain: "Connect: opening a network connection to that server." },
  { key: "tls_ms", label: "TLS", color: SERIES[2], explain: "TLS: the secure handshake that sets up encryption (the padlock)." },
  { key: "ttfb_ms", label: "Server wait", color: SERIES[3], explain: "Server wait (TTFB): time the API spends working before the first byte comes back. Usually the biggest part, and the one the API team controls." },
  { key: "transfer_ms", label: "Transfer", color: SERIES[4], explain: "Transfer: downloading the response body. Grows with payload size." },
] as const;
export type TimingKey = (typeof TIMING_PHASES)[number]["key"];

/* ------------------------------------------------------------------ formatters */
export const num = (n: number | null | undefined) => (n == null ? "—" : Math.round(n).toLocaleString("en-US"));
export function compact(n: number | null | undefined) {
  if (n == null) return "—";
  const a = Math.abs(n);
  if (a >= 1e6) return `${(n / 1e6).toFixed(a >= 1e7 ? 0 : 1)}M`;
  if (a >= 1e4) return `${(n / 1e3).toFixed(a >= 1e5 ? 0 : 1)}k`;
  return Math.round(n).toLocaleString("en-US");
}
export function ms(n: number | null | undefined) {
  if (n == null) return "—";
  return n >= 10000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`;
}
export function pct(n: number | null | undefined, d = 2) {
  if (n == null) return "—";
  if (n >= 100) return "100%";
  return `${n.toFixed(d)}%`;
}
export function dur(s: number | null | undefined) {
  return s == null ? "—" : humanDuration(s);
}
export function bytes(n: number | null | undefined) {
  if (n == null) return "—";
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / 1024 / 1024).toFixed(2)} MB`;
}
export const titleCase = (s: string | null | undefined) => (s ? s.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "Unknown");

export function uptimeTone(p: number | null | undefined): "ok" | "warn" | "bad" | undefined {
  if (p == null) return undefined;
  return p >= 99.5 ? "ok" : p >= 98 ? "warn" : "bad";
}
export const TONE_TEXT = { ok: "text-ok", warn: "text-[#a86513]", bad: "text-bad" } as const;

/** Uptime → colour step for heat cells: ok → warn → bad. Returns [fill, label]. */
export function uptimeStep(p: number | null | undefined): { fill: string; label: string } {
  if (p == null) return { fill: "#eef0f4", label: "No data" };
  if (p >= 99.95) return { fill: "#16845b", label: "≥ 99.95%" };
  if (p >= 99.5) return { fill: "#5cb48d", label: "99.5 – 99.95%" };
  if (p >= 99) return { fill: "#e9b45a", label: "99 – 99.5%" };
  if (p >= 95) return { fill: "#e08a4c", label: "95 – 99%" };
  return { fill: "#d94b4b", label: "< 95%" };
}
export const UPTIME_LEGEND = [100, 99.7, 99.2, 97, 90].map((v) => uptimeStep(v));

/* ------------------------------------------------------------------ hooks */
/** True once the element has scrolled into view (draw animations wait for this). */
export function useSeen<T extends Element>(margin = "-40px") {
  const ref = useRef<T>(null);
  const always = useContext(RevealAll);
  const seen = useInView(ref, { once: true, margin: margin as `${number}px` });
  return [ref, seen || always] as const;
}
/** Inside a document (report, print), reveal every chart on mount instead of on scroll. */
export const RevealAll = createContext(false);

/* ------------------------------------------------------------------ containers */
export function ChartCard({
  title,
  subtitle,
  action,
  children,
  className,
  bodyClass,
  icon: Icon,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClass?: string;
  icon?: typeof Minus;
}) {
  return (
    <section className={cn("surface-elevated relative min-w-0 overflow-hidden rounded-[14px] border border-line/90", className)}>
      <header className="flex flex-wrap items-start justify-between gap-2 px-4 pb-1 pt-3.5 sm:px-5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-1.5 text-[13.5px] font-semibold tracking-[-0.005em] text-ink">
            {Icon && <Icon className="size-3.5 text-accent" aria-hidden />}
            {title}
          </h2>
          {subtitle && <p className="mt-0.5 text-[12px] text-muted">{subtitle}</p>}
        </div>
        {action}
      </header>
      <div className={cn("px-4 pb-4 pt-2 sm:px-5", bodyClass)}>{children}</div>
    </section>
  );
}

export function GlassTooltip({ title, rows, foot }: { title: React.ReactNode; rows: { label: string; value: React.ReactNode; color?: string }[]; foot?: React.ReactNode }) {
  return (
    <div className="pointer-events-none min-w-[168px] rounded-[11px] border border-white/60 bg-white/80 px-3 py-2.5 text-[12px] shadow-[0_18px_44px_-16px_rgb(18_23_37/0.45),inset_0_1px_0_rgb(255_255_255/0.9)] ring-1 ring-ink/5 backdrop-blur-md">
      <p className="mb-1.5 font-medium text-ink">{title}</p>
      {rows.map((r) => (
        <p key={r.label} className="flex items-center justify-between gap-5 py-px text-muted">
          <span className="flex items-center gap-1.5">
            {r.color && <span className="size-2 rounded-[3px]" style={{ background: r.color }} aria-hidden />}
            {r.label}
          </span>
          <span className="font-mono tabular-nums text-ink">{r.value}</span>
        </p>
      ))}
      {foot && <div className="mt-1.5 border-t border-line pt-1.5 text-[11.5px] text-muted">{foot}</div>}
    </div>
  );
}

export function Legend({ items }: { items: { label: string; color: string; dashed?: boolean }[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-muted">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span aria-hidden className={cn("inline-block h-[3px] w-3 rounded-full", i.dashed && "h-0 border-t-2 border-dashed bg-transparent")} style={i.dashed ? { borderColor: i.color } : { background: i.color }} />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ Sparkline */
export function Sparkline({
  values,
  color = SERIES[0],
  width = 96,
  height = 28,
  label,
  area = true,
  domain,
  className,
}: {
  values: (number | null | undefined)[];
  color?: string;
  width?: number;
  height?: number;
  label: string;
  area?: boolean;
  domain?: [number, number];
  className?: string;
}) {
  const reduce = useReducedMotion();
  const [ref, seen] = useSeen<SVGSVGElement>("0px");
  const gid = useId().replace(/:/g, "");
  const { line, fill, last } = useMemo(() => {
    const pts = values.map((v, i) => ({ i, v: v ?? null }));
    const real = pts.filter((p) => p.v != null) as { i: number; v: number }[];
    if (real.length < 2) return { line: "", fill: "", last: null as null | { x: number; y: number } };
    const lo = domain?.[0] ?? Math.min(...real.map((p) => p.v));
    const hi = domain?.[1] ?? Math.max(...real.map((p) => p.v));
    const span = hi - lo || 1;
    const n = Math.max(1, values.length - 1);
    const x = (i: number) => 1 + (i / n) * (width - 2);
    const y = (v: number) => 2 + (1 - (v - lo) / span) * (height - 4);
    const d = real.map((p, k) => `${k ? "L" : "M"}${x(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join(" ");
    const f = `${d} L${x(real[real.length - 1].i).toFixed(1)},${height} L${x(real[0].i).toFixed(1)},${height} Z`;
    const lp = real[real.length - 1];
    return { line: d, fill: f, last: { x: x(lp.i), y: y(lp.v) } };
  }, [values, width, height, domain]);

  if (!line) return <span className={cn("inline-block text-[11px] text-muted", className)} style={{ width }}>—</span>;
  const draw = !reduce && seen;
  return (
    <svg ref={ref} width={width} height={height} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} className={cn("overflow-visible", className)}>
      <defs>
        <linearGradient id={`sg${gid}`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity={0.22} />
          <stop offset="100%" stopColor={color} stopOpacity={0} />
        </linearGradient>
      </defs>
      {area && <motion.path d={fill} fill={`url(#sg${gid})`} initial={{ opacity: 0 }} animate={{ opacity: seen || reduce ? 1 : 0 }} transition={{ duration: 0.6, delay: 0.3 }} />}
      <motion.path
        d={line}
        fill="none"
        stroke={color}
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={reduce ? false : { pathLength: 0 }}
        animate={{ pathLength: draw || reduce ? 1 : 0 }}
        transition={{ duration: 0.9, ease: EASE }}
      />
      {last && (
        <motion.circle cx={last.x} cy={last.y} r={2.2} fill={color} stroke="#fff" strokeWidth={1.2} initial={reduce ? false : { opacity: 0 }} animate={{ opacity: seen || reduce ? 1 : 0 }} transition={{ delay: 0.85 }} />
      )}
    </svg>
  );
}

/* ------------------------------------------------------------------ DeltaChip */
/**
 * Change vs the previous period. `good` says which direction is good for this metric, so a rise
 * in p95 reads red and a rise in uptime reads green. `mode="abs"` shows the absolute change
 * (percentage points for uptime); default shows the relative %.
 */
export function DeltaChip({
  kpi,
  good,
  mode = "pct",
  unit = "",
  digits = 1,
  className,
}: {
  kpi: Kpi | null | undefined;
  good: "up" | "down";
  mode?: "pct" | "abs";
  unit?: string;
  digits?: number;
  className?: string;
}) {
  const ch = kpi?.change;
  // Report snapshots carry no change_pct: derive it from change / previous.
  const chPct = kpi?.change_pct ?? (kpi?.change != null && kpi?.previous ? (kpi.change / Math.abs(kpi.previous)) * 100 : null);
  if (kpi?.previous == null || ch == null) {
    return <span className={cn("inline-flex items-center gap-0.5 rounded-full bg-[#eef0f4] px-1.5 py-px text-[11px] font-medium text-muted", className)}>no prior data</span>;
  }
  // A previous period with almost no data (e.g. 90d right after signup) makes "+107,864%". Under 10% of the
  // current value, a percentage comparison means nothing: show a neutral "new" instead.
  if (mode === "pct" && kpi.current != null && Math.abs(kpi.current) > 0 && Math.abs(kpi.previous) < Math.abs(kpi.current) * 0.1) {
    return (
      <span title="The previous period has too little data to compare with" className={cn("inline-flex items-center gap-0.5 rounded-full bg-[#eef0f4] px-1.5 py-px text-[11px] font-medium text-muted", className)}>
        new
      </span>
    );
  }
  const v = mode === "abs" ? ch : chPct;
  const flat = v == null || Math.abs(v) < (mode === "abs" ? 10 ** -digits / 2 : 0.05);
  const isGood = flat ? null : (ch > 0) === (good === "up");
  const Icon = flat ? Minus : ch > 0 ? ArrowUpRight : ArrowDownRight;
  const text = v == null ? (ch > 0 ? "new" : "—") : `${v > 0 ? "+" : ""}${Math.abs(v) >= 1000 ? Math.round(v).toLocaleString("en-US") : v.toFixed(digits)}${mode === "abs" ? unit : "%"}`;
  return (
    <span
      title={`Previous period: ${kpi.previous?.toLocaleString("en-US")}`}
      className={cn(
        "inline-flex items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 py-px font-mono text-[11px] font-medium tabular-nums",
        isGood === null ? "bg-[#eef0f4] text-muted" : isGood ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad",
        className,
      )}
    >
      <Icon className="size-3" aria-hidden />
      <span className="sr-only">{isGood === null ? "No change" : isGood ? "Better" : "Worse"} than previous period:</span>
      {text}
    </span>
  );
}

/* ------------------------------------------------------------------ GradeBadge */
const GRADE: Record<HealthGrade, { c1: string; c2: string; text: string; bg: string; word: string }> = {
  A: { c1: "#16845b", c2: "#17a78b", text: "text-ok", bg: "bg-ok-soft", word: "Excellent" },
  B: { c1: "#17a78b", c2: "#3859d6", text: "text-[#11806b]", bg: "bg-[#e6f6f2]", word: "Good" },
  C: { c1: "#d88a24", c2: "#f2a600", text: "text-[#a86513]", bg: "bg-warn-soft", word: "Fair" },
  D: { c1: "#e0703c", c2: "#d88a24", text: "text-[#b4532a]", bg: "bg-[#fdeee6]", word: "Poor" },
  F: { c1: "#d94b4b", c2: "#e0703c", text: "text-bad", bg: "bg-bad-soft", word: "Failing" },
};
/** Health score parts and their maximum points (see docs/analytics-api.md). */
export const HEALTH_PARTS = [
  { k: "uptime", label: "Uptime", max: 40 },
  { k: "latency", label: "Latency", max: 30 },
  { k: "degraded", label: "Slow checks", max: 10 },
  { k: "incidents", label: "Incidents", max: 10 },
  { k: "changes", label: "API stability", max: 10 },
] as const;

/** Hint shown when percentiles come from hourly rollups. */
export function RollupHint({ source }: { source?: string | null }) {
  if (source !== "rollup_hourly") return null;
  return (
    <span className="inline-flex items-center rounded-full border border-line bg-bg px-1.5 py-px text-[11px] text-muted" title="Percentiles for 7–90 day ranges are interpolated from hourly latency bins (usually within ~5%). Counts, uptime and averages are exact.">
      ≈ percentiles estimated from hourly rollups
    </span>
  );
}

export const gradeWord = (g: HealthGrade | null | undefined) => (g ? GRADE[g]?.word : "No data");

/** Letter grade inside a gradient ring that fills to the health score. */
export function GradeBadge({
  grade,
  score,
  size = "md",
  className,
  components,
}: {
  grade: HealthGrade | null | undefined;
  score?: number | null;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
  /** When given, hover / focus shows the score breakdown. */
  components?: HealthComponents | null;
}) {
  const [pop, setPop] = useState<{ x: number; y: number } | null>(null);
  const reduce = useReducedMotion();
  const [ref, seen] = useSeen<HTMLSpanElement>("0px");
  const gid = useId().replace(/:/g, "");
  const px = { sm: 30, md: 40, lg: 56, xl: 84 }[size];
  const sw = { sm: 3, md: 3.5, lg: 4.5, xl: 6 }[size];
  const r = (px - sw) / 2;
  const circ = 2 * Math.PI * r;
  const g = grade ? GRADE[grade] : null;
  const frac = Math.max(0, Math.min(1, (score ?? 0) / 100));
  const open = (e: React.SyntheticEvent<HTMLElement>) => {
    if (!components) return;
    const r = e.currentTarget.getBoundingClientRect();
    setPop({ x: r.left + r.width / 2, y: r.bottom + 6 });
  };
  const badge = (
    <span
      ref={ref}
      role="img"
      aria-label={grade ? `Health grade ${grade} (${g?.word})${score != null ? `, score ${score.toFixed(0)} of 100` : ""}` : "No health grade yet"}
      className={cn("relative inline-grid shrink-0 place-items-center", className)}
      style={{ width: px, height: px }}
    >
      <svg width={px} height={px} className="absolute inset-0 -rotate-90" aria-hidden>
        <defs>
          <linearGradient id={`gb${gid}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor={g?.c1 ?? "#b6bcc8"} />
            <stop offset="100%" stopColor={g?.c2 ?? "#b6bcc8"} />
          </linearGradient>
        </defs>
        <circle cx={px / 2} cy={px / 2} r={r} fill="none" stroke="#eef0f4" strokeWidth={sw} />
        <motion.circle
          cx={px / 2}
          cy={px / 2}
          r={r}
          fill="none"
          stroke={`url(#gb${gid})`}
          strokeWidth={sw}
          strokeLinecap="round"
          strokeDasharray={circ}
          initial={reduce ? false : { strokeDashoffset: circ }}
          animate={{ strokeDashoffset: seen || reduce ? circ * (1 - frac) : circ }}
          transition={{ duration: 1.1, ease: EASE, delay: 0.1 }}
        />
      </svg>
      <span
        className={cn(
          "grid place-items-center rounded-full font-semibold tracking-tight",
          g ? [g.bg, g.text] : "bg-[#eef0f4] text-muted",
          { sm: "size-[20px] text-[11px]", md: "size-[28px] text-[13.5px]", lg: "size-[40px] text-[19px]", xl: "size-[62px] text-[30px]" }[size],
        )}
        aria-hidden
      >
        {grade ?? "–"}
      </span>
    </span>
  );
  if (!components) return badge;
  return (
    <span tabIndex={0} className="inline-flex rounded-full" onMouseEnter={open} onMouseLeave={() => setPop(null)} onFocus={open} onBlur={() => setPop(null)} onClick={(e) => e.stopPropagation()}>
      {badge}
      {pop &&
        typeof document !== "undefined" &&
        createPortal(
          <div className="pointer-events-none fixed z-[80] -translate-x-1/2" style={{ left: Math.max(130, Math.min(pop.x, window.innerWidth - 130)), top: pop.y }} role="tooltip">
            <GlassTooltip
              title={
                <span>
                  Grade {grade ?? "–"} · {gradeWord(grade)} <span className="font-mono text-muted">{score?.toFixed(1) ?? "—"}/100</span>
                </span>
              }
              rows={HEALTH_PARTS.map((p) => ({ label: p.label, value: `${(components as Record<string, number | undefined>)[p.k]?.toFixed(1) ?? "—"} / ${p.max}` }))}
              foot={components.latency_ratio != null ? `p95 is ${(components.latency_ratio * 100).toFixed(0)}% of the response-time target` : undefined}
            />
          </div>,
          document.body,
        )}
    </span>
  );
}

/* ------------------------------------------------------------------ Bar meter */
export function Meter({ value, max = 100, color, label, className, delay = 0 }: { value: number | null | undefined; max?: number; color: string; label: string; className?: string; delay?: number }) {
  const reduce = useReducedMotion();
  const [ref, seen] = useSeen<HTMLDivElement>("0px");
  const f = value == null ? 0 : Math.max(0, Math.min(1, value / max));
  return (
    <div ref={ref} role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value ?? undefined} className={cn("h-1.5 overflow-hidden rounded-full bg-[#eef0f4]", className)}>
      <motion.div
        className="h-full origin-left rounded-full"
        style={{ background: color }}
        initial={reduce ? false : { scaleX: 0 }}
        animate={{ scaleX: seen || reduce ? f : 0 }}
        transition={{ duration: 0.9, ease: EASE, delay }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ Donut */
export type DonutDatum = { label: string; value: number; color: string; icon?: typeof Minus };
export function Donut({ data, center, centerSub, label, size = 148 }: { data: DonutDatum[]; center: React.ReactNode; centerSub?: string; label: string; size?: number }) {
  const reduce = useReducedMotion();
  const [ref, seen] = useSeen<HTMLDivElement>();
  const [hover, setHover] = useState<number | null>(null);
  const total = data.reduce((a, d) => a + d.value, 0);
  const sw = 16;
  const r = (size - sw) / 2;
  const circ = 2 * Math.PI * r;
  const gap = data.filter((d) => d.value > 0).length > 1 ? 2.5 : 0;
  const lens = data.map((d) => (total ? (d.value / total) * circ : 0));
  const arcs = data.map((d, i) => ({ ...d, start: lens.slice(0, i).reduce((x, y) => x + y, 0), len: Math.max(0, lens[i] - gap) }));
  const summary = `${label}: ${data.map((d) => `${d.label} ${total ? ((d.value / total) * 100).toFixed(1) : 0}%`).join(", ")}`;
  return (
    <div ref={ref} className="flex flex-col items-center gap-4">
      <div className="relative shrink-0" style={{ width: size, height: size }} role="img" aria-label={summary}>
        <svg width={size} height={size} className="-rotate-90" aria-hidden>
          <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="#eef0f4" strokeWidth={sw} />
          {arcs.map((a, i) =>
            a.len > 0 ? (
              <motion.circle
                key={a.label}
                cx={size / 2}
                cy={size / 2}
                r={r}
                fill="none"
                stroke={a.color}
                strokeWidth={hover === i ? sw + 3 : sw}
                strokeDasharray={`${a.len} ${circ}`}
                strokeDashoffset={-a.start}
                initial={reduce ? false : { opacity: 0, strokeDasharray: `0 ${circ}` }}
                animate={{ opacity: seen || reduce ? (hover == null || hover === i ? 1 : 0.35) : 0, strokeDasharray: seen || reduce ? `${a.len} ${circ}` : `0 ${circ}` }}
                transition={{ duration: 0.8, ease: EASE, delay: reduce ? 0 : 0.08 * i }}
                onMouseEnter={() => setHover(i)}
                onMouseLeave={() => setHover(null)}
                style={{ cursor: "default", transition: "stroke-width 160ms" }}
              />
            ) : null,
          )}
        </svg>
        <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
          <div>
            <p className="font-mono text-[19px] font-semibold tabular-nums tracking-tight text-ink">
              {hover != null && total ? `${((data[hover].value / total) * 100).toFixed(1)}%` : center}
            </p>
            <p className="max-w-[90px] truncate text-[11px] text-muted">{hover != null ? data[hover].label : centerSub}</p>
          </div>
        </div>
      </div>
      <ul className="w-full min-w-0 flex-1 space-y-1">
        {data.map((d, i) => {
          const Icon = d.icon;
          return (
            <li
              key={d.label}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              className={cn("flex items-center justify-between gap-3 rounded-[7px] px-2 py-1 text-[12.5px] transition-colors", hover === i && "bg-[#f3f5fa]")}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: d.color }} aria-hidden />
                {Icon && <Icon className="size-3.5 shrink-0 text-muted" aria-hidden />}
                <span className="truncate text-ink">{d.label}</span>
              </span>
              <span className="shrink-0 font-mono text-[12px] tabular-nums text-muted">
                {compact(d.value)} <span className="text-ink">{total ? `${((d.value / total) * 100).toFixed(1)}%` : "—"}</span>
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/* ------------------------------------------------------------------ SLA meter */
export const SLA_TARGETS = [99, 99.5, 99.9, 99.95] as const;

export function SlaMeter({ sla, target, onTarget, compactLayout }: { sla: SlaBlock | null | undefined; target?: number; onTarget?: (t: number) => void; compactLayout?: boolean }) {
  const reduce = useReducedMotion();
  const id = useId();
  if (!sla) return <p className="text-[13px] text-muted">No SLA data for this period.</p>;
  const met = sla.met;
  const allowed = sla.allowed_downtime_seconds ?? 0;
  const actual = sla.actual_downtime_seconds ?? 0;
  const used = sla.error_budget_used_pct;
  const over = used != null && used > 100;
  const StatusIcon = met == null ? Minus : met ? CheckCircle2 : XCircle;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-2">
          <span className={cn("font-mono text-[30px] font-semibold leading-none tabular-nums tracking-[-0.03em]", met == null ? "text-muted" : met ? "text-ok" : "text-bad")}>
            <AnimatedValue value={pct(sla.achieved_pct, 3)} />
          </span>
          <span className="text-[12.5px] text-muted">
            time up (worst API) vs <span className="font-mono text-ink">{sla.target_pct}%</span> target
          </span>
        </div>
        <span
          className={cn(
            "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-semibold",
            met == null ? "bg-[#eef0f4] text-muted" : met ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad",
          )}
        >
          <StatusIcon className="size-3.5" aria-hidden /> {met == null ? "No data" : met ? "SLA met" : "SLA missed"}
        </span>
      </div>

      {onTarget && (
        <div role="radiogroup" aria-label="SLA target" className="inline-flex w-fit rounded-[9px] border border-line bg-bg p-0.5">
          {SLA_TARGETS.map((t) => (
            <button
              key={t}
              role="radio"
              aria-checked={target === t}
              onClick={() => onTarget(t)}
              className={cn("relative h-7 rounded-[7px] px-2.5 font-mono text-[12px] font-medium tabular-nums transition-colors", target === t ? "text-white" : "text-muted hover:text-ink")}
            >
              {target === t && (
                <motion.span layoutId={`sla-${id}`} className="absolute inset-0 rounded-[7px] bg-accent shadow-[0_2px_8px_-2px_rgb(56_89_214/0.6)]" transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 36 }} />
              )}
              <span className="relative">{t}%</span>
            </button>
          ))}
        </div>
      )}

      <div className={cn("grid gap-4", !compactLayout && "sm:grid-cols-2")}>
        <div>
          <div className="mb-1.5 flex items-baseline justify-between text-[12px]">
            <span className="text-muted">Downtime used (worst API)</span>
            <span className="font-mono tabular-nums text-ink">
              {dur(actual)} <span className="text-muted">of {dur(allowed)} allowed</span>
            </span>
          </div>
          <Meter value={actual} max={Math.max(allowed, 1)} color={actual > allowed ? STATUS.bad : actual > allowed * 0.75 ? STATUS.warn : STATUS.ok} label="Downtime used against the allowed downtime" className="h-2.5" />
        </div>
        <div>
          <div className="mb-1.5 flex items-baseline justify-between text-[12px]">
            <span className="flex items-center gap-1 text-muted">
              {over && <AlertTriangle className="size-3 text-bad" aria-hidden />} Error budget burn
            </span>
            <span className={cn("font-mono tabular-nums", over ? "text-bad" : "text-ink")}>
              {used == null ? "—" : `${used.toFixed(0)}%`}
              <span className="text-muted"> · {sla.error_budget_remaining_seconds != null && sla.error_budget_remaining_seconds < 0 ? `${dur(-sla.error_budget_remaining_seconds)} over` : `${dur(sla.error_budget_remaining_seconds)} left`}</span>
            </span>
          </div>
          <div className="relative">
            <Meter value={Math.min(used ?? 0, 100)} color={over ? "linear-gradient(90deg,#d88a24,#d94b4b)" : used != null && used > 75 ? STATUS.warn : "linear-gradient(90deg,#17a78b,#3859d6)"} label="Error budget used" className="h-2.5" />
          </div>
        </div>
      </div>
      {sla.monitors_total != null && (
        <p className="text-[12px] text-muted">
          <span className="font-mono text-ink">{sla.monitors_meeting_target ?? 0}</span> of <span className="font-mono text-ink">{sla.monitors_total}</span> endpoints met the target
          {sla.worst_monitor_downtime_seconds ? (
            <>
              {" "}
              · worst endpoint down <span className="font-mono text-ink">{dur(sla.worst_monitor_downtime_seconds)}</span>
            </>
          ) : null}
        </p>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ KPI tile */
export function KpiTile({
  label,
  value,
  kpi,
  good,
  mode,
  unit,
  spark,
  sparkColor,
  icon: Icon,
  tone,
  sub,
  sparkDomain,
}: {
  label: string;
  value: string;
  kpi?: Kpi | null;
  good?: "up" | "down";
  mode?: "pct" | "abs";
  unit?: string;
  spark?: (number | null)[];
  sparkColor?: string;
  icon?: typeof Minus;
  tone?: "ok" | "warn" | "bad";
  sub?: React.ReactNode;
  sparkDomain?: [number, number];
}) {
  return (
    <div className="surface-elevated surface-lift group relative h-full min-w-0 overflow-hidden rounded-[14px] border border-line/90 px-4 pb-3 pt-3.5">
      <span aria-hidden className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-accent/35 to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
      <p className="flex items-center gap-1.5 text-[12px] font-medium text-muted">
        {Icon && <Icon className="size-3.5" aria-hidden />}
        {label}
      </p>
      <div className="mt-1.5 flex items-end justify-between gap-2">
        <p className={cn("whitespace-nowrap font-mono text-[23px] font-semibold leading-none tabular-nums tracking-[-0.03em] text-ink", tone && TONE_TEXT[tone])}>
          <AnimatedValue value={value} />
        </p>
        {spark && spark.length > 1 && <Sparkline values={spark} color={sparkColor} width={72} height={26} label={`${label} trend`} domain={sparkDomain} className="hidden sm:block" />}
      </div>
      <div className="mt-2 flex min-h-[18px] items-center gap-1.5 text-[11.5px] text-muted">
        {kpi !== undefined && good && <DeltaChip kpi={kpi} good={good} mode={mode} unit={unit} digits={mode === "abs" ? 2 : 1} />}
        {sub && <span className="truncate">{sub}</span>}
      </div>
    </div>
  );
}

/** Status-coded HTTP class colours (status job; always shown with the class text). */
export const CLASS_COLOR: Record<string, string> = { "2xx": STATUS.ok, "3xx": STATUS.info, "4xx": STATUS.warn, "5xx": STATUS.bad, other: STATUS.muted, none: STATUS.muted, no_response: STATUS.muted };

/** Incident severity / status chip: icon + text. */
export function SeverityChip({ severity }: { severity: string }) {
  const major = severity === "major" || severity === "critical" || severity === "breaking";
  const Icon = major ? XCircle : AlertTriangle;
  return (
    <span className={cn("inline-flex items-center gap-1 rounded-full px-1.5 py-px text-[11px] font-medium capitalize", major ? "bg-bad-soft text-bad" : "bg-warn-soft text-[#a86513]")}>
      <Icon className="size-3" aria-hidden /> {severity}
    </span>
  );
}

/** Small loading veil for in-place refreshes (keeps the stale data visible). */
export function RefreshVeil({ on }: { on: boolean }) {
  return (
    <div aria-hidden className={cn("pointer-events-none fixed inset-x-0 top-0 z-50 h-0.5 overflow-hidden transition-opacity", on ? "opacity-100" : "opacity-0")}>
      <div className="h-full w-full animate-[pb-sweep_1.1s_ease-in-out_infinite] bg-gradient-to-r from-transparent via-accent to-transparent" />
    </div>
  );
}
