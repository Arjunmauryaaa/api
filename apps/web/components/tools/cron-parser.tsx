"use client";
import { useMemo, useState } from "react";
import { CalendarClock, Clock, RefreshCw, RotateCcw } from "lucide-react";
import { describeCron, FIELDS, nextRuns, parseCron } from "@/lib/tools/cron";
import { CopyButton } from "@/components/ui/copy-button";
import { inputClass } from "@/components/ui/field";
import { EmptyState, Notice, Panel, Segmented, StatusItem, ToolButton, ToolFrame } from "@/components/tools/tool-ui";
import { ToolbarChip } from "@/components/tools/tool-parts";
import { useIsClient } from "@/components/tools/use-is-client";
import { cn } from "@/lib/cn";

const EXAMPLES: { expr: string; label: string }[] = [
  { expr: "*/5 * * * *", label: "Every 5 minutes" },
  { expr: "*/15 9-17 * * MON-FRI", label: "Business hours" },
  { expr: "0 9 * * 1", label: "Mondays at 09:00" },
  { expr: "30 2 1 * *", label: "Monthly at 02:30" },
  { expr: "0 0 * * 0", label: "Weekly on Sunday" },
  { expr: "@daily", label: "@daily" },
];

const SAMPLE = "*/15 9-17 * * MON-FRI";

function fmt(d: Date, timeZone: string) {
  return new Intl.DateTimeFormat(undefined, {
    timeZone,
    weekday: "short",
    year: "numeric",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
}

export function CronParserTool() {
  const [expr, setExpr] = useState(SAMPLE);
  const [zoneMode, setZoneMode] = useState<"utc" | "local">("utc");
  const [now, setNow] = useState(() => new Date());
  const isClient = useIsClient();
  const localTz = isClient ? Intl.DateTimeFormat().resolvedOptions().timeZone : "UTC";

  const parsed = useMemo(() => parseCron(expr), [expr]);
  const description = parsed.ok ? describeCron(parsed) : null;

  const runs = useMemo(() => {
    if (!parsed.ok || !isClient) return null;
    try {
      return { ok: true as const, dates: nextRuns(parsed.normalized, { from: now, tz: zoneMode === "utc" ? "UTC" : localTz, count: 10 }) };
    } catch (e) {
      return { ok: false as const, error: e instanceof Error ? e.message : String(e) };
    }
  }, [parsed, isClient, now, zoneMode, localTz]);

  const errId = "cron-error";
  const fieldsRaw = expr.trim().startsWith("@") && parsed.ok ? parsed.normalized.split(" ") : expr.trim().split(/\s+/);

  return (
    <div className="flex flex-col gap-4">
      <ToolFrame
        label="Cron expression parser"
        toolbar={
          <ToolbarChip>
            <CalendarClock className="size-3.5 text-muted" aria-hidden />
            5-field cron
          </ToolbarChip>
        }
        actions={
          <>
            <ToolButton onClick={() => setExpr(SAMPLE)}>Load sample</ToolButton>
            <ToolButton onClick={() => setExpr("")} disabled={!expr}>
              <RotateCcw className="size-3.5" aria-hidden />
              Reset
            </ToolButton>
            <CopyButton value={expr.trim()} label="Copy" />
          </>
        }
        status={
          <>
            {!expr.trim() ? (
              <StatusItem>Waiting for input</StatusItem>
            ) : parsed.ok ? (
              <StatusItem tone="ok">Valid</StatusItem>
            ) : (
              <StatusItem tone="bad">Invalid</StatusItem>
            )}
            {parsed.ok && parsed.normalized !== expr.trim() && <StatusItem>= {parsed.normalized}</StatusItem>}
            <StatusItem>Schedule zone: {zoneMode === "utc" ? "UTC" : localTz}</StatusItem>
            <span className="ml-auto hidden sm:inline">Runs in your browser</span>
          </>
        }
      >
        <div className="p-4">
          <label htmlFor="cron-input" className="text-[13px] font-medium text-ink">
            Cron expression
          </label>
          <input
            id="cron-input"
            value={expr}
            onChange={(e) => setExpr(e.target.value)}
            spellCheck={false}
            autoComplete="off"
            autoCapitalize="off"
            aria-invalid={!parsed.ok || undefined}
            aria-describedby={!parsed.ok ? errId : "cron-help"}
            className={cn(inputClass, "mt-1.5 h-12 font-mono text-[18px] tracking-wide")}
            placeholder="*/5 * * * *"
          />
          <ol className="mt-3 grid grid-cols-5 gap-1.5" aria-label="Fields in this expression">
            {FIELDS.map((f, i) => {
              const raw = fieldsRaw[i] ?? "";
              return (
                <li
                  key={f.name}
                  className={cn(
                    "min-w-0 rounded-[8px] border px-2 py-1.5 text-center",
                    parsed.ok ? "border-line bg-bg" : raw ? "border-line bg-bg" : "border-dashed border-line-strong bg-surface",
                  )}
                >
                  <span className="block truncate font-mono text-[13.5px] font-medium text-ink">{raw || "·"}</span>
                  <span className="block truncate text-[11px] text-muted">{f.label}</span>
                </li>
              );
            })}
          </ol>
          <p id="cron-help" className="mt-3 text-[12.5px] leading-relaxed text-muted">
            Five fields: minute (0–59) · hour (0–23) · day of month (1–31) · month (1–12 or JAN–DEC) · day of week (0–7 or SUN–SAT; 0 and 7 are Sunday).
            Macros: @hourly, @daily, @weekly, @monthly, @yearly.
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5" role="group" aria-label="Examples">
            {EXAMPLES.map((ex) => (
              <button
                key={ex.expr}
                type="button"
                onClick={() => setExpr(ex.expr)}
                aria-pressed={expr.trim() === ex.expr}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-[12.5px] transition-colors",
                  expr.trim() === ex.expr ? "border-accent bg-accent-soft text-ink" : "border-line bg-surface text-ink hover:border-line-strong",
                )}
              >
                <span className="font-mono">{ex.expr}</span>
                <span className="text-muted"> · {ex.label}</span>
              </button>
            ))}
          </div>
        </div>
      </ToolFrame>

      <div aria-live="polite">
        {!expr.trim() ? (
          <div className="rounded-[10px] border border-dashed border-line-strong bg-surface">
            <EmptyState
              icon={<Clock className="size-5" aria-hidden />}
              title="Enter a cron expression"
              action={<ToolButton onClick={() => setExpr(SAMPLE)}>Load sample</ToolButton>}
            >
              Type five fields such as <code className="font-mono text-ink">*/5 * * * *</code> or a macro like{" "}
              <code className="font-mono text-ink">@daily</code>.
            </EmptyState>
          </div>
        ) : !parsed.ok ? (
          <div id={errId}>
            <Notice tone="bad" title="Invalid cron expression">
              {parsed.error}
            </Notice>
          </div>
        ) : (
          description && (
            <div className="rounded-[12px] border border-[#d9e0f7] bg-accent-soft px-5 py-4">
              <p className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-accent">
                <Clock className="size-3.5" aria-hidden /> In plain English
              </p>
              <p className="mt-1.5 text-[20px] font-semibold leading-snug tracking-tight text-ink">{description.text}</p>
              {description.notes.length > 0 && (
                <ul className="mt-2 list-disc space-y-1 pl-5 text-[13px] text-muted">
                  {description.notes.map((n) => (
                    <li key={n}>{n}</li>
                  ))}
                </ul>
              )}
            </div>
          )
        )}
      </div>

      {parsed.ok && (
        <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
          <Panel title="Fields">
            <table className="w-full text-[13px]">
              <caption className="sr-only">Cron fields and the values they match</caption>
              <thead>
                <tr className="border-b border-line text-left text-[12px] text-muted">
                  <th scope="col" className="px-3 py-2 font-medium">Field</th>
                  <th scope="col" className="px-3 py-2 font-medium">Value</th>
                  <th scope="col" className="px-3 py-2 font-medium">Matches</th>
                </tr>
              </thead>
              <tbody>
                {FIELDS.map((f, i) => {
                  const pf = parsed.fields[f.name];
                  const all = pf.wildcard;
                  return (
                    <tr key={f.name} className="border-b border-line last:border-0 align-top">
                      <th scope="row" className="px-3 py-2 text-left font-medium text-ink">{f.label}</th>
                      <td className="px-3 py-2 font-mono text-ink">{fieldsRaw[i]}</td>
                      <td className="px-3 py-2 text-muted [overflow-wrap:anywhere]">
                        {all ? "any" : pf.values.length > 16 ? `${pf.values.length} values` : pf.values.join(", ")}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Panel>

          <Panel
            title="Next 10 runs"
            actions={
              <>
                <Segmented
                  label="Time zone the schedule runs in"
                  value={zoneMode}
                  onChange={setZoneMode}
                  options={[
                    { value: "utc", label: "Schedule in UTC" },
                    { value: "local", label: "Schedule in local time" },
                  ]}
                />
                <ToolButton onClick={() => setNow(new Date())} aria-label="Recalculate from the current time">
                  <RefreshCw className="size-3.5" aria-hidden />
                  Now
                </ToolButton>
              </>
            }
          >
            {!isClient ? (
              <div className="flex flex-col gap-2 p-3" aria-hidden>
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="skeleton h-5" />
                ))}
              </div>
            ) : runs && !runs.ok ? (
              <div className="p-3">
                <Notice tone="bad" title="Could not compute run times">
                  {runs.error}
                </Notice>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-[13px]">
                  <caption className="sr-only">
                    Next run times, shown in your time zone ({localTz}) and in UTC
                  </caption>
                  <thead>
                    <tr className="border-b border-line text-left text-[12px] text-muted">
                      <th scope="col" className="px-3 py-2 font-medium">#</th>
                      <th scope="col" className="px-3 py-2 font-medium">Your time ({localTz})</th>
                      <th scope="col" className="px-3 py-2 font-medium">UTC</th>
                    </tr>
                  </thead>
                  <tbody className="font-mono">
                    {runs?.dates.map((d, i) => (
                      <tr key={d.toISOString()} className="border-b border-line last:border-0">
                        <td className="px-3 py-1.5 text-muted">{i + 1}</td>
                        <td className="px-3 py-1.5 text-ink whitespace-nowrap">{fmt(d, localTz)}</td>
                        <td className="px-3 py-1.5 text-ink whitespace-nowrap">{fmt(d, "UTC")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="border-t border-line px-3 py-2 text-[12px] text-muted">
                  Calculated in your browser from {fmt(now, localTz)}. The schedule is interpreted in{" "}
                  {zoneMode === "utc" ? "UTC, which most servers use" : `your time zone (${localTz})`}.
                </p>
              </div>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
