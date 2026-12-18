"use client";
/**
 * Restrained charts: one accent for latency, ok/warn/bad for outcome stacks, light gridlines,
 * mono tabular axis labels. Every chart has a title, a hover tooltip and a screen-reader table.
 */
import { useReducedMotion } from "motion/react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cn } from "@/lib/cn";
import { fmtDateTime, fmtMs } from "@/lib/format";
import type { SeriesPoint } from "@/lib/types";
import { SkeletonBlock } from "@/components/app/ui";

const C = {
  accent: "#3859d6",
  ok: "#16845b",
  warn: "#d88a24",
  bad: "#d94b4b",
  grid: "#eef0f4",
  axis: "#8f98ab",
  muted: "#b6bcc8",
};
const tick = { fill: C.axis, fontSize: 11, fontFamily: "var(--font-mono)" };

function tickTime(bucket: "hour" | "day") {
  return (t: string) =>
    bucket === "hour" ? fmtDateTime(t, { month: undefined, day: undefined }) : fmtDateTime(t, { hour: undefined, minute: undefined });
}

export function ChartFrame({
  title,
  description,
  children,
  className,
  legend,
}: {
  title: string;
  description?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  legend?: React.ReactNode;
}) {
  return (
    <figure className={cn("min-w-0 surface-elevated rounded-[12px] border border-line", className)}>
      <figcaption className="flex flex-wrap items-start justify-between gap-2 px-4 pt-3.5">
        <div>
          <p className="text-[13.5px] font-semibold text-ink">{title}</p>
          {description && <p className="mt-0.5 text-[12px] text-muted">{description}</p>}
        </div>
        {legend}
      </figcaption>
      <div className="px-2 pb-3 pt-2">{children}</div>
    </figure>
  );
}

function ChartEmpty({ text, height }: { text: string; height: number }) {
  return (
    <div className="grid place-items-center text-[12.5px] text-muted" style={{ height }}>
      {text}
    </div>
  );
}

export function ChartSkeleton({ height = 220, title }: { height?: number; title?: string }) {
  return (
    <div className="surface-elevated rounded-[12px] border border-line p-4" aria-busy aria-label={title ? `Loading ${title}` : "Loading chart"}>
      <SkeletonBlock className="mb-4 h-3.5 w-32" />
      <div className="skeleton-sweep rounded-[8px]" style={{ height }} />
    </div>
  );
}

type TipRow = { label: string; value: string; color?: string };
function TooltipBox({ title, rows }: { title: string; rows: TipRow[] }) {
  return (
    <div className="rounded-[10px] border border-line bg-surface/95 px-3 py-2 text-[12px] shadow-[0_16px_40px_-14px_rgb(18_23_37/0.35)] backdrop-blur">
      <p className="mb-1 font-medium text-ink">{title}</p>
      {rows.map((r) => (
        <p key={r.label} className="flex items-center justify-between gap-4 text-muted">
          <span className="flex items-center gap-1.5">
            {r.color && <span className="inline-block size-2 rounded-[2px]" style={{ background: r.color }} aria-hidden />}
            {r.label}
          </span>
          <span className="font-mono tabular-nums text-ink">{r.value}</span>
        </p>
      ))}
    </div>
  );
}

function SrTable({ caption, head, rows }: { caption: string; head: string[]; rows: (string | number)[][] }) {
  return (
    <div className="sr-only">
      <table>
        <caption>{caption}</caption>
        <thead>
          <tr>
            {head.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function LegendItems({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="flex flex-wrap items-center gap-3 text-[12px] text-muted" aria-label="Legend">
      {items.map((i) => (
        <li key={i.label} className="flex items-center gap-1.5">
          <span className="inline-block size-2.5 rounded-[3px]" style={{ background: i.color }} aria-hidden />
          {i.label}
        </li>
      ))}
    </ul>
  );
}

/** Average response time per bucket (single accent series, no legend). */
export function LatencyChart({ series, bucket, height = 220, title = "Response time", description }: { series: SeriesPoint[]; bucket: "hour" | "day"; height?: number; title?: string; description?: string }) {
  const reduce = useReducedMotion();
  const has = series.some((p) => p.avg_latency_ms != null);
  const fmt = tickTime(bucket);
  return (
    <ChartFrame title={title} description={description ?? `Average per ${bucket}`}>
      {!has ? (
        <ChartEmpty text="No checks in this range yet." height={height} />
      ) : (
        <div role="img" aria-label={`${title}, average response time per ${bucket}`}>
          <ResponsiveContainer width="100%" height={height}>
            <AreaChart data={series} margin={{ top: 8, right: 12, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="lat-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={C.accent} stopOpacity={0.28} />
                  <stop offset="100%" stopColor={C.accent} stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid vertical={false} stroke={C.grid} />
              <XAxis dataKey="time" tickFormatter={fmt} tick={tick} tickLine={false} axisLine={{ stroke: C.grid }} minTickGap={28} />
              <YAxis tick={tick} tickLine={false} axisLine={false} width={56} tickFormatter={(v: number) => `${v} ms`} />
              <Tooltip
                cursor={{ stroke: C.axis, strokeDasharray: "3 3" }}
                content={({ active, payload, label }) =>
                  active && payload?.length ? (
                    <TooltipBox title={fmtDateTime(String(label))} rows={[{ label: "Avg latency", value: fmtMs(payload[0].value as number), color: C.accent }]} />
                  ) : null
                }
              />
              <Area
                type="monotone"
                dataKey="avg_latency_ms"
                stroke={C.accent}
                strokeWidth={2}
                fill="url(#lat-fill)"
                fillOpacity={1}
                connectNulls
                isAnimationActive={!reduce}
                animationDuration={700} animationEasing="ease-out"
                activeDot={{ r: 4, stroke: "#fff", strokeWidth: 2 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      )}
      <SrTable caption={title} head={["Time", "Average latency"]} rows={series.map((p) => [fmtDateTime(p.time), fmtMs(p.avg_latency_ms)])} />
    </ChartFrame>
  );
}

/** Stacked check outcomes per bucket (up / degraded / down). */
export function OutcomesChart({ series, bucket, height = 220, title = "Check outcomes" }: { series: SeriesPoint[]; bucket: "hour" | "day"; height?: number; title?: string }) {
  const reduce = useReducedMotion();
  const has = series.some((p) => p.up + p.degraded + p.down > 0);
  const fmt = tickTime(bucket);
  return (
    <ChartFrame
      title={title}
      description={`Checks per ${bucket}`}
      legend={
        <LegendItems
          items={[
            { label: "Up", color: C.ok },
            { label: "Degraded", color: C.warn },
            { label: "Down", color: C.bad },
          ]}
        />
      }
    >
      {!has ? (
        <ChartEmpty text="No checks in this range yet." height={height} />
      ) : (
        <div role="img" aria-label={`${title}: up, degraded and down checks per ${bucket}`}>
          <ResponsiveContainer width="100%" height={height}>
            <BarChart data={series} margin={{ top: 8, right: 12, bottom: 0, left: 0 }} barCategoryGap="18%">
              <CartesianGrid vertical={false} stroke={C.grid} />
              <XAxis dataKey="time" tickFormatter={fmt} tick={tick} tickLine={false} axisLine={{ stroke: C.grid }} minTickGap={28} />
              <YAxis tick={tick} tickLine={false} axisLine={false} width={40} allowDecimals={false} />
              <Tooltip
                cursor={{ fill: "#f3f4f7" }}
                content={({ active, payload, label }) => {
                  if (!active || !payload?.length) return null;
                  const p = payload[0].payload as SeriesPoint;
                  return (
                    <TooltipBox
                      title={fmtDateTime(String(label))}
                      rows={[
                        { label: "Up", value: String(p.up), color: C.ok },
                        { label: "Degraded", value: String(p.degraded), color: C.warn },
                        { label: "Down", value: String(p.down), color: C.bad },
                        { label: "Uptime", value: p.uptime_pct == null ? "—" : `${p.uptime_pct.toFixed(2)}%` },
                      ]}
                    />
                  );
                }}
              />
              <Bar dataKey="up" stackId="o" fill={C.ok} stroke="#fff" strokeWidth={1} isAnimationActive={!reduce} animationDuration={700} animationEasing="ease-out" />
              <Bar dataKey="degraded" stackId="o" fill={C.warn} stroke="#fff" strokeWidth={1} isAnimationActive={!reduce} animationDuration={700} animationEasing="ease-out" />
              <Bar dataKey="down" stackId="o" fill={C.bad} stroke="#fff" strokeWidth={1} radius={[3, 3, 0, 0]} isAnimationActive={!reduce} animationDuration={700} animationEasing="ease-out" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      <SrTable caption={title} head={["Time", "Up", "Degraded", "Down"]} rows={series.map((p) => [fmtDateTime(p.time), p.up, p.degraded, p.down])} />
    </ChartFrame>
  );
}

/** Incidents opened per bucket. */
export function IncidentsChart({ data, bucket, height = 200 }: { data: { time: string; incidents: number }[]; bucket: "hour" | "day"; height?: number }) {
  const reduce = useReducedMotion();
  const fmt = tickTime(bucket);
  const total = data.reduce((n, d) => n + d.incidents, 0);
  return (
    <ChartFrame title="Incidents" description={`${total} opened in this range`}>
      {total === 0 ? (
        <ChartEmpty text="No incidents in this range." height={height} />
      ) : (
        <div role="img" aria-label={`Incidents opened per ${bucket}, ${total} in total`}>
          <ResponsiveContainer width="100%" height={height}>
            <BarChart data={data} margin={{ top: 8, right: 12, bottom: 0, left: 0 }} barCategoryGap="24%">
              <CartesianGrid vertical={false} stroke={C.grid} />
              <XAxis dataKey="time" tickFormatter={fmt} tick={tick} tickLine={false} axisLine={{ stroke: C.grid }} minTickGap={28} />
              <YAxis tick={tick} tickLine={false} axisLine={false} width={32} allowDecimals={false} />
              <Tooltip
                cursor={{ fill: "#f3f4f7" }}
                content={({ active, payload, label }) =>
                  active && payload?.length ? (
                    <TooltipBox title={fmtDateTime(String(label))} rows={[{ label: "Incidents opened", value: String(payload[0].value), color: C.bad }]} />
                  ) : null
                }
              />
              <Bar dataKey="incidents" fill={C.bad} radius={[3, 3, 0, 0]} maxBarSize={28} isAnimationActive={!reduce} animationDuration={700} animationEasing="ease-out" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
      <SrTable caption="Incidents opened" head={["Time", "Incidents"]} rows={data.map((d) => [fmtDateTime(d.time), d.incidents])} />
    </ChartFrame>
  );
}

const DIST: { key: "operational" | "degraded" | "down" | "paused" | "pending"; label: string; color: string }[] = [
  { key: "operational", label: "Operational", color: C.ok },
  { key: "degraded", label: "Degraded", color: C.warn },
  { key: "down", label: "Down", color: C.bad },
  { key: "paused", label: "Paused", color: "#8f98ab" },
  { key: "pending", label: "Pending", color: "#d4d8e1" },
];

/** Segmented bar of monitor statuses with a labelled breakdown underneath. */
export function StatusDistribution({ dist }: { dist: Record<string, number> }) {
  const total = DIST.reduce((n, d) => n + (dist[d.key] ?? 0), 0);
  return (
    <ChartFrame title="Monitor status" description={`${total} monitor${total === 1 ? "" : "s"}`}>
      <div className="px-2">
        {total === 0 ? (
          <div className="h-2.5 rounded-full bg-[#eef0f4]" aria-hidden />
        ) : (
          <div className="flex h-2.5 gap-[2px] overflow-hidden rounded-full" role="img" aria-label={DIST.map((d) => `${d.label}: ${dist[d.key] ?? 0}`).join(", ")}>
            {DIST.filter((d) => (dist[d.key] ?? 0) > 0).map((d) => (
              <div key={d.key} style={{ width: `${((dist[d.key] ?? 0) / total) * 100}%`, background: d.color }} title={`${d.label}: ${dist[d.key]}`} />
            ))}
          </div>
        )}
        <dl className="mt-4 divide-y divide-line">
          {DIST.map((d) => {
            const n = dist[d.key] ?? 0;
            return (
              <div key={d.key} className="flex items-center justify-between py-2 text-[13px]">
                <dt className="flex items-center gap-2 text-ink">
                  <span className="inline-block size-2.5 rounded-[3px]" style={{ background: d.color }} aria-hidden />
                  {d.label}
                </dt>
                <dd className="font-mono tabular-nums text-muted">
                  <span className="text-ink">{n}</span>
                  {total > 0 && <span className="ml-2 inline-block w-12 text-right">{Math.round((n / total) * 100)}%</span>}
                </dd>
              </div>
            );
          })}
        </dl>
      </div>
    </ChartFrame>
  );
}
