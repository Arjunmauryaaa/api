"use client";
/**
 * Overview widget: "Live checks". A flat 2D flow that shows how monitoring works, built from real
 * monitor data: request packets travel from the Pulseboard probe to each monitored endpoint and a
 * response packet returns, coloured by that monitor's real status, with its latest latency.
 * SVG + motion (transform/opacity only). Paused off-screen; static under reduced motion.
 */
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { ArrowUpRight, Radio } from "lucide-react";
import { useMemo, useRef } from "react";
import { useApi } from "@/lib/api";
import { fmtMs, timeAgo } from "@/lib/format";
import type { MonitorSummary } from "@/lib/types";
import { cn } from "@/lib/cn";
import { useActive } from "./visibility";

type Status = MonitorSummary["status"];

const COLOR: Record<Status, string> = {
  operational: "#2fbf86",
  degraded: "#f0a43a",
  down: "#f05b5b",
  paused: "#8a93a6",
  pending: "#8da3ff",
};
const LABEL: Record<Status, string> = { operational: "Operational", degraded: "Degraded", down: "Down", paused: "Paused", pending: "Pending" };
const ORDER: Record<Status, number> = { down: 0, degraded: 1, operational: 2, pending: 3, paused: 4 };

const W = 640;
const ROW = 46;
const PAD = 26;
const PROBE_X = 64;
const NODE_X = 392;
const MAX_ROWS = 7;

/** Sample a cubic bezier into keyframes so packets move with transforms only. */
function sample(x0: number, y0: number, x1: number, y1: number, n = 24) {
  const cx = (x0 + x1) / 2;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const mt = 1 - t;
    xs.push(mt * mt * mt * x0 + 3 * mt * mt * t * cx + 3 * mt * t * t * cx + t * t * t * x1);
    ys.push(mt * mt * mt * y0 + 3 * mt * mt * t * y0 + 3 * mt * t * t * y1 + t * t * t * y1);
  }
  return { xs, ys };
}

function pathD(x0: number, y0: number, x1: number, y1: number) {
  const cx = (x0 + x1) / 2;
  return `M${x0},${y0} C${cx},${y0} ${cx},${y1} ${x1},${y1}`;
}

function Packets({ y0, y1, status, delay }: { y0: number; y1: number; status: Status; delay: number }) {
  const out = useMemo(() => sample(PROBE_X, y0, NODE_X, y1), [y0, y1]);
  const back = useMemo(() => ({ xs: [...out.xs].reverse(), ys: [...out.ys].reverse() }), [out]);
  const cycle = status === "down" ? 2.4 : 3.2;
  const common = { duration: cycle, repeat: Infinity, delay, ease: "linear" as const };
  // Request: first ~42% of the cycle; response: ~55%–97%.
  const n = out.xs.length;
  const reqTimes = out.xs.map((_, i) => (i / (n - 1)) * 0.42);
  const resTimes = back.xs.map((_, i) => 0.55 + (i / (n - 1)) * 0.42);
  return (
    <>
      <motion.circle
        r={3.2}
        cx={0}
        cy={0}
        fill="#b7c5ff"
        initial={{ opacity: 0 }}
        animate={{ x: [...out.xs, out.xs[n - 1]], y: [...out.ys, out.ys[n - 1]], opacity: [0, ...Array(n - 2).fill(1), 0, 0] }}
        transition={{ ...common, times: [...reqTimes, 1] }}
        style={{ filter: "drop-shadow(0 0 4px rgb(141 163 255 / 0.9))" }}
      />
      <motion.circle
        r={status === "down" ? 3 : 3.6}
        cx={0}
        cy={0}
        fill={COLOR[status]}
        initial={{ opacity: 0 }}
        animate={{ x: [back.xs[0], ...back.xs], y: [back.ys[0], ...back.ys], opacity: [0, 0, ...Array(n - 2).fill(1), 0] }}
        transition={{ ...common, times: [0, ...resTimes] }}
        style={{ filter: `drop-shadow(0 0 5px ${COLOR[status]})` }}
      />
      {/* Node flash when the request arrives. */}
      <motion.circle
        cx={NODE_X}
        cy={y1}
        r={7}
        fill="none"
        stroke={COLOR[status]}
        strokeWidth={1.5}
        initial={{ opacity: 0, scale: 1 }}
        animate={{ opacity: [0, 0, 0.9, 0], scale: [1, 1, 1, 2.4] }}
        transition={{ ...common, times: [0, 0.42, 0.44, 0.7] }}
        style={{ transformBox: "fill-box", transformOrigin: "center" }}
      />
    </>
  );
}

export function ApiNetwork({ className }: { className?: string }) {
  const reduce = useReducedMotion();
  const box = useRef<HTMLDivElement>(null);
  const active = useActive(box);
  const res = useApi<MonitorSummary[]>("/monitors", { page_size: 100 }, { refreshMs: 30000 });
  const monitors = useMemo(() => res.data ?? [], [res.data]);
  const rows = useMemo(() => [...monitors].sort((a, b) => ORDER[a.status] - ORDER[b.status]).slice(0, MAX_ROWS), [monitors]);
  const counts = useMemo(() => {
    const c: Record<Status, number> = { operational: 0, degraded: 0, down: 0, paused: 0, pending: 0 };
    for (const m of monitors) c[m.status] = (c[m.status] ?? 0) + 1;
    return c;
  }, [monitors]);

  const H = Math.max(rows.length, 3) * ROW + PAD * 2;
  const yOf = (i: number) => PAD + ROW / 2 + i * ROW + ((Math.max(rows.length, 3) - rows.length) * ROW) / 2;
  const probeY = H / 2;
  const animate = !reduce && active;

  return (
    <section
      className={cn(
        "relative overflow-hidden rounded-[14px] border border-[#222a3d] bg-[#0f1424] text-side-ink shadow-[0_1px_0_rgb(255_255_255/0.06)_inset,0_24px_60px_-28px_rgb(15_20_36/0.8)]",
        className,
      )}
      aria-label="Live checks"
    >
      <div aria-hidden className="pointer-events-none absolute inset-0 bg-[radial-gradient(420px_240px_at_12%_50%,rgb(56_89_214/0.32),transparent_70%)]" />
      <div aria-hidden className="auth-grid pointer-events-none absolute inset-0 opacity-50" />

      <div className="relative flex flex-wrap items-start justify-between gap-3 px-4 pt-4">
        <div>
          <h2 className="flex items-center gap-2 text-[14px] font-semibold text-white">
            <Radio className="size-4 text-[#8da3ff]" aria-hidden /> Live checks
          </h2>
          <p className="mt-0.5 text-[12px] text-side-muted">Requests go out from the probe; responses come back coloured by each API&apos;s real status.</p>
        </div>
        <ul className="flex flex-wrap gap-x-3 gap-y-1 text-[11.5px]" aria-label="Status counts">
          {(["operational", "degraded", "down", "paused"] as const).map((s) => (
            <li key={s} className="flex items-center gap-1.5 text-side-muted">
              <span className={cn("size-2 rounded-full", s === "down" && counts.down > 0 && "dot-ping")} style={{ background: COLOR[s], color: COLOR[s] }} aria-hidden />
              {LABEL[s]} <span className="font-mono tabular-nums text-white">{counts[s]}</span>
            </li>
          ))}
        </ul>
      </div>

      <div ref={box} className="relative px-2 pb-3 pt-1">
        {res.error && !res.data ? (
          <p className="grid h-[240px] place-items-center text-[13px] text-side-muted">Couldn&apos;t load monitors.</p>
        ) : !res.data ? (
          <div className="flex h-[240px] flex-col justify-center gap-4 px-4" aria-busy aria-label="Loading">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-3 rounded bg-white/[0.06]" style={{ width: `${70 - i * 12}%` }} />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="grid h-[240px] place-items-center text-center">
            <div>
              <p className="text-[13px] text-side-muted">No monitors yet: nothing to check.</p>
              <Link href="/app/monitors/new" className="mt-2 inline-block text-[13px] font-medium text-[#8da3ff] hover:underline">
                Add your first monitor
              </Link>
            </div>
          </div>
        ) : (
          <div className="relative">
            <svg viewBox={`0 0 ${W} ${H}`} className="block h-auto w-full" aria-hidden>
              <defs>
                <radialGradient id="probe-glow">
                  <stop offset="0%" stopColor="#3859d6" stopOpacity="0.55" />
                  <stop offset="100%" stopColor="#3859d6" stopOpacity="0" />
                </radialGradient>
              </defs>
              {rows.map((m, i) => (
                <path
                  key={`p${m.id}`}
                  d={pathD(PROBE_X, probeY, NODE_X, yOf(i))}
                  fill="none"
                  stroke={m.status === "paused" ? "#8a93a6" : COLOR[m.status]}
                  strokeOpacity={m.status === "paused" ? 0.25 : 0.28}
                  strokeWidth={1.25}
                  strokeDasharray={m.status === "paused" ? "3 5" : undefined}
                />
              ))}
              <circle cx={PROBE_X} cy={probeY} r={40} fill="url(#probe-glow)" />
              {animate && (
                <motion.circle
                  cx={PROBE_X}
                  cy={probeY}
                  r={18}
                  fill="none"
                  stroke="#8da3ff"
                  strokeWidth={1}
                  initial={{ scale: 1, opacity: 0.6 }}
                  animate={{ scale: 1.9, opacity: 0 }}
                  transition={{ duration: 2.2, repeat: Infinity, ease: "easeOut" }}
                  style={{ transformBox: "fill-box", transformOrigin: "center" }}
                />
              )}
              <circle cx={PROBE_X} cy={probeY} r={16} fill="#3859d6" stroke="#8da3ff" strokeOpacity={0.6} />
              <path
                d={`M${PROBE_X - 8},${probeY + 1} h3 l2,-5 l3,9 l2.5,-6 l1.5,2 h4`}
                fill="none"
                stroke="#fff"
                strokeWidth={1.8}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {animate &&
                rows.map((m, i) =>
                  m.status === "paused" ? null : <Packets key={`k${m.id}-${m.status}`} y0={probeY} y1={yOf(i)} status={m.status} delay={i * 0.38} />,
                )}
              {rows.map((m, i) => (
                <g key={`n${m.id}`}>
                  {m.status === "down" && <circle cx={NODE_X} cy={yOf(i)} r={11} fill={COLOR.down} fillOpacity={0.18} />}
                  <circle cx={NODE_X} cy={yOf(i)} r={6} fill={COLOR[m.status]} stroke="#0f1424" strokeWidth={2} />
                </g>
              ))}
            </svg>
            {/* HTML labels keep text crisp and legible at every width. */}
            <span
              className="absolute -translate-x-1/2 text-[10.5px] font-medium uppercase tracking-wide text-side-muted max-sm:hidden"
              style={{ left: `${(PROBE_X / W) * 100}%`, top: `calc(${((probeY + 34) / H) * 100}%)` }}
            >
              Probe
            </span>
            <ul className="absolute inset-y-0 right-2" style={{ left: `calc(${(NODE_X / W) * 100}% + 14px)` }}>
              {rows.map((m, i) => (
                <li key={m.id} className="absolute inset-x-0 -translate-y-1/2" style={{ top: `${(yOf(i) / H) * 100}%` }}>
                  <Link href={`/app/monitors/${m.id}`} className="group flex min-w-0 items-center gap-2 rounded-[7px] px-1.5 py-0.5 transition-colors hover:bg-white/[0.05]">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[12.5px] font-medium text-white group-hover:text-[#b7c5ff]">{m.name}</span>
                      <span className="block truncate font-mono text-[11px] text-side-muted">
                        <span className="font-semibold" style={{ color: COLOR[m.status] }}>
                          {m.status === "paused" ? "paused" : m.last_status_code ?? (m.status === "down" ? "error" : "—")}
                        </span>
                        {m.status !== "paused" && <> · {fmtMs(m.last_latency_ms)}</>}
                        {m.last_checked_at && <span className="max-sm:hidden"> · {timeAgo(m.last_checked_at)}</span>}
                      </span>
                    </span>
                    <ArrowUpRight className="size-3.5 shrink-0 text-side-muted opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
        {monitors.length > rows.length && (
          <p className="px-2 pt-1 text-right text-[11.5px] text-side-muted">
            Showing {rows.length} of {monitors.length} (failing first) ·{" "}
            <Link href="/app/monitors" className="font-medium text-[#8da3ff] hover:underline">
              All monitors
            </Link>
          </p>
        )}
      </div>
      <p className="sr-only">
        {counts.operational} operational, {counts.degraded} degraded, {counts.down} down, {counts.paused} paused.
      </p>
    </section>
  );
}
