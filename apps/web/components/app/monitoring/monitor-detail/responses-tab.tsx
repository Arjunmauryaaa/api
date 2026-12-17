"use client";
import Link from "next/link";
import { ChevronDown, ChevronRight, FileJson, Info } from "lucide-react";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtDateTime } from "@/lib/format";
import { StatusBadge, Tag } from "@/components/ui/status";
import { EmptyState, ErrorState, Pagination, SkeletonRows } from "@/components/app/ui";
import { useSession } from "@/components/app/session";
import { OUTCOME_LABEL, OUTCOME_STATUS, prettyJson, type ResponseSample } from "../common";
import { ChangesList, CodeBlock } from "../results";

const SEV_LABEL: Record<string, string> = { breaking: "Breaking change", warning: "Warning", informational: "Informational" };
const SEV_STATUS: Record<string, string> = { breaking: "down", warning: "degraded", informational: "info" };

export function ShapeTable({ shape }: { shape: Record<string, string> }) {
  const entries = Object.entries(shape);
  if (!entries.length) return <p className="text-[13px] text-muted">No fields detected.</p>;
  return (
    <div className="max-h-[320px] overflow-auto rounded-[8px] border border-line">
      <table className="w-full border-collapse text-[12.5px]">
        <caption className="sr-only">Detected fields and their types</caption>
        <thead className="sticky top-0 bg-[#fbfbfc]">
          <tr className="border-b border-line">
            <th scope="col" className="px-3 py-1.5 text-left font-medium text-muted">
              Path
            </th>
            <th scope="col" className="px-3 py-1.5 text-left font-medium text-muted">
              Type
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line font-mono">
          {entries.map(([path, type]) => (
            <tr key={path}>
              <td className="px-3 py-1 text-ink">{path}</td>
              <td className="px-3 py-1 text-muted">{type}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SampleRow({ s, retainSetting }: { s: ResponseSample; retainSetting: boolean }) {
  const [open, setOpen] = useState(false);
  const fields = s.shape ? Object.keys(s.shape).length : 0;
  return (
    <li>
      <button
        type="button"
        onClick={() => setOpen((x) => !x)}
        aria-expanded={open}
        className={cn("flex w-full flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 text-left row-hover", open && "bg-[#fafbfc]")}
      >
        {open ? <ChevronDown className="size-4 text-muted" aria-hidden /> : <ChevronRight className="size-4 text-muted" aria-hidden />}
        <span className="min-w-[150px] text-[13.5px] text-ink">{fmtDateTime(s.captured_at, { second: "2-digit" })}</span>
        {s.outcome && <StatusBadge status={OUTCOME_STATUS[s.outcome]} label={OUTCOME_LABEL[s.outcome]} />}
        <span className="font-mono text-[12.5px] tabular-nums text-ink">{s.status_code ?? "—"}</span>
        <span className="font-mono text-[12px] text-muted">{s.content_type ?? "no content type"}</span>
        <span className="text-[12.5px] text-muted">
          <span className="font-mono tabular-nums text-ink">{fields}</span> fields
        </span>
        {s.change_severity && s.change_severity !== "none" && <StatusBadge status={SEV_STATUS[s.change_severity] ?? "info"} label={SEV_LABEL[s.change_severity] ?? s.change_severity} />}
        {!s.body_retained && <Tag className="ml-auto">Body not retained</Tag>}
      </button>
      {open && (
        <div className="grid gap-5 border-t border-line bg-[#fafbfc] px-4 py-4 lg:grid-cols-2">
          <div>
            <h4 className="mb-2 text-[12.5px] font-semibold text-ink">Detected fields</h4>
            {s.shape ? <ShapeTable shape={s.shape} /> : <p className="text-[13px] text-muted">The response wasn&apos;t JSON, so no structure was captured.</p>}
          </div>
          <div className="flex flex-col gap-5">
            <div>
              <h4 className="mb-2 text-[12.5px] font-semibold text-ink">Body</h4>
              {s.body_retained && s.body_excerpt != null ? (
                <>
                  <CodeBlock text={prettyJson(s.body_excerpt)} label="Response body excerpt" />
                  {s.truncated && <p className="mt-1 text-[12px] text-muted">Excerpt truncated.</p>}
                </>
              ) : (
                <p className="flex items-start gap-2 rounded-[8px] border border-line bg-surface px-3 py-2 text-[13px] text-muted">
                  <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
                  <span>
                    Response bodies aren&apos;t retained by default; only the structure (paths and types) is stored.{" "}
                    {retainSetting ? (
                      "Body retention is now on, so new captures will include an excerpt."
                    ) : (
                      <>
                        An admin can enable body retention in{" "}
                        <Link href="/app/settings" className="font-medium text-accent hover:underline">
                          workspace settings
                        </Link>
                        .
                      </>
                    )}
                  </span>
                </p>
              )}
            </div>
            <div>
              <h4 className="mb-2 text-[12.5px] font-semibold text-ink">Changes vs. baseline</h4>
              {s.changes?.length ? <ChangesList changes={s.changes} /> : <p className="text-[13px] text-muted">No changes recorded for this capture.</p>}
            </div>
            {s.headers && Object.keys(s.headers).length > 0 && (
              <details>
                <summary className="cursor-pointer text-[12.5px] font-semibold text-ink">Response headers</summary>
                <dl className="mt-2 divide-y divide-line rounded-[8px] border border-line bg-surface font-mono text-[12px]">
                  {Object.entries(s.headers).map(([k, v]) => (
                    <div key={k} className="grid grid-cols-[minmax(120px,40%)_1fr] gap-3 px-3 py-1">
                      <dt className="truncate text-muted">{k}</dt>
                      <dd className="break-all text-ink">{v}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            )}
          </div>
        </div>
      )}
    </li>
  );
}

export function ResponsesTab({ monitorId }: { monitorId: string }) {
  const { workspace } = useSession();
  const [page, setPage] = useState(1);
  const res = useApi<ResponseSample[]>(`/monitors/${monitorId}/response-history`, { page, page_size: 20 });
  return (
    <section className="surface-elevated rounded-[12px] border border-line" aria-label="Response history">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
        <h2 className="text-[14px] font-semibold text-ink">Captured responses</h2>
        <p className="text-[12.5px] text-muted">{workspace.retain_response_bodies ? "Body excerpts are retained for this workspace." : "Only response structure is retained."}</p>
      </div>
      {res.error ? (
        <ErrorState error={res.error} onRetry={res.reload} />
      ) : res.loading && !res.data ? (
        <SkeletonRows rows={5} cols={5} />
      ) : !res.data?.length ? (
        <EmptyState icon={FileJson} title="No responses captured yet" description="Responses are captured as checks run. Run a check to capture one now." />
      ) : (
        <ul className="divide-y divide-line">
          {res.data.map((s) => (
            <SampleRow key={s.id} s={s} retainSetting={workspace.retain_response_bodies} />
          ))}
        </ul>
      )}
      <Pagination meta={res.meta} onPage={setPage} />
    </section>
  );
}
