"use client";
/** Composite analytics sections shared by the portfolio, client and monitor dashboards. */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { AlertTriangle, ArrowDown, ArrowDownRight, ArrowUp, ArrowUpRight, Ban, CheckCircle2, ChevronsUpDown, Clock, Minus, ShieldAlert, Timer, Unplug, XCircle } from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { fmtDateTime, timeAgo } from "@/lib/format";
import type { AnalyticsIncident, ClientRollup, ErrorBreakdownRow, StatusCodes, TopMonitor } from "@/lib/types";
import { StatusBadge } from "@/components/ui/status";
import { CLASS_COLOR, Donut, EASE, GradeBadge, Meter, SERIES, STATUS, SeverityChip, Sparkline, TONE_TEXT, compact, dur, gradeWord, ms, num, pct, titleCase, uptimeTone } from "./kit";
import { SkeletonBlock } from "@/components/app/ui";

/* ------------------------------------------------------------------ incidents timeline */
export function IncidentFeed({ items, showClient = true, empty = "No incidents in this period. Nice." }: { items: AnalyticsIncident[]; showClient?: boolean; empty?: string }) {
  const reduce = useReducedMotion();
  if (!items?.length)
    return (
      <p className="flex items-center justify-center gap-1.5 py-10 text-[13px] text-muted">
        <CheckCircle2 className="size-4 text-ok" aria-hidden /> {empty}
      </p>
    );
  return (
    <ol className="relative ml-2 border-l border-line pl-5">
      {items.map((i, k) => {
        const open = i.ongoing || !i.resolved_at;
        return (
          <motion.li
            key={i.id}
            initial={reduce ? false : { opacity: 0, x: -6 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.35, ease: EASE, delay: reduce ? 0 : Math.min(k * 0.05, 0.4) }}
            className="relative pb-4 last:pb-0"
          >
            <span
              aria-hidden
              className={cn("absolute -left-[26.5px] top-1 grid size-3 place-items-center rounded-full ring-4 ring-white", open ? "dot-ping bg-bad text-bad" : "bg-ok")}
            />
            <Link href={`/app/incidents/${i.id}`} className="group block rounded-[8px] -mx-2 px-2 py-1 transition-colors hover:bg-[#f6f7fb]">
              <div className="flex flex-wrap items-center gap-1.5">
                <p className="min-w-0 truncate text-[13px] font-medium text-ink group-hover:text-accent">{i.title}</p>
                <SeverityChip severity={i.severity} />
                {open ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-bad-soft px-1.5 py-px text-[11px] font-medium text-bad">
                    <XCircle className="size-3" aria-hidden /> Ongoing
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-ok-soft px-1.5 py-px text-[11px] font-medium text-ok">
                    <CheckCircle2 className="size-3" aria-hidden /> Resolved
                  </span>
                )}
              </div>
              <p className="mt-0.5 flex flex-wrap gap-x-2 text-[11.5px] text-muted">
                {showClient && i.client_name && <span>{i.client_name}</span>}
                {i.cause && <span>· {titleCase(i.cause)}</span>}
                <span>· {timeAgo(i.started_at)}</span>
                <span className="font-mono tabular-nums">· {dur(i.duration_seconds)}</span>
              </p>
            </Link>
          </motion.li>
        );
      })}
    </ol>
  );
}

/* ------------------------------------------------------------------ top lists */
export function TopList({ items, kind }: { items: TopMonitor[]; kind: "slow" | "fail" }) {
  if (!items?.length) return <p className="py-8 text-center text-[13px] text-muted">{kind === "slow" ? "No latency data yet." : "No failing endpoints. Everything passed."}</p>;
  const max = Math.max(...items.map((i) => i.value ?? 0), 1);
  return (
    <ol className="space-y-2.5">
      {items.map((m, k) => (
        <li key={m.id}>
          <Link href={`/app/monitors/${m.id}?tab=analytics`} className="group block rounded-[8px] -mx-2 px-2 py-1 transition-colors hover:bg-[#f6f7fb]">
            <div className="flex items-baseline justify-between gap-3">
              <p className="flex min-w-0 items-baseline gap-2">
                <span className="font-mono text-[11px] text-muted">{k + 1}</span>
                <span className="truncate text-[13px] font-medium text-ink group-hover:text-accent">{m.name}</span>
                <span className="hidden truncate text-[11.5px] text-muted sm:inline">{m.client_name}</span>
              </p>
              <span className={cn("shrink-0 font-mono text-[12.5px] font-semibold tabular-nums", kind === "fail" ? "text-bad" : "text-ink")}>
                {kind === "slow" ? ms(m.value) : `${num(m.value)} fails`}
              </span>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <Meter value={m.value ?? 0} max={max} color={kind === "slow" ? `linear-gradient(90deg, ${SERIES[0]}, #6f8cff)` : `linear-gradient(90deg, #f29b6b, ${STATUS.bad})`} label={`${m.name}: ${kind === "slow" ? ms(m.value) : `${m.value} failures`}`} className="flex-1" delay={k * 0.06} />
              <span className="w-[78px] shrink-0 text-right font-mono text-[10.5px] text-muted">
                {kind === "fail" ? `${pct(m.failure_rate_pct, 2)} fail` : `${compact(m.checks)} checks`}
              </span>
            </div>
          </Link>
        </li>
      ))}
    </ol>
  );
}

/* ------------------------------------------------------------------ donuts */
const ERR_ICON: Record<string, typeof Minus> = { timeout: Timer, connection_error: Unplug, dns_error: Unplug, unexpected_status: Ban, validation_failed: ShieldAlert, tls_error: ShieldAlert };
export function ErrorDonut({ rows }: { rows: ErrorBreakdownRow[] }) {
  if (!rows?.length)
    return (
      <p className="flex items-center justify-center gap-1.5 py-10 text-[13px] text-muted">
        <CheckCircle2 className="size-4 text-ok" aria-hidden /> No failed checks in this period.
      </p>
    );
  const top = rows.slice(0, 5);
  const rest = rows.slice(5).reduce((a, r) => a + r.count, 0);
  const data = [...top.map((r, i) => ({ label: titleCase(r.error_type), value: r.count, color: SERIES[i], icon: ERR_ICON[r.error_type] ?? AlertTriangle })), ...(rest ? [{ label: "Other", value: rest, color: "#b6bcc8" }] : [])];
  const total = rows.reduce((a, r) => a + r.count, 0);
  return <Donut data={data} center={compact(total)} centerSub="failed checks" label="Failed checks by error type" />;
}

export function StatusDonut({ codes }: { codes: StatusCodes | null | undefined }) {
  const classes = codes?.classes ?? [];
  if (!classes.length) return <p className="py-10 text-center text-[13px] text-muted">No responses yet.</p>;
  const icon = (c: string) => (c === "2xx" ? CheckCircle2 : c === "5xx" ? XCircle : c === "4xx" ? AlertTriangle : Minus);
  const ok = classes.find((c) => c.class === "2xx");
  return (
    <div>
      <Donut
        data={classes.map((c) => ({ label: c.class === "none" || c.class === "no_response" ? "No response" : c.class, value: c.count, color: CLASS_COLOR[c.class] ?? STATUS.muted, icon: icon(c.class) }))}
        center={pct(ok?.pct ?? null, 1)}
        centerSub="2xx success"
        label="Responses by HTTP status class"
      />
      {!!codes?.codes?.length && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {codes.codes.slice(0, 8).map((c) => (
            <span key={c.code} className="inline-flex items-center gap-1 rounded-[6px] border border-line bg-bg px-1.5 py-0.5 font-mono text-[11px] text-ink" title={`${c.count.toLocaleString()} responses`}>
              <span className="size-1.5 rounded-full" style={{ background: CLASS_COLOR[c.class] ?? STATUS.muted }} aria-hidden />
              {c.code || "none"} <span className="text-muted">{compact(c.count)}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ client leaderboard */
type SortKey = "health" | "name" | "uptime" | "p95" | "incidents";

export function Leaderboard({ clients, range }: { clients: ClientRollup[]; range: string }) {
  const router = useRouter();
  const reduce = useReducedMotion();
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: "health", dir: 1 });
  const rows = useMemo(() => {
    const v = (c: ClientRollup): number | string => {
      switch (sort.k) {
        case "name":
          return c.name.toLowerCase();
        case "uptime":
          return -(c.uptime_pct ?? -1);
        case "p95":
          return c.p95_latency_ms ?? Infinity;
        case "incidents":
          return -c.incidents;
        default:
          return c.health_score ?? -1;
      }
    };
    return [...(clients ?? [])].sort((a, b) => {
      const x = v(a);
      const y = v(b);
      const r = x < y ? -1 : x > y ? 1 : 0;
      return (sort.k === "health" ? -r : r) * sort.dir;
    });
  }, [clients, sort]);

  const head = (k: SortKey, label: string, cls?: string) => (
    <th aria-sort={sort.k === k ? (sort.dir === 1 ? "ascending" : "descending") : "none"} className={cn("whitespace-nowrap px-3 py-2.5 text-left text-[11.5px] font-medium text-muted first:pl-5", cls)}>
      <button onClick={() => setSort((s) => ({ k, dir: s.k === k ? (s.dir === 1 ? -1 : 1) : 1 }))} className={cn("inline-flex items-center gap-1 transition-colors hover:text-ink", sort.k === k && "text-ink")}>
        {label}
        {sort.k === k ? sort.dir === 1 ? <ArrowDown className="size-3" aria-hidden /> : <ArrowUp className="size-3" aria-hidden /> : <ChevronsUpDown className="size-3 opacity-50" aria-hidden />}
      </button>
    </th>
  );

  if (!clients?.length) return <p className="py-10 text-center text-[13px] text-muted">No clients with checks in this period.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse">
        <thead className="border-b border-line bg-[#fafbfd]">
          <tr>
            {head("health", "Health")}
            {head("name", "Client")}
            {head("uptime", "Uptime")}
            {head("p95", "p95", "hidden sm:table-cell")}
            {head("incidents", "Incidents", "hidden md:table-cell")}
            <th className="hidden px-3 py-2.5 text-left text-[11.5px] font-medium text-muted lg:table-cell">Trend ({range})</th>
            <th className="hidden px-3 py-2.5 pr-5 text-left text-[11.5px] font-medium text-muted md:table-cell">Worst status</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((c, i) => {
            const tone = uptimeTone(c.uptime_pct);
            const delta = c.uptime_pct != null && c.prev_uptime_pct != null ? c.uptime_pct - c.prev_uptime_pct : null;
            const TrendIcon = delta == null || Math.abs(delta) < 0.005 ? Minus : delta > 0 ? ArrowUpRight : ArrowDownRight;
            return (
              <motion.tr
                key={c.id}
                layout={reduce ? false : "position"}
                initial={reduce ? false : { opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.35, ease: EASE, delay: reduce ? 0 : Math.min(i * 0.05, 0.4) }}
                onClick={() => router.push(`/app/clients/${c.id}`)}
                className={cn("row-hover cursor-pointer", c.worst_status === "down" && "bg-bad-soft/30")}
              >
                <td className="px-3 py-3 pl-5">
                  <div className="flex items-center gap-3">
                    <GradeBadge grade={c.health_grade} score={c.health_score} size="md" components={c.health_components} />
                    <div className="hidden w-20 sm:block">
                      <p className="font-mono text-[12px] font-semibold tabular-nums text-ink">{c.health_score?.toFixed(0) ?? "—"}<span className="text-muted">/100</span></p>
                      <Meter value={c.health_score} color="linear-gradient(90deg,#17a78b,#3859d6)" label={`${c.name} health score`} className="mt-1" delay={i * 0.05} />
                    </div>
                  </div>
                </td>
                <td className="max-w-[220px] px-3 py-3">
                  <Link href={`/app/clients/${c.id}`} onClick={(e) => e.stopPropagation()} className="block truncate text-[13.5px] font-medium text-ink hover:text-accent">
                    {c.name}
                  </Link>
                  <p className="text-[11.5px] text-muted">
                    {c.monitors} endpoint{c.monitors === 1 ? "" : "s"} · {gradeWord(c.health_grade)}
                  </p>
                </td>
                <td className="whitespace-nowrap px-3 py-3">
                  <p className={cn("font-mono text-[13px] font-semibold tabular-nums", tone && TONE_TEXT[tone])}>{pct(c.uptime_pct, 3)}</p>
                  <p className={cn("inline-flex items-center gap-0.5 font-mono text-[11px] tabular-nums", delta == null || Math.abs(delta) < 0.005 ? "text-muted" : delta > 0 ? "text-ok" : "text-bad")}>
                    <TrendIcon className="size-3" aria-hidden />
                    <span className="sr-only">Change vs previous period</span>
                    {delta == null ? "—" : `${delta > 0 ? "+" : ""}${delta.toFixed(2)} pp`}
                  </p>
                </td>
                <td className="hidden whitespace-nowrap px-3 py-3 font-mono text-[13px] tabular-nums text-ink sm:table-cell">{ms(c.p95_latency_ms)}</td>
                <td className="hidden whitespace-nowrap px-3 py-3 md:table-cell">
                  <span className="font-mono text-[13px] tabular-nums text-ink">{c.incidents}</span>
                  {c.open_incidents > 0 && <span className="ml-1.5 rounded-full bg-bad-soft px-1.5 py-px text-[11px] font-medium text-bad">{c.open_incidents} open</span>}
                </td>
                <td className="hidden px-3 py-3 lg:table-cell">
                  <Sparkline values={(c.sparkline ?? []).map((p) => p.v)} color={tone === "bad" ? STATUS.bad : tone === "warn" ? STATUS.warn : SERIES[2]} width={110} height={28} label={`${c.name} uptime trend`} />
                </td>
                <td className="hidden px-3 py-3 pr-5 md:table-cell">
                  <StatusBadge status={c.worst_status} />
                </td>
              </motion.tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ------------------------------------------------------------------ skeleton */
export function DashSkeleton({ tiles = 8 }: { tiles?: number }) {
  return (
    <div aria-busy aria-label="Loading analytics" className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {Array.from({ length: tiles }).map((_, i) => (
          <div key={i} className="surface-elevated rounded-[14px] border border-line px-4 py-3.5">
            <SkeletonBlock className="h-3 w-16" />
            <SkeletonBlock className="mt-3 h-6 w-20" />
            <SkeletonBlock className="mt-3 h-3 w-12" />
          </div>
        ))}
      </div>
      <div className="grid gap-5 lg:grid-cols-[2fr_1fr]">
        <div className="surface-elevated rounded-[14px] border border-line p-5">
          <SkeletonBlock className="mb-4 h-3.5 w-40" />
          <div className="skeleton-sweep h-[300px] rounded-[10px]" />
        </div>
        <div className="surface-elevated rounded-[14px] border border-line p-5">
          <SkeletonBlock className="mb-4 h-3.5 w-28" />
          <div className="skeleton-sweep h-[300px] rounded-[10px]" />
        </div>
      </div>
    </div>
  );
}

export function Since({ iso }: { iso: string | null | undefined }) {
  return (
    <span className="inline-flex items-center gap-1" title={fmtDateTime(iso)}>
      <Clock className="size-3" aria-hidden /> {timeAgo(iso)}
    </span>
  );
}
