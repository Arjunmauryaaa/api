"use client";
import Link from "next/link";
import { AnimatePresence } from "motion/react";
import { Activity, Siren } from "lucide-react";
import { cn } from "@/lib/cn";
import { fmtDateTime, fmtInterval, fmtMs, humanDuration, timeAgo } from "@/lib/format";
import type { Incident, MonitorSummary } from "@/lib/types";
import { MethodTag, StatusDot, Tag } from "@/components/ui/status";
import { AnimatedRow, EmptyState, ErrorState, SkeletonRows, TableWrap, Td, Th } from "@/components/app/ui";
import type { ApiError } from "@/lib/api";
import { MorphStatus } from "@/components/motion/morph-status";
import { NeedsCredentialsBadge } from "@/components/app/import/needs-credentials";

export function MonitorsTable({
  rows,
  selectable,
  selected,
  onToggle,
  onToggleAll,
  hideClient,
  hideProject,
}: {
  rows: MonitorSummary[];
  selectable?: boolean;
  selected?: Set<string>;
  onToggle?: (id: string) => void;
  onToggleAll?: (all: boolean) => void;
  hideClient?: boolean;
  hideProject?: boolean;
}) {
  const allChecked = !!selected && rows.length > 0 && rows.every((r) => selected.has(r.id));
  const someChecked = !!selected && rows.some((r) => selected.has(r.id));
  return (
    <TableWrap>
      <thead className="border-b border-line bg-[#fbfbfc]">
        <tr>
          {selectable && (
            <Th className="w-10 pr-0">
              <input
                type="checkbox"
                aria-label="Select all monitors on this page"
                checked={allChecked}
                ref={(el) => {
                  if (el) el.indeterminate = someChecked && !allChecked;
                }}
                onChange={(e) => onToggleAll?.(e.target.checked)}
                className="size-4 accent-[#3859d6]"
              />
            </Th>
          )}
          <Th>Monitor</Th>
          {!hideClient && <Th>Client</Th>}
          {!hideProject && <Th>Project</Th>}
          <Th>Method</Th>
          <Th>Status</Th>
          <Th className="text-right">Latency</Th>
          <Th>Last checked</Th>
          <Th>Interval</Th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        <AnimatePresence initial={false}>
          {rows.map((m, idx) => (
            <AnimatedRow key={m.id} k={m.id} index={idx} live={m.status === "down"} className={cn(selected?.has(m.id) && "bg-accent-soft/60")}>
              {selectable && (
                <Td className="w-10 pr-0">
                  <input
                    type="checkbox"
                    aria-label={`Select ${m.name}`}
                    checked={selected?.has(m.id) ?? false}
                    onChange={() => onToggle?.(m.id)}
                    className="size-4 accent-[#3859d6]"
                  />
                </Td>
              )}
              <Td className="max-w-[340px]">
                <div className="flex items-center gap-2">
                  <StatusDot status={m.status} live />
                  <Link href={`/app/monitors/${m.id}`} className="truncate font-medium text-ink hover:text-accent hover:underline">
                    {m.name}
                  </Link>
                  {m.kind === "dependency" && <Tag>Third-party</Tag>}
                </div>
                <p className="mt-0.5 truncate pl-4 font-mono text-[12px] text-muted" title={m.url}>
                  {m.url}
                </p>
              </Td>
              {!hideClient && (
                <Td className="whitespace-nowrap">
                  <Link href={`/app/clients/${m.client_id}`} className="text-ink hover:underline">
                    {m.client_name ?? "—"}
                  </Link>
                </Td>
              )}
              {!hideProject && (
                <Td className="whitespace-nowrap">
                  <Link href={`/app/projects/${m.project_id}`} className="text-ink hover:underline">
                    {m.project_name ?? "—"}
                  </Link>
                </Td>
              )}
              <Td>
                <MethodTag method={m.method} />
              </Td>
              <Td>
                {m.setup_state && m.setup_state !== "ready" ? <NeedsCredentialsBadge monitorId={m.id} state={m.setup_state} /> : <MorphStatus status={m.status} />}
              </Td>
              <Td className="whitespace-nowrap text-right font-mono tabular-nums">{fmtMs(m.last_latency_ms)}</Td>
              <Td className="whitespace-nowrap text-muted">
                <span title={fmtDateTime(m.last_checked_at, { second: "2-digit" })}>{timeAgo(m.last_checked_at)}</span>
              </Td>
              <Td className="whitespace-nowrap font-mono text-[12.5px] text-muted">{fmtInterval(m.interval_seconds)}</Td>
            </AnimatedRow>
          ))}
        </AnimatePresence>
      </tbody>
    </TableWrap>
  );
}

/** Monitors list with loading / error / empty states, for detail-page tabs. */
export function MonitorsPanel({
  data,
  loading,
  error,
  reload,
  hideClient,
  hideProject,
  empty,
}: {
  data?: MonitorSummary[];
  loading: boolean;
  error?: ApiError;
  reload: () => void;
  hideClient?: boolean;
  hideProject?: boolean;
  empty: React.ReactNode;
}) {
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <SkeletonRows rows={4} cols={6} />;
  if (!data?.length) return <>{empty}</>;
  return <MonitorsTable rows={data} hideClient={hideClient} hideProject={hideProject} />;
}

const INCIDENT_STATUS: Record<Incident["status"], { status: string; label: string }> = {
  open: { status: "down", label: "Open" },
  acknowledged: { status: "degraded", label: "Acknowledged" },
  investigating: { status: "degraded", label: "Investigating" },
  resolved: { status: "operational", label: "Resolved" },
  closed: { status: "paused", label: "Closed" },
};

export function IncidentStatusBadge({ status }: { status: Incident["status"] }) {
  const s = INCIDENT_STATUS[status] ?? { status: "pending", label: status };
  return <MorphStatus status={s.status} label={s.label} />;
}

export function IncidentsPanel({
  data,
  loading,
  error,
  reload,
  hideMonitor,
}: {
  data?: Incident[];
  loading: boolean;
  error?: ApiError;
  reload: () => void;
  hideMonitor?: boolean;
}) {
  if (error) return <ErrorState error={error} onRetry={reload} />;
  if (loading && !data) return <SkeletonRows rows={4} cols={5} />;
  if (!data?.length) return <EmptyState icon={Siren} title="No incidents" description="Incidents open automatically when a monitor fails its checks repeatedly." />;
  return (
    <TableWrap>
      <thead className="border-b border-line bg-[#fbfbfc]">
        <tr>
          <Th>Incident</Th>
          {!hideMonitor && <Th>Monitor</Th>}
          <Th>Status</Th>
          <Th>Started</Th>
          <Th className="text-right">Duration</Th>
          <Th>Last failure</Th>
        </tr>
      </thead>
      <tbody className="divide-y divide-line">
        {data.map((i, idx) => (
          <AnimatedRow key={i.id} k={i.id} index={idx} live={i.status === "open" || i.status === "investigating"}>
            <Td className="max-w-[300px]">
              <Link href={`/app/incidents/${i.id}`} className="block truncate font-medium text-ink hover:text-accent hover:underline">
                {i.title}
              </Link>
              <span className="text-[12px] capitalize text-muted">{i.severity}</span>
            </Td>
            {!hideMonitor && (
              <Td className="whitespace-nowrap">
                <Link href={`/app/monitors/${i.monitor_id}`} className="hover:underline">
                  {i.monitor_name ?? "—"}
                </Link>
              </Td>
            )}
            <Td>
              <IncidentStatusBadge status={i.status} />
            </Td>
            <Td className="whitespace-nowrap text-muted">{fmtDateTime(i.started_at)}</Td>
            <Td className="whitespace-nowrap text-right font-mono tabular-nums">{humanDuration(i.duration_seconds)}</Td>
            <Td className="max-w-[280px] truncate text-muted" >
              <span title={i.last_failure_reason ?? undefined}>{i.last_failure_reason ?? "—"}</span>
            </Td>
          </AnimatedRow>
        ))}
      </tbody>
    </TableWrap>
  );
}

export function NoMonitorsEmpty({ action }: { action?: React.ReactNode }) {
  return <EmptyState icon={Activity} title="No monitors yet" description="Add a monitor to start checking this API on a schedule." action={action} />;
}
