"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback } from "react";
import { ShieldCheck, Siren } from "lucide-react";
import { useApi } from "@/lib/api";
import { fmtDateTime, humanDuration } from "@/lib/format";
import type { Incident } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, ErrorState, PageHeader, Pagination, SkeletonRows, TableWrap, Td, Th } from "@/components/app/ui";
import { useClientOptions, useNow } from "./hooks";
import { ActivePulse, FilterBar, FilterSelect, IncidentStatusBadge, isActive } from "./shared";

const STATUS_OPTS = [
  ["", "All statuses"],
  ["active", "Active"],
  ["open", "Open"],
  ["acknowledged", "Acknowledged"],
  ["investigating", "Investigating"],
  ["resolved", "Resolved"],
  ["closed", "Closed"],
] as const;

const RANGE_OPTS = [
  ["", "Any time"],
  ["24h", "Last 24 hours"],
  ["7d", "Last 7 days"],
  ["30d", "Last 30 days"],
  ["90d", "Last 90 days"],
] as const;

/** Live duration for active incidents (ticks each second); fixed for resolved ones. */
export function IncidentDuration({ incident, now }: { incident: Incident; now: number }) {
  if (!isActive(incident.status)) return <>{humanDuration(incident.duration_seconds)}</>;
  const secs = Math.max(0, (now - new Date(incident.started_at).getTime()) / 1000);
  return (
    <span aria-live="off" title="Ongoing">
      {humanDuration(secs)}
    </span>
  );
}

export function IncidentsList() {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const status = sp.get("status") ?? "";
  const clientId = sp.get("client_id") ?? "";
  const range = sp.get("range") ?? "";
  const page = Number(sp.get("page") ?? "1") || 1;

  const setParam = useCallback(
    (k: string, v: string) => {
      const next = new URLSearchParams(sp.toString());
      if (v) next.set(k, v);
      else next.delete(k);
      if (k !== "page") next.delete("page");
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [sp, router, pathname],
  );

  const clients = useClientOptions(true);
  const list = useApi<Incident[]>(
    "/incidents",
    { status: status || undefined, client_id: clientId || undefined, range: range || undefined, page, page_size: 25 },
    { refreshMs: 30000 },
  );
  const now = useNow(1000);
  const filtered = !!(status || clientId || range);
  const activeCount = (list.data ?? []).filter((i) => isActive(i.status)).length;

  return (
    <div>
      <PageHeader
        title="Incidents"
        description="Every outage and degradation across your clients, with its full timeline."
        actions={
          filtered ? (
            <Button variant="ghost" size="sm" onClick={() => router.replace(pathname, { scroll: false })}>
              Clear filters
            </Button>
          ) : undefined
        }
      />
      <Card pad={false}>
        <FilterBar>
          <FilterSelect label="Status" value={status} onChange={(v) => setParam("status", v)}>
            {STATUS_OPTS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect label="Client" value={clientId} onChange={(v) => setParam("client_id", v)} className="min-w-[180px]">
            <option value="">All clients</option>
            {(clients.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect label="Started" value={range} onChange={(v) => setParam("range", v)}>
            {RANGE_OPTS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </FilterSelect>
          {list.data && (
            <p className="ml-auto self-center text-[12.5px] text-muted" aria-live="polite">
              {list.meta?.total ?? list.data.length} incident{(list.meta?.total ?? list.data.length) === 1 ? "" : "s"}
              {activeCount > 0 && <span className="text-bad"> · {activeCount} active on this page</span>}
            </p>
          )}
        </FilterBar>

        {list.loading && !list.data ? (
          <SkeletonRows rows={6} cols={6} />
        ) : list.error ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : !list.data?.length ? (
          filtered ? (
            <EmptyState icon={Siren} title="No incidents match these filters" description="Try a wider time range or another status." />
          ) : (
            <EmptyState
              icon={ShieldCheck}
              title="No incidents yet"
              description="When a monitor fails its threshold, an incident opens here automatically and your alert channels are notified."
            />
          )
        ) : (
          <>
            <TableWrap>
              <thead className="border-b border-line bg-[#fbfbfc]">
                <tr>
                  <Th>Incident</Th>
                  <Th>Client</Th>
                  <Th>Project / Monitor</Th>
                  <Th>Status</Th>
                  <Th>Started</Th>
                  <Th className="text-right">Duration</Th>
                  <Th>Failure reason</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {list.data.map((i) => {
                  const active = isActive(i.status);
                  return (
                    <tr key={i.id} className="group relative row-hover">
                      <Td className="min-w-[220px]">
                        <Link
                          href={`/app/incidents/${i.id}`}
                          className="flex items-center gap-2.5 font-medium text-ink after:absolute after:inset-0 after:content-[''] focus-visible:outline-none group-focus-within:underline"
                        >
                          <ActivePulse active={active} />
                          <span className="truncate">{i.title}</span>
                        </Link>
                      </Td>
                      <Td className="whitespace-nowrap text-muted">{i.client_name ?? "—"}</Td>
                      <Td className="min-w-[180px]">
                        <span className="block truncate text-ink">{i.project_name ?? "—"}</span>
                        <span className="block truncate text-[12.5px] text-muted">{i.monitor_name ?? "—"}</span>
                      </Td>
                      <Td>
                        <IncidentStatusBadge status={i.status} />
                      </Td>
                      <Td className="whitespace-nowrap font-mono text-[12.5px] tabular-nums text-muted">{fmtDateTime(i.started_at)}</Td>
                      <Td className={`whitespace-nowrap text-right font-mono text-[12.5px] tabular-nums ${active ? "text-bad" : "text-ink"}`}>
                        <IncidentDuration incident={i} now={now} />
                      </Td>
                      <Td className="max-w-[320px]">
                        <span className="line-clamp-2 text-[13px] text-muted" title={i.last_failure_reason ?? undefined}>
                          {i.last_failure_reason ?? "—"}
                        </span>
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </TableWrap>
            <Pagination meta={list.meta} onPage={(p) => setParam("page", String(p))} />
          </>
        )}
      </Card>
    </div>
  );
}
