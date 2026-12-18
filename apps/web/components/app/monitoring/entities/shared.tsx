"use client";
/** Helpers shared by the client and project pages. */
import Link from "next/link";
import { ArrowDown, ArrowUp, ArrowUpDown, FileText } from "lucide-react";
import { useState } from "react";
import { ApiError, api, useApi, type Meta } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtDate, fmtDateTime, fmtMs, fmtPct, timeAgo } from "@/lib/format";
import type { MonitorSummary, Report } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { StatusBadge, Tag } from "@/components/ui/status";
import { useToast } from "@/components/ui/toast";
import {
  AnimatedRow,
  Card,
  EmptyState,
  ErrorState,
  FormError,
  Pagination,
  RangePicker,
  SkeletonRows,
  Stat,
  StatRow,
  TableWrap,
  Td,
  Th,
  type RangeValue,
} from "@/components/app/ui";
import { ChartSkeleton, LatencyChart, OutcomesChart, StatusDistribution } from "../charts";
import type { OverviewData } from "../common";

/** Column header that toggles a sort. Announces state via aria-sort. */
export function SortTh({
  label,
  field,
  sort,
  onSort,
  className,
}: {
  label: string;
  field: string;
  sort: string;
  onSort: (s: string) => void;
  className?: string;
}) {
  const active = sort.replace(/^-/, "") === field;
  const desc = active && sort.startsWith("-");
  const Icon = !active ? ArrowUpDown : desc ? ArrowDown : ArrowUp;
  return (
    <th aria-sort={active ? (desc ? "descending" : "ascending") : "none"} className={cn("whitespace-nowrap px-4 py-2.5 text-left text-[12px] font-medium text-muted", className)}>
      <button
        type="button"
        onClick={() => onSort(active && !desc ? `-${field}` : field)}
        className={cn("inline-flex items-center gap-1 rounded hover:text-ink", active && "text-ink")}
      >
        {label}
        <Icon className="size-3" aria-hidden />
      </button>
    </th>
  );
}

/**
 * Delete confirmation with inline error. The backend refuses (409) when monitors remain, and the
 * dialog must stay open to explain why, so this uses Modal directly instead of ConfirmDialog.
 */
export function DeleteDialog({
  open,
  onClose,
  title,
  description,
  path,
  onDeleted,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  description: React.ReactNode;
  path: string;
  onDeleted: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const close = () => {
    setError(null);
    onClose();
  };
  return (
    <Modal
      open={open}
      onClose={close}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant="danger"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                const r = await api(path, { method: "DELETE" });
                toast({ kind: "success", title: r.message ?? "Deleted" });
                onDeleted();
              } catch (e) {
                setError(e);
                if (e instanceof ApiError && e.status === 409) toast({ kind: "error", title: "Can't delete yet", description: e.message });
              } finally {
                setBusy(false);
              }
            }}
          >
            Delete
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-[13.5px] text-muted">
        <div>{description}</div>
        <FormError error={error} />
      </div>
    </Modal>
  );
}

/** Status mix and latest-check latency computed from a list of monitors (their current state). */
export function MonitorMix({ monitors }: { monitors: MonitorSummary[] }) {
  const dist = { operational: 0, degraded: 0, down: 0, paused: 0, pending: 0 };
  for (const m of monitors) dist[m.status] = (dist[m.status] ?? 0) + 1;
  const lat = monitors.filter((m) => m.status !== "paused" && m.last_latency_ms != null).map((m) => m.last_latency_ms as number);
  const avg = lat.length ? lat.reduce((a, b) => a + b, 0) / lat.length : null;
  return { dist, avg, sampled: lat.length };
}

export function StatusMixCard({ monitors }: { monitors: MonitorSummary[] }) {
  const { dist } = MonitorMix({ monitors });
  return <StatusDistribution dist={dist} />;
}

/** Current state of each monitor (latest check), from the monitor list: no per-row requests. */
export function MonitorHealthTable({ monitors, limit = 12 }: { monitors: MonitorSummary[]; limit?: number }) {
  const shown = monitors.slice(0, limit);
  return (
    <Card
      pad={false}
      title="Monitor health"
      action={monitors.length > limit ? <span className="text-[12px] text-muted">Showing {limit} of {monitors.length}</span> : undefined}
    >
      <TableWrap>
        <thead className="border-b border-line bg-[#fbfbfc]">
          <tr>
            <Th>Monitor</Th>
            <Th>Status</Th>
            <Th className="text-right">Last latency</Th>
            <Th className="text-right">Last check</Th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {shown.map((m, i) => (
            <AnimatedRow key={m.id} k={m.id} index={i} live={m.status === "down"} className="row-hover">
              <Td className="max-w-[280px]">
                <Link href={`/app/monitors/${m.id}`} className="block truncate font-medium hover:text-accent">
                  {m.name}
                </Link>
                <span className="block truncate font-mono text-[11.5px] text-muted">{m.url}</span>
              </Td>
              <Td>
                <StatusBadge status={m.status} />
              </Td>
              <Td className="text-right font-mono tabular-nums">{fmtMs(m.last_latency_ms)}</Td>
              <Td className="whitespace-nowrap text-right text-[12.5px] text-muted">{m.last_checked_at ? timeAgo(m.last_checked_at) : "Never"}</Td>
            </AnimatedRow>
          ))}
        </tbody>
      </TableWrap>
    </Card>
  );
}

/**
 * Overview tab body for a client or project. Aggregates come from GET /overview filtered by
 * client_id / project_id (one request), the per-monitor table from the monitor list.
 */
export function EntityOverview({
  filter,
  counts,
  monitors,
  loading,
  error,
  reload,
  empty,
}: {
  filter: { client_id: string } | { project_id: string };
  counts: { label: string; value: React.ReactNode; tone?: "ok" | "bad" | "warn" }[];
  monitors?: MonitorSummary[];
  loading: boolean;
  error?: ApiError;
  reload: () => void;
  empty: React.ReactNode;
}) {
  const [range, setRange] = useState<RangeValue>("7d");
  const ov = useApi<OverviewData>(monitors?.length ? "/overview" : null, { range, ...filter }, { refreshMs: 60000 });
  const d = ov.data;
  return (
    <div className="flex flex-col gap-5">
      <StatRow>
        {counts.map((c) => (
          <Stat key={c.label} label={c.label} value={c.value} tone={c.tone} />
        ))}
        <Stat
          label="Uptime"
          value={d ? fmtPct(d.uptime_pct) : "—"}
          tone={d?.uptime_pct == null ? undefined : d.uptime_pct >= 99.9 ? "ok" : d.uptime_pct >= 99 ? "warn" : "bad"}
          sub={d ? `${d.total_checks.toLocaleString()} checks` : undefined}
        />
        <Stat label="Avg latency" value={d ? fmtMs(d.avg_latency_ms) : "—"} sub={d?.p95_latency_ms != null ? `p95 ${fmtMs(d.p95_latency_ms)}` : undefined} />
        <Stat label="Failing" value={d ? d.counts.failing : "—"} tone={d?.counts.failing ? "bad" : undefined} />
      </StatRow>
      {error ? (
        <Card pad={false}>
          <ErrorState error={error} onRetry={reload} />
        </Card>
      ) : loading && !monitors ? (
        <Card pad={false}>
          <SkeletonRows rows={4} cols={5} />
        </Card>
      ) : !monitors?.length ? (
        <Card pad={false}>{empty}</Card>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[12.5px] text-muted">Measured from recorded checks in the selected range.</p>
            <RangePicker value={range} onChange={setRange} options={["24h", "7d", "30d"]} />
          </div>
          {ov.error && !d ? (
            <Card pad={false}>
              <ErrorState error={ov.error} onRetry={ov.reload} />
            </Card>
          ) : !d ? (
            <div className="grid gap-5 lg:grid-cols-2">
              <ChartSkeleton title="response time" />
              <ChartSkeleton title="check outcomes" />
            </div>
          ) : (
            <div className={cn("grid grid-cols-1 gap-5 transition-opacity lg:grid-cols-2", ov.loading && "opacity-70")}>
              <LatencyChart series={d.series} bucket={d.bucket} />
              <OutcomesChart series={d.series} bucket={d.bucket} title="Uptime & check outcomes" />
            </div>
          )}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
            <MonitorHealthTable monitors={monitors} />
            {d ? <StatusDistribution dist={d.status_distribution} /> : <StatusMixCard monitors={monitors} />}
          </div>
        </>
      )}
    </div>
  );
}

const REPORT_STATUS: Record<Report["status"], { s: string; l: string }> = {
  ready: { s: "operational", l: "Ready" },
  draft: { s: "pending", l: "Draft" },
  failed: { s: "down", l: "Failed" },
};

export function ReportsPanel({ clientId }: { clientId: string }) {
  const [page, setPage] = useState(1);
  const r = useApi<Report[]>("/reports", { client_id: clientId, page, page_size: 20 });
  if (r.error) return <ErrorState error={r.error} onRetry={r.reload} />;
  if (r.loading && !r.data) return <SkeletonRows rows={3} cols={4} />;
  if (!r.data?.length)
    return <EmptyState icon={FileText} title="No reports yet" description="Reliability reports for this client will appear here once they are generated from Reports." />;
  return (
    <>
      <TableWrap>
        <thead className="border-b border-line bg-[#fbfbfc]">
          <tr>
            <Th>Report</Th>
            <Th>Period</Th>
            <Th>Status</Th>
            <Th className="text-right">Uptime</Th>
            <Th className="text-right">Incidents</Th>
            <Th>Generated</Th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {r.data.map((rep) => (
            <tr key={rep.id} className="row-hover">
              <Td className="max-w-[300px]">
                <Link href={`/app/reports/${rep.id}`} className="block truncate font-medium hover:text-accent hover:underline">
                  {rep.title}
                </Link>
                {rep.project_name && <span className="text-[12px] text-muted">{rep.project_name}</span>}
              </Td>
              <Td className="whitespace-nowrap text-muted">
                {fmtDate(rep.period_start)} – {fmtDate(rep.period_end)}
              </Td>
              <Td>
                <StatusBadge status={REPORT_STATUS[rep.status]?.s ?? "pending"} label={REPORT_STATUS[rep.status]?.l ?? rep.status} />
              </Td>
              <Td className="text-right font-mono tabular-nums">{fmtPct(rep.summary?.uptime_pct)}</Td>
              <Td className="text-right font-mono tabular-nums">{rep.summary?.incidents ?? "—"}</Td>
              <Td className="whitespace-nowrap text-muted">{fmtDateTime(rep.generated_at)}</Td>
            </tr>
          ))}
        </tbody>
      </TableWrap>
      <Pagination meta={r.meta as Meta | undefined} onPage={setPage} />
    </>
  );
}

export function ArchivedNotice({ children, onRestore, canManage }: { children: React.ReactNode; onRestore: () => void; canManage: boolean }) {
  return (
    <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-[10px] border border-line bg-[#eef0f4] px-4 py-2.5 text-[13px] text-ink">
      <span className="flex items-center gap-2">
        <Tag>Archived</Tag> {children}
      </span>
      {canManage && (
        <Button size="sm" variant="secondary" onClick={onRestore}>
          Restore
        </Button>
      )}
    </div>
  );
}
