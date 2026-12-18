"use client";
import { ChevronDown, ChevronRight, History } from "lucide-react";
import { Fragment, useState } from "react";
import { useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtDateTime, fmtMs } from "@/lib/format";
import type { CheckResult } from "@/lib/types";
import { StatusBadge, Tag } from "@/components/ui/status";
import { EmptyState, ErrorState, Pagination, RangePicker, SkeletonRows, TableWrap, Td, Th, type RangeValue } from "@/components/app/ui";
import { OUTCOME_LABEL, OUTCOME_STATUS } from "../common";
import { FilterBar, FilterSelect } from "../controls";
import { ChangesList, FailuresList, TimingBreakdown, ValidationLabel } from "../results";
import { DiagnosisBody } from "../diagnosis";

/** First failure message, else the transport error; never a generic message. */
export function reasonOf(r: CheckResult): string | null {
  if (r.diagnosis?.headline) return r.diagnosis.headline;
  if (r.failures?.length) return r.failures[0].message;
  if (r.error_message) return r.error_message;
  return null;
}

export function HistoryTab({ monitorId }: { monitorId: string }) {
  const [range, setRange] = useState<RangeValue>("24h");
  const [outcome, setOutcome] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Set<string>>(new Set());
  const res = useApi<CheckResult[]>(`/monitors/${monitorId}/results`, { range, outcome, page, page_size: 25 });

  const toggle = (id: string) =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  return (
    <section className="surface-elevated rounded-[12px] border border-line" aria-label="Check history">
      <FilterBar>
        <RangePicker
          value={range}
          onChange={(v) => {
            setRange(v);
            setPage(1);
          }}
        />
        <FilterSelect
          label="Outcome"
          value={outcome}
          allLabel="All outcomes"
          onChange={(v) => {
            setOutcome(v);
            setPage(1);
          }}
          options={[
            { value: "up", label: "Up" },
            { value: "degraded", label: "Degraded" },
            { value: "down", label: "Down" },
          ]}
        />
        {res.meta && <span className="ml-auto text-[12.5px] text-muted">{res.meta.total.toLocaleString()} checks</span>}
      </FilterBar>
      {res.error ? (
        <ErrorState error={res.error} onRetry={res.reload} />
      ) : res.loading && !res.data ? (
        <SkeletonRows rows={6} cols={5} />
      ) : !res.data?.length ? (
        <EmptyState icon={History} title="No checks in this range" description={outcome ? "No checks match this outcome. Try another filter or a longer range." : "Checks appear here as soon as they run."} />
      ) : (
        <TableWrap>
          <thead className="border-b border-line bg-[#fbfbfc]">
            <tr>
              <Th className="w-8 pr-0">
                <span className="sr-only">Details</span>
              </Th>
              <Th>Time</Th>
              <Th>Outcome</Th>
              <Th>Status code</Th>
              <Th className="text-right">Latency</Th>
              <Th>Validation</Th>
              <Th>Reason</Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {res.data.map((r) => {
              const isOpen = open.has(r.id);
              const reason = reasonOf(r);
              return (
                <Fragment key={r.id}>
                  <tr className={cn("row-hover", isOpen && "bg-[#fafbfc]")}>
                    <Td className="w-8 pr-0">
                      <button
                        type="button"
                        onClick={() => toggle(r.id)}
                        aria-expanded={isOpen}
                        aria-controls={`check-${r.id}`}
                        aria-label={`${isOpen ? "Hide" : "Show"} details for check at ${fmtDateTime(r.checked_at, { second: "2-digit" })}`}
                        className="rounded p-0.5 text-muted hover:bg-bg hover:text-ink"
                      >
                        {isOpen ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
                      </button>
                    </Td>
                    <Td className="whitespace-nowrap">
                      {fmtDateTime(r.checked_at, { second: "2-digit" })}
                      {r.trigger === "manual" && <Tag className="ml-2">Manual</Tag>}
                    </Td>
                    <Td>
                      <StatusBadge status={OUTCOME_STATUS[r.outcome]} label={OUTCOME_LABEL[r.outcome]} />
                    </Td>
                    <Td className="font-mono tabular-nums">{r.status_code ?? "—"}</Td>
                    <Td className="whitespace-nowrap text-right font-mono tabular-nums">{fmtMs(r.latency_ms)}</Td>
                    <Td>
                      <ValidationLabel passed={r.validation_passed} />
                    </Td>
                    <Td className="max-w-[360px] truncate text-muted">
                      <span title={reason ?? undefined}>{reason ?? "—"}</span>
                      {!r.diagnosis && r.failures.length > 1 && <span className="ml-1.5 text-[12px]">+{r.failures.length - 1} more</span>}
                    </Td>
                  </tr>
                  {isOpen && (
                    <tr id={`check-${r.id}`} className="bg-[#fafbfc]">
                      <td colSpan={7} className="px-4 pb-4 pt-1">
                        {r.diagnosis && (
                          <div className="mb-3 rounded-[9px] border border-line bg-surface p-4">
                            <h4 className="mb-2 text-[13.5px] font-semibold text-ink">{r.diagnosis.headline}</h4>
                            <DiagnosisBody d={r.diagnosis} compact />
                          </div>
                        )}
                        <div className="grid gap-5 rounded-[9px] border border-line bg-surface p-4 lg:grid-cols-3">
                          <div>
                            <h4 className="mb-2 text-[12.5px] font-semibold text-ink">Failures</h4>
                            {r.error_message && !r.failures.length ? (
                              <p className="text-[13px] text-bad">
                                <span className="font-mono text-[12px]">{r.error_type ?? "error"}</span>: {r.error_message}
                              </p>
                            ) : (
                              <FailuresList failures={r.failures} />
                            )}
                          </div>
                          <div>
                            <h4 className="mb-2 text-[12.5px] font-semibold text-ink">Timing</h4>
                            <TimingBreakdown timings={r.timings} total={r.latency_ms} />
                            <p className="mt-2 text-[12px] text-muted">Region: {r.region}</p>
                          </div>
                          <div>
                            <h4 className="mb-2 text-[12.5px] font-semibold text-ink">Structure changes</h4>
                            {r.changes?.length ? <ChangesList changes={r.changes} /> : <p className="text-[13px] text-muted">No changes recorded for this check.</p>}
                          </div>
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
          </tbody>
        </TableWrap>
      )}
      <Pagination meta={res.meta} onPage={setPage} />
    </section>
  );
}
