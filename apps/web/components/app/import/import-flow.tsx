"use client";
/** Guided import: Bring → Choose → Connect → Checks → Review & create → Result. */
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowLeft, ArrowRight, ArrowUpRight, CheckCircle2, KeyRound, Mail, RotateCcw, ShieldAlert, SkipForward } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api";
import { fmtInterval } from "@/lib/format";
import { checksFrom, humanizeVar, type CommitResult, type ImportData, type RunResult, type SampleResult } from "@/lib/imports";
import { SuccessBurst } from "@/components/motion/celebrate";
import { toAssertion } from "@/components/app/monitoring/assertion-builder";
import { ConfirmDialog, FormError, UpgradeNotice } from "@/components/app/ui";
import { Button, ButtonLink } from "@/components/ui/button";
import { MethodTag } from "@/components/ui/status";
import { useToast } from "@/components/ui/toast";
import { BringStep } from "./bring";
import { ChecksStep } from "./checks";
import { ChooseStep } from "./choose";
import { ConnectStep } from "./connect";
import { CollectionRunner } from "./runner";
import { WriteConsent, isWriteMethod } from "@/components/app/monitoring/write-guard";
import { CapacityMeter, Chip, STEPS, StepRail, credFilled, emptyCred, type FlowState } from "./shared";

const initialState = (d: ImportData | null, preset?: { clientId?: string; projectId?: string }): FlowState => ({
  selected: d ? d.candidates.filter((c) => !d.created_keys.includes(c.key)).map((c) => c.key) : [],
  clientId: preset?.clientId ?? "",
  projectMode: preset?.projectId ? "existing" : "new",
  projectId: preset?.projectId ?? "",
  newProjectName: d?.title ?? "",
  baseUrl: d?.base_urls[0] ?? "",
  variables: {},
  creds: Object.fromEntries((d?.auth_schemes ?? []).map((s) => [s.id, emptyCred()])),
  askTo: [],
  askNote: "",
  preset: "recommended",
  interval: Math.max(300, d?.plan.min_interval_seconds ?? 300),
  channels: [],
  samples: {},
  edits: {},
});

export function ImportFlow({ preset }: { preset?: { clientId?: string; projectId?: string } }) {
  const reduce = useReducedMotion();
  const toast = useToast();
  const [data, setData] = useState<ImportData | null>(null);
  const [state, setState] = useState<FlowState>(() => initialState(null, preset));
  const [step, setStep] = useState(0);
  const [reachable, setReachable] = useState(0);
  const [dir, setDir] = useState(1);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [testing, setTesting] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<unknown>(null);
  const [result, setResult] = useState<CommitResult | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const set = (p: Partial<FlowState>) => {
    setState((s) => ({ ...s, ...p }));
    if (Object.keys(errors).length) setErrors({});
  };
  function go(to: number) {
    setDir(to > step ? 1 : -1);
    setStep(to);
    setReachable((r) => Math.max(r, to));
    requestAnimationFrame(() => panelRef.current?.focus({ preventScroll: true }));
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  }

  const sel = useMemo(() => new Set(state.selected), [state.selected]);
  const schemes = (data?.auth_schemes ?? []).filter((s) => !s.auto && s.applies_to.some((k) => sel.has(k)));

  function validate(i: number): Record<string, string> {
    const e: Record<string, string> = {};
    if (!data) return { file: "Bring a file first." };
    if (i >= 1 && state.selected.length === 0) e.selected = "Tick at least one endpoint.";
    if (i >= 2) {
      if (!state.clientId) e.client_id = "Choose a client.";
      if (state.projectMode === "existing" && !state.projectId) e.project = "Choose where these go, or add a new one.";
      if (state.projectMode === "new" && !state.newProjectName.trim()) e.project = "Give it a name.";
      if (state.baseUrl && !/^https?:\/\/\S+$/i.test(state.baseUrl.trim())) e.base_url = "Use a full address starting with http:// or https://";
      // values never block: unknown ones put those endpoints under "Needs details"
      for (const s of schemes) {
        const c = state.creds[s.id] ?? emptyCred();
        if (c.mode === "have" && !s.value_found && !credFilled(c, s.type)) e[`cred:${s.id}`] = "Enter it, or choose “Ask a developer”.";
      }
      if (schemes.some((s) => state.creds[s.id]?.mode === "ask") && state.askTo.length === 0) e.askTo = "Choose at least one teammate to ask.";
    }
    return e;
  }

  function next() {
    const e = validate(step);
    if (Object.keys(e).length) {
      setErrors(e);
      requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    go(step + 1);
  }

  function jump(i: number) {
    if (i <= step) return go(i);
    for (let k = 1; k < i; k++) {
      const e = validate(k);
      if (Object.keys(e).length) {
        setErrors(e);
        return go(k);
      }
    }
    go(i);
  }

  const credPayload = () => {
    const out: Record<string, unknown> = {};
    for (const s of schemes) {
      const c = state.creds[s.id] ?? emptyCred();
      if (c.mode === "ask") out[s.id] = "ask_developer";
      else if (credFilled(c, s.type))
        out[s.id] = s.type === "bearer" ? { token: c.token } : s.type === "basic" ? { username: c.username, password: c.password } : { api_key: c.api_key };
    }
    return out;
  };
  const varPayload = () => Object.fromEntries(Object.entries(state.variables).filter(([, v]) => v.trim() !== ""));

  const runInput = () => ({
    keys: [...state.selected],
    variables: varPayload(),
    base_url: state.baseUrl.trim() || null,
    credentials: credPayload(),
  });

  function absorbRun(results: RunResult[]) {
    const fresh: Record<string, SampleResult> = {};
    for (const r of results) {
      const st: SampleResult["state"] =
        r.outcome === "passed"
          ? "ok"
          : r.status_code != null
            ? "http_error"
            : r.outcome === "skipped"
              ? /sign-in/i.test(r.message ?? "")
                ? "needs_credentials"
                : "needs_values"
              : r.message?.startsWith("Blocked")
                ? "blocked"
                : "error";
      fresh[r.key] = {
        key: r.key,
        method: r.method,
        url: r.url,
        state: st,
        message: r.message,
        status_code: r.status_code,
        latency_ms: r.latency_ms,
        body_preview: r.body_preview ?? null,
        suggestions: r.suggestions ?? [],
      };
    }
    setState((s) => ({ ...s, samples: { ...s.samples, ...fresh }, edits: Object.fromEntries(Object.entries(s.edits).filter(([k]) => !(k in fresh))) }));
  }

  async function refreshData() {
    if (!data) return;
    try {
      const r = await api<ImportData>(`/imports/${data.import_id}`);
      setData(r.data);
    } catch {
      /* keep what we have */
    }
  }

  async function create(partial = false) {
    if (!data) return;
    for (let k = 1; k <= 3; k++) {
      const e = validate(k);
      if (Object.keys(e).length) {
        setErrors(e);
        return go(k);
      }
    }
    setCreating(true);
    setCreateError(null);
    const endpoints = state.selected.map((key) => {
      const edit = state.edits[key];
      const items = state.samples[key]?.suggestions ?? [];
      const w = state.writes?.[key];
      // write requests are created paused unless explicitly turned on here (DELETE: plus its own confirmation)
      const consent = w?.allow ? { allow_writes: true, confirm_delete: !!w.confirmDelete } : {};
      if (!edit || !items.length) return { key, enabled: true, ...consent };
      const ch = checksFrom(items, new Set(edit.enabled), edit.latency);
      const extra = edit.advanced.filter((r) => r.path.trim() || r.source === "body").map((r) => toAssertion(r));
      return {
        key,
        enabled: true,
        ...consent,
        expected_statuses: ch.expected_statuses,
        max_response_ms: ch.max_response_ms,
        expected_content_type: ch.expected_content_type,
        json_schema: ch.json_schema,
        assertions: [...ch.assertions, ...extra],
      };
    });
    try {
      const r = await api<CommitResult>(`/imports/${data.import_id}/commit`, {
        body: {
          client_id: state.clientId,
          ...(state.projectMode === "existing" ? { project_id: state.projectId } : { new_project: { name: state.newProjectName.trim() } }),
          base_url: state.baseUrl.trim() || null,
          variables: varPayload(),
          credentials: credPayload(),
          interval_seconds: state.interval,
          preset: state.preset,
          notification_channel_ids: state.channels,
          endpoints,
          partial,
        },
      });
      setResult(r.data);
      toast({ kind: "success", title: r.message ?? "APIs added" });
    } catch (e) {
      setCreateError(e);
      if (e instanceof ApiError && e.status !== 402) toast({ kind: "error", title: "Couldn't add the APIs", description: e.message });
    } finally {
      setCreating(false);
    }
  }

  if (result && data) return <ResultView result={result} askTo={state.askTo} askNote={state.askNote} onAgain={() => { setResult(null); setData(null); setState(initialState(null, preset)); setStep(0); setReachable(0); }} />;

  const current = STEPS[step];
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
      <StepRail step={step} reachable={data ? reachable : 0} onJump={jump} disabled={creating || busy} />
      <section className="surface-elevated relative min-w-0 overflow-hidden rounded-[14px] border border-line" aria-labelledby="import-step-title">
        <div className="absolute inset-x-0 top-0 h-[3px] bg-line/60" aria-hidden>
          <motion.div
            className="h-full origin-left bg-gradient-to-r from-accent to-teal"
            initial={false}
            animate={{ scaleX: (step + 1) / STEPS.length }}
            transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 160, damping: 26 }}
          />
        </div>
        <header className="border-b border-line px-5 py-4">
          <p className="text-[12px] font-medium text-muted">
            Step {step + 1} of {STEPS.length}
          </p>
          <h2 id="import-step-title" className="text-[16px] font-semibold text-ink">
            {current.title}
          </h2>
          <p className="mt-0.5 text-[13px] text-muted">{current.description}</p>
        </header>
        <div ref={panelRef} tabIndex={-1} className="overflow-hidden px-4 py-5 focus:outline-none sm:px-5">
          <AnimatePresence mode="wait" initial={false} custom={dir}>
            <motion.div
              key={current.id}
              initial={reduce ? { opacity: 0 } : { opacity: 0, x: 28 * dir }}
              animate={{ opacity: 1, x: 0 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, x: -20 * dir }}
              transition={{ duration: reduce ? 0.12 : 0.26, ease: [0.16, 1, 0.3, 1] }}
            >
              {current.id === "bring" && (
                <BringStep
                  busy={busy}
                  setBusy={setBusy}
                  onParsed={(d) => {
                    setData(d);
                    setState(initialState(d, preset));
                    setErrors({});
                    setDir(1);
                    setStep(1);
                    setReachable(1);
                  }}
                />
              )}
              {current.id === "choose" && data && <ChooseStep data={data} selected={state.selected} onChange={(k) => set({ selected: k })} />}
              {current.id === "connect" && data && <ConnectStep data={data} state={state} set={set} errors={errors} />}
              {current.id === "checks" && data && (
                <ChecksStep
                  data={data}
                  state={state}
                  set={set}
                  testing={testing}
                  runner={
                    <CollectionRunner
                      importId={data.import_id}
                      input={runInput}
                      initial={data.run}
                      onResults={absorbRun}
                      onFinished={refreshData}
                      onMonitor={() => go(STEPS.findIndex((x) => x.id === "review"))}
                      onRunningChange={setTesting}
                    />
                  }
                />
              )}
              {current.id === "review" && data && <Review data={data} state={state} set={set} />}
            </motion.div>
          </AnimatePresence>
          {errors.selected && (
            <p role="alert" className="mt-4 text-[12.5px] text-bad">
              {errors.selected}
            </p>
          )}
          {Object.keys(errors).length > 0 && !errors.selected && step === 2 && (
            <p role="alert" className="mt-4 text-[12.5px] text-bad">
              Fill in the highlighted fields to continue.
            </p>
          )}
          {current.id === "review" && createError != null && (
            <div className="mt-4 flex flex-col gap-2">
              {createError instanceof ApiError && createError.status === 402 ? (
                <>
                  <UpgradeNotice error={createError} />
                  {typeof (createError.details as { remaining?: number })?.remaining === "number" && (createError.details as { remaining: number }).remaining > 0 && (
                    <Button variant="secondary" onClick={() => create(true)} loading={creating} className="self-start">
                      <SkipForward className="size-4" /> Create the first {(createError.details as { remaining: number }).remaining} now
                    </Button>
                  )}
                </>
              ) : (
                <FormError error={createError} />
              )}
            </div>
          )}
        </div>
        {step > 0 && (
          <footer className="flex items-center justify-between gap-2 border-t border-line bg-[#fafbfd] px-5 py-3">
            <Button variant="ghost" onClick={() => go(step - 1)} disabled={creating || testing}>
              <ArrowLeft className="size-4" /> Back
            </Button>
            {current.id === "review" ? (
              <Button onClick={() => create(false)} loading={creating}>
                Create {state.selected.length} monitor{state.selected.length === 1 ? "" : "s"}
              </Button>
            ) : (
              <Button onClick={next} disabled={testing}>
                Continue <ArrowRight className="size-4" />
              </Button>
            )}
          </footer>
        )}
      </section>
    </div>
  );
}

function Review({ data, state, set }: { data: ImportData; state: FlowState; set: (p: Partial<FlowState>) => void }) {
  const sel = new Set(state.selected);
  const cands = data.candidates.filter((c) => sel.has(c.key));
  const askSchemes = new Set(data.auth_schemes.filter((s) => state.creds[s.id]?.mode === "ask").map((s) => s.id));
  const typed = new Set(Object.entries(state.variables).filter(([, v]) => v.trim()).map(([k]) => k));
  const missingFor = (c: (typeof cands)[number]) => c.needs_values.filter((v) => !typed.has(v) && !(v === "baseUrl" && state.baseUrl.trim()));
  const needCreds = cands.filter((c) => (c.auth_scheme_id && askSchemes.has(c.auth_scheme_id)) || missingFor(c).length > 0).length;
  const blocked = cands.filter((c) => state.samples[c.key]?.state === "blocked");
  const over = Math.max(0, cands.length - data.plan.remaining);
  const toCreate = cands.length - over;
  const tiles = [
    { label: "To create", value: toCreate, tone: "text-ink" },
    { label: "Needs details later", value: needCreds, tone: "text-info" },
    { label: "Likely skipped", value: blocked.length + over, tone: blocked.length + over ? "text-[#a86513]" : "text-ink" },
  ];
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-1 gap-2.5 min-[420px]:grid-cols-3">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-[11px] border border-line bg-bg/50 px-3 py-3">
            <p className="text-[11.5px] font-medium text-muted">{t.label}</p>
            <p className={`mt-1 font-mono text-[24px] font-semibold tabular-nums ${t.tone}`}>{t.value}</p>
          </div>
        ))}
      </div>
      <CapacityMeter selected={cands.length} remaining={data.plan.remaining} limit={data.plan.monitor_limit} planName={data.plan.plan_name} />
      <dl className="grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-[170px_1fr]">
        <dt className="text-muted">Source</dt>
        <dd className="text-ink">
          {data.format_label} · {data.title}
        </dd>
        <dt className="text-muted">Goes into</dt>
        <dd className="text-ink">{state.projectMode === "new" ? `New: ${state.newProjectName}` : "An existing one"}</dd>
        {state.baseUrl && (
          <>
            <dt className="text-muted">Address</dt>
            <dd className="break-all font-mono text-[12.5px] text-ink">{state.baseUrl}</dd>
          </>
        )}
        <dt className="text-muted">Checks</dt>
        <dd className="capitalize text-ink">{state.preset}</dd>
        <dt className="text-muted">How often</dt>
        <dd className="text-ink">Every {fmtInterval(state.interval)}</dd>
      </dl>
      {(blocked.length > 0 || over > 0) && (
        <ul className="flex flex-col gap-1 rounded-[9px] bg-warn-soft/60 px-3.5 py-2.5 text-[12.5px] text-ink">
          {over > 0 && <li>{over} over your plan’s limit won’t be created unless you upgrade.</li>}
          {blocked.map((c) => (
            <li key={c.key}>
              <span className="font-medium">{c.name}</span>: {state.samples[c.key]?.message}
            </li>
          ))}
        </ul>
      )}
      {cands.some((c) => isWriteMethod(c.method)) && (
        <p className="flex items-start gap-2 rounded-[9px] border border-[#f0d9b5] bg-warn-soft/50 px-3.5 py-2.5 text-[12.5px] text-ink">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-[#a86513]" aria-hidden />
          <span>
            {cands.filter((c) => isWriteMethod(c.method)).length} of these change data (creates/updates/deletes). We won’t run them automatically unless you
            turn them on below. They’re created paused either way.
          </span>
        </p>
      )}
      <ul className="max-h-96 divide-y divide-line/80 overflow-auto rounded-[10px] border border-line">
        {cands.map((c) => (
          <li key={c.key} className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1.5 px-3 py-2 text-[13px]">
            <span className="w-12 shrink-0">
              <MethodTag method={c.method} />
            </span>
            <span className="min-w-0 flex-1 truncate text-ink">{c.name}</span>
            {c.auth_scheme_id && askSchemes.has(c.auth_scheme_id) ? (
              <Chip tone="info">
                <KeyRound className="size-3" aria-hidden /> Needs login details
              </Chip>
            ) : missingFor(c).length > 0 ? (
              <Chip tone="info">Needs {missingFor(c).map(humanizeVar).slice(0, 2).join(", ")}</Chip>
            ) : null}
            {isWriteMethod(c.method) && (
              <div className="basis-full pl-[60px]">
                <WriteConsent
                  compact
                  method={c.method}
                  allow={!!state.writes?.[c.key]?.allow}
                  confirmDelete={!!state.writes?.[c.key]?.confirmDelete}
                  onChange={(v) => set({ writes: { ...state.writes, [c.key]: { allow: v.allow, confirmDelete: v.confirmDelete } } })}
                />
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function ResultView({ result, askTo, askNote, onAgain }: { result: CommitResult; askTo: string[]; askNote: string; onAgain: () => void }) {
  const reduce = useReducedMotion();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [sent, setSent] = useState<string[] | null>(null);
  const n = result.created.length;
  return (
    <motion.div
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      className="surface-elevated mx-auto flex max-w-3xl flex-col gap-6 rounded-[14px] border border-line p-5 sm:p-7"
    >
      <div className="flex flex-col items-center gap-2 text-center">
        <SuccessBurst show={n > 0} size={64} label="APIs added" />
        <h2 className="text-[20px] font-semibold text-ink">{n ? `${n} API${n === 1 ? "" : "s"} added` : "Nothing new was added"}</h2>
        <p className="text-[13.5px] text-muted">
          In {result.project.client_name} / {result.project.name} · every {fmtInterval(result.interval_seconds)}.{" "}
          {result.created.filter((m) => !(m.changes_data && !m.allow_writes) && !result.needs_credentials.some((x) => x.monitor_id === m.monitor_id)).length > 0 &&
            "The first checks run within seconds."}
        </p>
      </div>
      {result.notes.map((note) => (
        <p key={note} className="rounded-[8px] bg-info-soft px-3 py-2 text-[12.5px] text-ink">
          {note}
        </p>
      ))}
      {result.created.length > 0 && (
        <section>
          <h3 className="mb-2 text-[13.5px] font-semibold text-ink">Created</h3>
          <ul className="divide-y divide-line/80 rounded-[10px] border border-line">
            {result.created.map((m) => {
              const w = result.needs_credentials.find((x) => x.monitor_id === m.monitor_id);
              const waiting = !!w;
              return (
                <li key={m.monitor_id} className="flex items-center gap-2 px-3 py-2 text-[13px]">
                  {waiting ? <KeyRound className="size-4 text-info" aria-hidden /> : <CheckCircle2 className="size-4 text-ok" aria-hidden />}
                  <Link href={`/app/monitors/${m.monitor_id}`} className="min-w-0 flex-1 truncate font-medium text-ink hover:text-accent">
                    {m.name}
                  </Link>
                  {w && <Chip tone="info">{w.setup_state === "needs_input" ? "Needs details" : "Needs login details"}</Chip>}
                  {!w && m.changes_data && !m.allow_writes && <Chip tone="warn">Paused: changes data</Chip>}
                  {!w && m.signs_in_with && <Chip tone="ok" title="Before each check we log in with another API, so the login never runs out">Logs in first</Chip>}
                  <ArrowUpRight className="size-3.5 text-muted" aria-hidden />
                </li>
              );
            })}
          </ul>
        </section>
      )}
      {result.needs_credentials.length > 0 && (
        <section className="rounded-[12px] border border-accent/30 bg-accent-soft/40 p-4">
          <h3 className="flex items-center gap-1.5 text-[13.5px] font-semibold text-ink">
            <KeyRound className="size-4 text-accent" aria-hidden /> {result.needs_credentials.length} waiting for a few details
          </h3>
          <p className="mt-1 text-[12.5px] text-muted">
            They’re paused under “Needs details” and won’t run until someone adds{" "}
            {[
              result.needs_credentials.some((x) => x.scheme_id) && "the sign-in details",
              result.needs_credentials.some((x) => x.missing_values?.length) &&
                [...new Set(result.needs_credentials.flatMap((x) => x.missing_values ?? []))].slice(0, 3).map(humanizeVar).join(", "),
            ]
              .filter(Boolean)
              .join(" and ")}
            . Then they start on their own.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {sent ? (
              <p className="flex items-center gap-1.5 text-[13px] font-medium text-ok" role="status">
                <Mail className="size-4" aria-hidden /> Request sent to {sent.join(", ")}
              </p>
            ) : askTo.length > 0 ? (
              <Button onClick={() => setConfirm(true)}>
                <Mail className="size-4" /> Send request
              </Button>
            ) : null}
            <ButtonLink variant="secondary" href={`/app/monitors/credentials?ids=${result.needs_credentials.map((x) => x.monitor_id).join(",")}`}>
              Finish them myself
            </ButtonLink>
          </div>
        </section>
      )}
      {result.skipped.length > 0 && (
        <section>
          <h3 className="mb-2 text-[13.5px] font-semibold text-ink">Skipped ({result.skipped.length})</h3>
          <ul className="flex flex-col gap-1 rounded-[10px] bg-warn-soft/50 px-3.5 py-2.5 text-[12.5px]">
            {result.skipped.map((s) => (
              <li key={s.key}>
                <span className="font-medium text-ink">{s.name}</span> <span className="text-muted">— {s.reason}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        <ButtonLink href={`/app/monitors?project_id=${result.project.id}`}>See monitors</ButtonLink>
        <Button variant="secondary" onClick={onAgain}>
          <RotateCcw className="size-4" /> Import more
        </Button>
      </div>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        title="Ask a teammate to finish setup?"
        description={`We’ll email a secure link for ${result.needs_credentials.length} API${result.needs_credentials.length === 1 ? "" : "s"}. The email never contains passwords or keys.`}
        confirmLabel="Send request"
        onConfirm={async () => {
          const r = await api<{ sent_to: string[] }>("/monitors/credential-requests", {
            body: { monitor_ids: result.needs_credentials.map((x) => x.monitor_id), member_user_ids: askTo, message: askNote.trim() || null },
          });
          setSent(r.data.sent_to);
          toast({ kind: "success", title: "Request sent", description: r.data.sent_to.join(", ") });
        }}
      />
    </motion.div>
  );
}
