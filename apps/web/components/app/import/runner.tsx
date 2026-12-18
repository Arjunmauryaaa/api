"use client";
/** "Run collection": runs the selected requests in order (like Postman's runner), chaining values
 *  from earlier responses. Read requests run straight away; anything that changes data asks first. */
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, CheckCircle2, CircleDashed, Link2, Loader2, MinusCircle, Play, RotateCcw, ShieldAlert, XCircle } from "lucide-react";
import { useRef, useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { humanizeVar, type RunPlanItem, type RunResult, type RunState } from "@/lib/imports";
import { FormError } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { MethodTag } from "@/components/ui/status";

const LOGIN = /(log[\s_-]?in|sign[\s_-]?in|auth|token|session)/i;

export type RunInput = { keys: string[]; variables: Record<string, string>; base_url: string | null; credentials: Record<string, unknown> };

export function CollectionRunner({
  importId,
  input,
  initial,
  onResults,
  onFinished,
  onMonitor,
  onRunningChange,
}: {
  importId: string;
  input: () => RunInput;
  initial?: RunState | null;
  onResults: (r: RunResult[]) => void;
  onFinished: () => void;
  onMonitor: () => void;
  onRunningChange: (b: boolean) => void;
}) {
  const reduce = useReducedMotion();
  const [run, setRun] = useState<RunState | null>(initial ?? null);
  const [planning, setPlanning] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [confirm, setConfirm] = useState<RunPlanItem[] | null>(null);
  const [allow, setAllow] = useState<Set<string>>(new Set());
  const stop = useRef(false);

  async function plan() {
    setError(null);
    setPlanning(true);
    try {
      const r = await api<RunState>(`/imports/${importId}/run`, { body: { ...input(), allow_writes: [] } });
      const writes = r.data.plan.filter((p) => !p.safe);
      if (writes.length) {
        setAllow(new Set(writes.filter((w) => w.method !== "DELETE").map((w) => w.key)));
        setConfirm(writes);
      } else {
        await execute([]);
      }
    } catch (e) {
      setError(e);
    } finally {
      setPlanning(false);
    }
  }

  async function execute(allowWrites: string[]) {
    setConfirm(null);
    setError(null);
    setRunning(true);
    onRunningChange(true);
    stop.current = false;
    try {
      const start = await api<RunState>(`/imports/${importId}/run`, { body: { ...input(), allow_writes: allowWrites } });
      let st = start.data;
      setRun(st);
      while (!st.done && !stop.current) {
        const r = await api<RunState>(`/imports/${importId}/run/next`, { body: { count: 1 } });
        st = r.data;
        setRun(st);
        if (st.new?.length) onResults(st.new);
      }
      onFinished();
    } catch (e) {
      setError(e);
    } finally {
      setRunning(false);
      onRunningChange(false);
    }
  }

  const results = new Map((run?.results ?? []).map((r) => [r.key, r]));
  const total = run?.total ?? 0;
  const done = run?.results.length ?? 0;
  const s = run?.summary ?? { passed: 0, failed: 0, skipped: 0 };
  const finished = !!run?.done && !running;

  return (
    <div className="min-w-0 rounded-[12px] border border-line bg-bg/60">
      <div className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h3 className="text-[14px] font-semibold text-ink">Try them once</h3>
          <p className="mt-0.5 text-[12.5px] text-muted">
            We send each request once, in the right order, and pass values along (like a sign-in token or a new record’s ID). Requests that
            change data only run if you say so.
          </p>
        </div>
        <div className="flex shrink-0 gap-2">
          {running ? (
            <Button variant="secondary" onClick={() => (stop.current = true)}>
              Stop
            </Button>
          ) : (
            <Button onClick={plan} loading={planning}>
              {run ? <RotateCcw className="size-3.5" /> : <Play className="size-3.5" />} {run ? "Try again" : "Try them all"}
            </Button>
          )}
        </div>
      </div>

      {run && (
        <div className="border-t border-line px-4 py-3" aria-live="polite">
          <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px]">
            <span className="font-medium text-ink">{running ? `Running ${Math.min(done + 1, total)} of ${total}…` : `Ran ${done} of ${total}`}</span>
            <span className="inline-flex items-center gap-1 text-ok">
              <CheckCircle2 className="size-3.5" aria-hidden /> {s.passed} passed
            </span>
            <span className={cn("inline-flex items-center gap-1", s.failed ? "text-bad" : "text-muted")}>
              <XCircle className="size-3.5" aria-hidden /> {s.failed} failed
            </span>
            <span className="inline-flex items-center gap-1 text-muted">
              <MinusCircle className="size-3.5" aria-hidden /> {s.skipped} skipped
            </span>
          </div>
          <div className="flex h-1.5 overflow-hidden rounded-full bg-line/70">
            {(["passed", "failed", "skipped"] as const).map((k) => (
              <motion.div
                key={k}
                className={cn("h-full", k === "passed" ? "bg-ok" : k === "failed" ? "bg-bad" : "bg-line-strong")}
                initial={false}
                animate={{ width: `${(s[k] / Math.max(total, 1)) * 100}%` }}
                transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 160, damping: 26 }}
              />
            ))}
          </div>
          <ol className="mt-3 flex flex-col gap-1.5">
            {run.plan.map((p, i) => {
              const r = results.get(p.key);
              const active = running && !r && i === done;
              return <RunRow key={p.key} p={p} r={r} active={active} />;
            })}
          </ol>
        </div>
      )}

      {error != null && (
        <div className="px-4 pb-3">
          <FormError error={error} />
        </div>
      )}

      <AnimatePresence>
        {finished && (
          <motion.div
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex flex-col gap-2 border-t border-line bg-surface px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <p className="text-[13px] text-ink">
              {s.failed === 0 ? "Everything that ran worked." : `${s.failed} request${s.failed === 1 ? "" : "s"} failed; see the reasons above.`}{" "}
              <span className="text-muted">Values one API hands to another (like a login key) are filled in for you.</span>
            </p>
            <Button onClick={onMonitor}>
              Watch these <ArrowRight className="size-4" />
            </Button>
          </motion.div>
        )}
      </AnimatePresence>

      <Modal
        open={confirm != null}
        onClose={() => setConfirm(null)}
        title="Some requests change data"
        description="These will create, change or delete data in your API. Choose which ones may run. Deleting is off unless you tick it."
        size="md"
        footer={
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => execute((confirm ?? []).filter((w) => LOGIN.test(w.name) && w.method === "POST" && allow.has(w.key)).map((w) => w.key))}>
              Only reads (and sign-in)
            </Button>
            <Button variant="secondary" onClick={() => setAllow(new Set((confirm ?? []).map((w) => w.key)))}>
              Tick all
            </Button>
            <Button onClick={() => execute([...allow])}>
              Run {allow.size ? `with ${allow.size} change${allow.size === 1 ? "" : "s"}` : "reads only"}
            </Button>
          </div>
        }
      >
        <ul className="flex flex-col gap-1.5">
          {(confirm ?? []).map((w) => {
            const signIn = LOGIN.test(w.name) && w.method === "POST";
            return (
              <li key={w.key}>
                <label className="flex cursor-pointer items-center gap-2.5 rounded-[8px] px-3 py-2 text-[13px] ring-1 ring-line hover:ring-line-strong">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--color-accent)]"
                    checked={allow.has(w.key)}
                    onChange={(e) =>
                      setAllow((a) => {
                        const n = new Set(a);
                        if (e.target.checked) n.add(w.key);
                        else n.delete(w.key);
                        return n;
                      })
                    }
                  />
                  <span className="w-14 shrink-0">
                    <MethodTag method={w.method} />
                  </span>
                  <span className="min-w-0 flex-1 truncate font-medium text-ink">{w.name}</span>
                  {signIn ? (
                    <span className="text-[11.5px] text-ok">signs in</span>
                  ) : w.method === "DELETE" ? (
                    <span className="text-[11.5px] text-bad">deletes data</span>
                  ) : w.helper ? (
                    <span className="text-[11.5px] text-muted">needed by others</span>
                  ) : null}
                </label>
              </li>
            );
          })}
        </ul>
      </Modal>
    </div>
  );
}

function RunRow({ p, r, active }: { p: RunPlanItem; r?: RunResult; active: boolean }) {
  const icon = !r ? (
    active ? (
      <Loader2 className="size-4 animate-spin text-accent" aria-label="Running" />
    ) : (
      <CircleDashed className="size-4 text-line-strong" aria-label="Waiting" />
    )
  ) : r.outcome === "passed" ? (
    <CheckCircle2 className="size-4 text-ok" aria-label="Passed" />
  ) : r.outcome === "failed" ? (
    r.message?.startsWith("Blocked") ? <ShieldAlert className="size-4 text-bad" aria-label="Blocked" /> : <XCircle className="size-4 text-bad" aria-label="Failed" />
  ) : (
    <MinusCircle className="size-4 text-muted" aria-label="Skipped" />
  );
  return (
    <li className={cn("min-w-0 rounded-[9px] border bg-surface px-3 py-2", active ? "border-accent/40" : "border-line")}>
      <div className="flex min-w-0 items-center gap-2.5">
        <span className="shrink-0">{icon}</span>
        <span className="w-14 shrink-0">
          <MethodTag method={p.method} />
        </span>
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-ink" title={p.url}>
          {p.name}
          {p.helper && <span className="ml-1.5 text-[11.5px] font-normal text-muted">(added: others need it)</span>}
        </span>
        {r?.status_code != null && (
          <span className={cn("shrink-0 font-mono text-[12px]", r.status_code < 400 ? "text-ok" : "text-bad")}>{r.status_code}</span>
        )}
        {r?.latency_ms != null && <span className="hidden shrink-0 font-mono text-[12px] text-muted sm:inline">{r.latency_ms} ms</span>}
      </div>
      {r && (r.message || r.captured.length > 0 || r.checks.length > 0) && (
        <div className="mt-1.5 flex min-w-0 flex-col gap-1 pl-[26px] text-[12px]">
          {r.message && <p className={cn("break-words", r.outcome === "failed" ? "text-bad" : "text-muted")}>{r.message}</p>}
          {r.captured.length > 0 && (
            <p className="flex min-w-0 flex-wrap items-center gap-1.5">
              <Link2 className="size-3 text-accent" aria-hidden />
              {r.captured.map((c) => (
                <span key={c.var} className="max-w-full truncate rounded-full bg-accent-soft px-2 py-px text-accent">
                  {humanizeVar(c.var)} = <span className="font-mono">{c.value}</span>
                </span>
              ))}
            </p>
          )}
          {r.checks.length > 0 && (
            <p className="flex min-w-0 flex-wrap gap-1.5">
              {r.checks.map((c) => (
                <span key={c.label} className={cn("rounded-full px-2 py-px", c.passed ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad")}>
                  {c.passed ? "✓" : "✗"} {c.label}
                </span>
              ))}
            </p>
          )}
        </div>
      )}
    </li>
  );
}
