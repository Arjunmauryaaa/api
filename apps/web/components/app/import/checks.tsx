"use client";
/** Step 4: presets, real test requests in batches, per-endpoint plain-English checks, schedule and alerts. */
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Bell, CheckCircle2, ChevronDown, CircleDashed, Clock, KeyRound, Loader2, Send, ShieldAlert, Wrench, XCircle } from "lucide-react";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtInterval } from "@/lib/format";
import { presetIds, type Candidate, type ImportData, type Preset, type SampleResult } from "@/lib/imports";
import type { Channel } from "@/lib/types";
import { AssertionBuilder } from "@/components/app/monitoring/assertion-builder";
import { INTERVAL_OPTIONS } from "@/components/app/monitoring/common";
import { FormError } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/field";
import { MethodTag } from "@/components/ui/status";
import { ChoiceCard, Chip, Readable, type FlowState, type RowEdit } from "./shared";

const PRESETS: { id: Preset; title: string; body: string }[] = [
  { id: "basic", title: "Basic", body: "Checks the endpoint is reachable and answers with the right status." },
  { id: "recommended", title: "Recommended", body: "Basic, plus a response-time limit and the important fields being present (or the documented format)." },
  { id: "strict", title: "Strict", body: "Recommended, plus the full response format and that the answer is JSON. Catches breaking changes early." },
];

export function ChecksStep({
  data,
  state,
  set,
  testing,
  progress,
  onTest,
  testError,
}: {
  data: ImportData;
  state: FlowState;
  set: (p: Partial<FlowState>) => void;
  testing: boolean;
  progress: { done: number; total: number };
  onTest: () => void;
  testError: unknown;
}) {
  const channels = useApi<Channel[]>("/notification-channels");
  const selected = data.candidates.filter((c) => state.selected.includes(c.key));
  const minInt = data.plan.min_interval_seconds;
  const tested = Object.keys(state.samples).filter((k) => state.selected.includes(k)).length;
  const reduce = useReducedMotion();

  return (
    <div className="flex flex-col gap-7">
      <section aria-labelledby="preset-h" className="flex flex-col gap-3">
        <h3 id="preset-h" className="text-[14px] font-semibold text-ink">
          How careful should the checks be?
        </h3>
        <div className="grid gap-2.5 md:grid-cols-3" role="radiogroup" aria-label="Check preset">
          {PRESETS.map((p) => (
            <ChoiceCard
              key={p.id}
              name="preset"
              value={p.id}
              checked={state.preset === p.id}
              onSelect={() => set({ preset: p.id, edits: {} })}
              title={
                <>
                  {p.title} {p.id === "recommended" && <Chip tone="ok">Suggested</Chip>}
                </>
              }
            >
              {p.body}
            </ChoiceCard>
          ))}
        </div>
        {!data.plan.schema_validation && state.preset !== "basic" && (
          <p className="text-[12px] text-muted">Response-format checks are included from the Developer plan; on {data.plan.plan_name} we check fields instead.</p>
        )}
      </section>

      <section aria-labelledby="test-h" className="flex flex-col gap-3">
        <div className="flex flex-col gap-3 rounded-[12px] border border-line bg-bg/60 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 id="test-h" className="text-[14px] font-semibold text-ink">
              Test with real requests
            </h3>
            <p className="mt-0.5 text-[12.5px] text-muted">
              We call each selected endpoint once (safely, from our servers) and suggest checks based on what it really returns.
            </p>
          </div>
          <Button onClick={onTest} loading={testing} disabled={!selected.length}>
            <Send className="size-3.5" /> {tested ? "Test again" : "Test with real requests"}
          </Button>
        </div>
        {(testing || tested > 0) && (
          <div aria-live="polite">
            <div className="mb-1 flex justify-between text-[12px] text-muted">
              <span>{testing ? `Testing ${progress.done} of ${progress.total}…` : `Tested ${tested} of ${selected.length}`}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-line/70">
              <motion.div
                className="h-full rounded-full bg-gradient-to-r from-accent to-teal"
                initial={false}
                animate={{ width: `${(testing ? progress.done / Math.max(progress.total, 1) : tested / Math.max(selected.length, 1)) * 100}%` }}
                transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 140, damping: 24 }}
              />
            </div>
          </div>
        )}
        {testError != null && <FormError error={testError} />}
        <ul className="flex flex-col gap-2">
          {selected.map((c, i) => (
            <EndpointRow key={c.key} c={c} index={i} sample={state.samples[c.key]} testing={testing} preset={state.preset} edit={state.edits[c.key]} onEdit={(e) => set({ edits: { ...state.edits, [c.key]: e } })} />
          ))}
        </ul>
      </section>

      <section aria-labelledby="sched-h" className="grid gap-5 md:grid-cols-2">
        <div>
          <h3 id="sched-h" className="mb-2 flex items-center gap-1.5 text-[14px] font-semibold text-ink">
            <Clock className="size-4 text-muted" aria-hidden /> How often?
          </h3>
          <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Check interval">
            {INTERVAL_OPTIONS.map((s) => {
              const locked = s < minInt;
              return (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={state.interval === s}
                  disabled={locked}
                  title={locked ? `Your ${data.plan.plan_name} plan checks every ${fmtInterval(minInt)} or slower` : undefined}
                  onClick={() => set({ interval: s })}
                  className={cn(
                    "rounded-[8px] border px-3 py-1.5 text-[13px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45",
                    state.interval === s ? "border-accent bg-accent text-white" : "border-line bg-surface text-ink hover:border-line-strong",
                  )}
                >
                  Every {fmtInterval(s)}
                </button>
              );
            })}
          </div>
        </div>
        <div>
          <h3 className="mb-2 flex items-center gap-1.5 text-[14px] font-semibold text-ink">
            <Bell className="size-4 text-muted" aria-hidden /> Who hears about problems?
          </h3>
          {channels.data && channels.data.length > 0 ? (
            <ul className="flex flex-col gap-1.5">
              {channels.data.map((ch) => (
                <li key={ch.id}>
                  <label className="flex cursor-pointer items-center gap-2.5 rounded-[8px] px-3 py-2 text-[13px] ring-1 ring-line hover:ring-line-strong">
                    <input
                      type="checkbox"
                      className="size-4 accent-[var(--color-accent)]"
                      checked={state.channels.includes(ch.id)}
                      onChange={(e) => set({ channels: e.target.checked ? [...state.channels, ch.id] : state.channels.filter((x) => x !== ch.id) })}
                    />
                    <span className="font-medium text-ink">{ch.name}</span>
                    <span className="text-muted">{ch.kind === "email" ? "Email" : "Webhook"}</span>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-[12.5px] text-muted">{channels.loading ? "Loading…" : "Your workspace’s default alerts are used."}</p>
          )}
        </div>
      </section>
    </div>
  );
}

function StateIcon({ s, testing }: { s?: SampleResult; testing: boolean }) {
  if (!s) return testing ? <Loader2 className="size-4 animate-spin text-accent" aria-label="Testing" /> : <CircleDashed className="size-4 text-muted" aria-label="Not tested" />;
  if (s.state === "ok") return <CheckCircle2 className="size-4 text-ok" aria-label="Answered" />;
  if (s.state === "needs_credentials") return <KeyRound className="size-4 text-info" aria-label="Waiting for sign-in" />;
  if (s.state === "blocked") return <ShieldAlert className="size-4 text-bad" aria-label="Blocked" />;
  return <XCircle className="size-4 text-bad" aria-label="Problem" />;
}

function EndpointRow({
  c,
  index,
  sample,
  testing,
  preset,
  edit,
  onEdit,
}: {
  c: Candidate;
  index: number;
  sample?: SampleResult;
  testing: boolean;
  preset: Preset;
  edit?: RowEdit;
  onEdit: (e: RowEdit) => void;
}) {
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const items = sample?.suggestions ?? [];
  const enabled = new Set(edit?.enabled ?? Array.from(presetIds(items, preset)));
  const latencyItem = items.find((i) => i.kind === "latency");
  const latency = edit?.latency ?? latencyItem?.max_response_ms ?? null;
  const cur: RowEdit = { enabled: Array.from(enabled), latency: edit?.latency ?? null, advanced: edit?.advanced ?? [] };
  const toggle = (id: string) => {
    const n = new Set(enabled);
    if (n.has(id)) n.delete(id);
    else n.add(id);
    onEdit({ ...cur, enabled: Array.from(n) });
  };
  const count = items.filter((i) => enabled.has(i.id) && !i.locked).length + cur.advanced.length;

  return (
    <motion.li
      initial={reduce ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, delay: reduce ? 0 : Math.min(index * 0.03, 0.3) }}
      className="overflow-hidden rounded-[11px] border border-line bg-surface"
    >
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left hover:bg-bg/60">
        <StateIcon s={sample} testing={testing} />
        <span className="w-12 shrink-0">
          <MethodTag method={c.method} />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13.5px] font-medium text-ink">{c.name}</span>
          <span className="block truncate text-[12px] text-muted">
            {sample?.state === "ok" || sample?.state === "http_error"
              ? `HTTP ${sample.status_code} · ${sample.latency_ms} ms`
              : sample?.message ?? (items.length ? "" : `Uses the ${preset} checks`)}
          </span>
        </span>
        {items.length > 0 && <Chip tone="muted">{count} checks</Chip>}
        <ChevronDown className={cn("size-4 shrink-0 text-muted transition-transform", open && "rotate-180")} aria-hidden />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={reduce ? false : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden border-t border-line/80"
          >
            <div className="flex flex-col gap-3 px-3.5 py-3">
              {sample?.message && <p className="text-[12.5px] text-muted">{sample.message}</p>}
              {items.length === 0 ? (
                <p className="text-[12.5px] text-muted">Test with real requests to see and fine-tune the suggested checks. Otherwise the {preset} preset is applied.</p>
              ) : (
                <ul className="flex flex-col gap-1.5">
                  {items.map((it) => (
                    <li key={it.id} className="flex flex-wrap items-center gap-2 text-[13px]">
                      <label className={cn("flex items-center gap-2", it.locked ? "cursor-not-allowed opacity-60" : "cursor-pointer")}>
                        <input type="checkbox" className="size-4 accent-[var(--color-accent)]" disabled={it.locked} checked={enabled.has(it.id) && !it.locked} onChange={() => toggle(it.id)} />
                        {it.kind === "latency" ? (
                          <span className="flex items-center gap-1.5">
                            Must respond within
                            <Input
                              type="number"
                              min={50}
                              max={60000}
                              step={50}
                              value={latency ?? ""}
                              onChange={(e) => onEdit({ ...cur, latency: e.target.value ? Math.max(50, Math.min(60000, Number(e.target.value))) : null })}
                              className="h-7 w-24 px-2 text-[13px]"
                              aria-label="Maximum response time in milliseconds"
                            />
                            ms
                          </span>
                        ) : (
                          <Readable text={it.label} className="text-ink" />
                        )}
                      </label>
                      {it.locked && <span className="text-[11.5px] text-muted">{it.locked_reason}</span>}
                    </li>
                  ))}
                </ul>
              )}
              {sample?.body_preview && (
                <details className="group">
                  <summary className="cursor-pointer text-[12px] font-medium text-accent">See what it returned</summary>
                  <pre className="mt-1.5 max-h-48 overflow-auto rounded-[8px] bg-[#0f1420] p-3 font-mono text-[11.5px] leading-relaxed text-[#d6deeb]">{sample.body_preview}</pre>
                </details>
              )}
              <div>
                <button type="button" onClick={() => setAdvanced((a) => !a)} className="inline-flex items-center gap-1 text-[12px] font-medium text-muted hover:text-ink" aria-expanded={advanced}>
                  <Wrench className="size-3.5" aria-hidden /> Advanced rules
                  {cur.advanced.length > 0 && ` (${cur.advanced.length})`}
                </button>
                {advanced && (
                  <div className="mt-2">
                    <AssertionBuilder rows={cur.advanced} onChange={(rows) => onEdit({ ...cur, advanced: rows })} />
                  </div>
                )}
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.li>
  );
}
