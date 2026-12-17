"use client";
import { useId, useMemo, useState } from "react";
import { AlertTriangle, Link2, ListChecks, Search, Wrench } from "lucide-react";
import { HTTP_STATUSES, searchStatuses, STATUS_BY_CODE, STATUS_CLASSES, type HttpStatus, type StatusClass } from "@/lib/tools/http-status";
import { CopyButton } from "@/components/ui/copy-button";
import { inputClass } from "@/components/ui/field";
import { EmptyState, Segmented, StatusItem, ToolButton, ToolFrame } from "@/components/tools/tool-ui";
import { PaneHeader } from "@/components/tools/tool-parts";
import { cn } from "@/lib/cn";

const CLASS_TONE: Record<StatusClass, string> = {
  "1xx": "bg-[#eef0f4] text-muted",
  "2xx": "bg-ok-soft text-ok",
  "3xx": "bg-info-soft text-info",
  "4xx": "bg-warn-soft text-[#a86513]",
  "5xx": "bg-bad-soft text-bad",
};

/** Subtle left accent per class (always paired with the class label text). */
export const CLASS_ACCENT: Record<StatusClass, string> = {
  "1xx": "border-l-[#b6bcc8]",
  "2xx": "border-l-ok",
  "3xx": "border-l-info",
  "4xx": "border-l-warn",
  "5xx": "border-l-bad",
};

const COMMON = [200, 201, 301, 304, 400, 401, 403, 404, 409, 422, 429, 500, 502, 503, 504];

export function CodeChip({ status, className }: { status: HttpStatus; className?: string }) {
  return (
    <span className={cn("inline-flex min-w-11 justify-center rounded-[6px] px-1.5 py-0.5 font-mono text-[13px] font-semibold", CLASS_TONE[status.cls], className)}>
      {status.code}
    </span>
  );
}

export function HttpStatusLookup() {
  const [query, setQuery] = useState("");
  const [cls, setCls] = useState<StatusClass | "all">("all");
  const [selected, setSelected] = useState<number>(429);
  const listId = useId();

  const results = useMemo(() => searchStatuses(query, cls), [query, cls]);
  const current = results.find((s) => s.code === selected) ?? results[0] ?? null;

  const clsInfo = current ? STATUS_CLASSES.find((c) => c.id === current.cls) : null;

  return (
    <div className="flex flex-col gap-4">
      <ToolFrame
        label="HTTP status code lookup"
        toolbar={
          <div className="relative w-full min-w-[220px] sm:w-72">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <label htmlFor="status-search" className="sr-only">
              Search status codes by number or name
            </label>
            <input
              id="status-search"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const exact = STATUS_BY_CODE.get(Number(query.trim()));
                  if (exact) setSelected(exact.code);
                }
              }}
              placeholder="Search: 429, 5xx, timeout, not found…"
              className={cn(inputClass, "h-8 pl-8 text-[13px]")}
              aria-controls={listId}
              autoComplete="off"
            />
          </div>
        }
        actions={
          <Segmented
            label="Filter by status class"
            value={cls}
            onChange={setCls}
            className="flex-wrap"
            options={[{ value: "all" as const, label: "All" }, ...STATUS_CLASSES.map((c) => ({ value: c.id, label: c.id }))]}
          />
        }
        status={
          <>
            <StatusItem>
              <span aria-live="polite">
                {results.length} of {HTTP_STATUSES.length} codes shown
              </span>
            </StatusItem>
            {current && <StatusItem>Selected: {current.code} {current.name}</StatusItem>}
            {clsInfo && <StatusItem>{clsInfo.label}</StatusItem>}
            <span className="ml-auto hidden sm:inline">Runs in your browser</span>
          </>
        }
      >
        <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-3 py-2">
          <span className="mr-1 text-[12px] text-muted">Common:</span>
          {COMMON.map((c) => {
            const st = STATUS_BY_CODE.get(c);
            if (!st) return null;
            return (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setQuery("");
                  setCls("all");
                  setSelected(c);
                }}
                aria-label={`${c} ${st.name}`}
                aria-pressed={current?.code === c}
                className={cn("rounded-[6px] ring-accent transition-shadow hover:ring-1", current?.code === c && "ring-2")}
              >
                <CodeChip status={st} className="min-w-10 text-[12px]" />
              </button>
            );
          })}
        </div>
        <div className="grid lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <div className="min-w-0">
            <PaneHeader label="Status codes" meta={cls === "all" ? "all classes" : cls} />
            <ul id={listId} aria-label="Matching status codes" className="max-h-[520px] overflow-y-auto p-1.5">
              {results.map((s) => {
                const active = current?.code === s.code;
                return (
                  <li key={s.code}>
                    <button
                      type="button"
                      onClick={() => setSelected(s.code)}
                      aria-pressed={active}
                      className={cn(
                        "flex w-full items-center gap-3 rounded-[8px] border-l-2 px-2 py-1.5 text-left text-[14px] transition-colors",
                        active ? cn("bg-accent-soft text-ink", CLASS_ACCENT[s.cls]) : "border-l-transparent text-ink hover:bg-bg",
                      )}
                    >
                      <CodeChip status={s} />
                      <span className="min-w-0 flex-1 truncate">{s.name}</span>
                      {s.note && <span className="text-[11.5px] text-muted">{s.note}</span>}
                    </button>
                  </li>
                );
              })}
            </ul>
            {results.length === 0 && (
              <EmptyState
                icon={<Search className="size-5" aria-hidden />}
                title={`No status code matches “${query}”`}
                action={
                  <ToolButton
                    onClick={() => {
                      setQuery("");
                      setCls("all");
                    }}
                  >
                    Clear search
                  </ToolButton>
                }
              >
                Try a number such as 404 or a word such as &ldquo;gateway&rdquo;.
              </EmptyState>
            )}
          </div>

          {current && (
            <article
              className={cn("min-w-0 border-t border-l-4 border-line p-5 lg:border-t-0", CLASS_ACCENT[current.cls])}
              aria-labelledby="status-detail-title"
            >
              <p className="text-[12px] font-semibold uppercase tracking-wide text-muted">{clsInfo?.label}</p>
              <div className="mt-1.5 flex flex-wrap items-center gap-3">
                <CodeChip status={current} className="px-2 py-1 text-[18px]" />
                <h3 id="status-detail-title" className="text-[22px] font-semibold tracking-tight text-ink">
                  {current.name}
                </h3>
              </div>
              <p className="mt-1.5 text-[12.5px] text-muted">
                {current.spec}
                {current.note ? ` · ${current.note}` : ""}
              </p>
              <p className="mt-4 text-[15px] leading-relaxed text-ink">{current.meaning}</p>
              <div className="mt-5 grid gap-3 md:grid-cols-2">
                <section className="rounded-[10px] border border-line bg-bg p-3.5" aria-label="Common causes">
                  <h4 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
                    <AlertTriangle className="size-3.5 text-muted" aria-hidden /> Common causes
                  </h4>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-[13.5px] text-[#2c313c]">
                    {current.causes.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                </section>
                <section className="rounded-[10px] border border-line bg-bg p-3.5" aria-label="How to troubleshoot">
                  <h4 className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
                    <Wrench className="size-3.5 text-muted" aria-hidden /> How to troubleshoot
                  </h4>
                  <ul className="mt-2 list-disc space-y-1 pl-5 text-[13.5px] text-[#2c313c]">
                    {current.troubleshooting.map((c) => (
                      <li key={c}>{c}</li>
                    ))}
                  </ul>
                </section>
              </div>
              <div className="mt-5 flex flex-wrap gap-2">
                <CopyButton value={String(current.code)} label={`Copy ${current.code}`} />
                <CopyButton value={`${current.code} ${current.name}`} label="Copy code and name" />
                <a
                  href={`#${current.code}`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-line bg-surface px-2.5 text-[13px] font-medium text-ink hover:border-line-strong"
                >
                  <Link2 className="size-3.5" aria-hidden />
                  Reference entry
                </a>
              </div>
            </article>
          )}
          {!current && (
            <EmptyState icon={<ListChecks className="size-5" aria-hidden />} title="Pick a status code" className="border-t border-line lg:border-t-0 lg:border-l">
              Select a code from the list to see its meaning, causes and fixes.
            </EmptyState>
          )}
        </div>
      </ToolFrame>
    </div>
  );
}
