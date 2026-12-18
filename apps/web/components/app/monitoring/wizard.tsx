"use client";
/** Seven-step "Add monitor" wizard. Every step is validated before moving on; nothing is saved until "Create monitor". */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { SuccessBurst } from "@/components/motion/celebrate";
import { ArrowLeft, ArrowRight, Check, Pencil, Send } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { api, ApiError, useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtInterval } from "@/lib/format";
import type { Channel, MonitorDetail } from "@/lib/types";
import { useSession } from "@/components/app/session";
import { FormError } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { MethodTag, Tag } from "@/components/ui/status";
import { useToast } from "@/components/ui/toast";
import { OPERATORS } from "./assertion-builder";
import { isWriteMethod } from "./write-guard";
import { fieldErrorsOf, useSubscription, type TestResult } from "./common";
import {
  BasicSection,
  ExpectSection,
  NotifySection,
  RequestSection,
  ScheduleSection,
  hasBody,
  monitorPayload,
  sectionOfCode,
  sectionOfField,
  testPayload,
  validateSection,
  type FormCtx,
  type MonitorConfig,
  type Section,
} from "./monitor-form";
import { TestResultView } from "./results";

const STEPS: { id: Section | "test" | "review"; title: string; description: string }[] = [
  { id: "basic", title: "Basic info", description: "Name the monitor and choose where it belongs." },
  { id: "request", title: "Request", description: "How Pulseboard calls the endpoint." },
  { id: "schedule", title: "Schedule", description: "How often the endpoint is checked." },
  { id: "expect", title: "Expected response", description: "What a healthy response looks like." },
  { id: "notify", title: "Notifications", description: "Who hears about incidents." },
  { id: "test", title: "Test request", description: "Send one real request with this configuration. Nothing is saved." },
  { id: "review", title: "Review & create", description: "Check everything, then start monitoring." },
];
const SECTIONS: Section[] = ["basic", "request", "schedule", "expect", "notify"];

export function MonitorWizard({ initial }: { initial: MonitorConfig }) {
  const router = useRouter();
  const toast = useToast();
  const { can } = useSession();
  const reduce = useReducedMotion();
  const subscription = useSubscription();
  const [cfg, setCfg] = useState<MonitorConfig>(initial);
  const [step, setStep] = useState(0);
  const [created, setCreated] = useState(false);
  const [visited, setVisited] = useState(0);
  const [dir, setDir] = useState(1);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [test, setTest] = useState<{ result?: TestResult; error?: unknown; busy: boolean; signature?: string }>({ busy: false });
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<unknown>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  const ctx: FormCtx = { mode: "create", sub: subscription.data };
  const set = (patch: Partial<MonitorConfig>) => {
    setCfg((c) => ({ ...c, ...patch }));
    if (Object.keys(errors).length) {
      setErrors((e) => {
        const n = { ...e };
        for (const k of Object.keys(patch)) for (const ek of Object.keys(n)) if (ek === k || ek.startsWith(k + ".")) delete n[ek];
        return n;
      });
    }
  };
  const signature = useMemo(() => JSON.stringify(testPayload(cfg)), [cfg]);

  function go(to: number) {
    setDir(to > step ? 1 : -1);
    setStep(to);
    setVisited((v) => Math.max(v, to));
    requestAnimationFrame(() => panelRef.current?.focus({ preventScroll: true }));
    window.scrollTo({ top: 0, behavior: reduce ? "auto" : "smooth" });
  }

  function focusFirstError() {
    requestAnimationFrame(() => panelRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
  }

  function next() {
    const id = STEPS[step].id;
    if ((SECTIONS as string[]).includes(id)) {
      const e = validateSection(id as Section, cfg, ctx);
      setErrors(e);
      if (Object.keys(e).length) {
        focusFirstError();
        return;
      }
    }
    go(step + 1);
  }

  /** Jump to an earlier step only if every step before it is valid. */
  function jump(to: number) {
    if (to <= step) return go(to);
    for (let i = step; i < to; i++) {
      const id = STEPS[i].id;
      if ((SECTIONS as string[]).includes(id)) {
        const e = validateSection(id as Section, cfg, ctx);
        if (Object.keys(e).length) {
          setErrors(e);
          if (i !== step) go(i);
          focusFirstError();
          return;
        }
      }
    }
    go(to);
  }

  async function runTest() {
    for (const s of ["basic", "request", "expect"] as Section[]) {
      const e = validateSection(s, cfg, ctx);
      if (Object.keys(e).length) {
        setErrors(e);
        go(SECTIONS.indexOf(s));
        return;
      }
    }
    setTest({ busy: true });
    try {
      const r = await api<TestResult>("/monitors/test", { body: testPayload(cfg) });
      setTest({ busy: false, result: r.data, signature });
    } catch (e) {
      setTest({ busy: false, error: e, signature });
    }
  }

  async function create() {
    setCreateError(null);
    for (const s of SECTIONS) {
      const e = validateSection(s, cfg, ctx);
      if (Object.keys(e).length) {
        setErrors(e);
        go(SECTIONS.indexOf(s));
        focusFirstError();
        return;
      }
    }
    setCreating(true);
    try {
      const r = await api<MonitorDetail>("/monitors", { body: monitorPayload(cfg) });
      toast({ kind: "success", title: "Monitor created", description: r.message ?? "The first check runs within seconds." });
      setCreated(true);
      setTimeout(() => router.push(`/app/monitors/${r.data.id}`), reduce ? 200 : 900);
    } catch (e) {
      setCreating(false);
      const fe = fieldErrorsOf(e);
      if (Object.keys(fe).length) {
        setErrors(fe);
        go(SECTIONS.indexOf(sectionOfField(Object.keys(fe)[0])));
        focusFirstError();
        toast({ kind: "error", title: "Some fields need attention", description: Object.values(fe)[0] });
        return;
      }
      if (e instanceof ApiError) {
        const s = sectionOfCode(e.code);
        if (s && e.status !== 402) {
          const key = s === "basic" ? "url" : s === "schedule" ? "interval_seconds" : s === "notify" ? "notification_channel_ids" : s === "request" ? "auth.token" : "json_schema";
          setErrors({ [key]: e.message });
          go(SECTIONS.indexOf(s));
          toast({ kind: "error", title: "Couldn't create the monitor", description: e.message });
          return;
        }
      }
      setCreateError(e);
    }
  }

  const current = STEPS[step];
  const sectionProps = { cfg, set, errors, ctx, disabled: creating };
  const stale = !!test.signature && test.signature !== signature;

  return (
    <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
      {/* Step indicator */}
      <nav aria-label="Steps">
        <ol className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:gap-0.5 lg:overflow-visible">
          {STEPS.map((s, i) => {
            const done = i < step;
            const reachable = i <= visited;
            return (
              <li key={s.id} className="shrink-0">
                <button
                  type="button"
                  onClick={() => reachable && jump(i)}
                  disabled={!reachable || creating}
                  aria-current={i === step ? "step" : undefined}
                  className={cn(
                    "relative flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-[13px] transition-colors",
                    i === step ? "font-medium text-ink" : reachable ? "text-ink hover:bg-surface/70" : "text-muted",
                    "disabled:cursor-default",
                  )}
                >
                  {i === step && (
                    <motion.span
                      layoutId="wizard-step"
                      className="surface-elevated absolute inset-0 rounded-[9px] ring-1 ring-line"
                      transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 38 }}
                    />
                  )}
                  <span
                    className={cn(
                      "relative grid size-5 shrink-0 place-items-center rounded-full border text-[11px] font-semibold tabular-nums transition-all duration-300",
                      done ? "border-accent bg-accent text-white shadow-[0_2px_6px_-1px_rgb(56_89_214/0.6)]" : i === step ? "border-accent bg-accent-soft text-accent" : "border-line text-muted",
                    )}
                    aria-hidden
                  >
                    {done ? <Check className="size-3" /> : i + 1}
                  </span>
                  <span className="relative whitespace-nowrap">
                    {s.title}
                    {done && <span className="sr-only"> (completed)</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      </nav>

      {/* Step panel */}
      <section className="surface-elevated relative min-w-0 overflow-hidden rounded-[14px] border border-line" aria-labelledby="wizard-step-title">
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
          <h2 id="wizard-step-title" className="text-[16px] font-semibold text-ink">
            {current.title}
          </h2>
          <p className="mt-0.5 text-[13px] text-muted">{current.description}</p>
        </header>

        <div ref={panelRef} tabIndex={-1} className="overflow-hidden px-5 py-5 focus:outline-none">
          <AnimatePresence mode="wait" initial={false} custom={dir}>
            <motion.div
              key={current.id}
              custom={dir}
              initial={reduce ? { opacity: 0 } : { opacity: 0, x: 28 * dir, filter: "blur(2px)" }}
              animate={{ opacity: 1, x: 0, filter: "blur(0px)" }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, x: -20 * dir, filter: "blur(2px)" }}
              transition={{ duration: reduce ? 0.12 : 0.26, ease: [0.16, 1, 0.3, 1] }}
            >
              {current.id === "basic" && <BasicSection {...sectionProps} />}
              {current.id === "request" && <RequestSection {...sectionProps} />}
              {current.id === "schedule" && <ScheduleSection {...sectionProps} />}
              {current.id === "expect" && <ExpectSection {...sectionProps} />}
              {current.id === "notify" && <NotifySection {...sectionProps} />}
              {current.id === "test" && (
                <TestStep test={test} stale={stale} canRun={can("monitor.run")} onRun={runTest} cfg={cfg} />
              )}
              {current.id === "review" && <Review cfg={cfg} onEdit={(i) => go(i)} tested={!!test.result && !stale} />}
            </motion.div>
          </AnimatePresence>
          {current.id === "review" && createError != null && (
            <div className="mt-4">
              <FormError error={createError} />
            </div>
          )}
          {Object.keys(errors).length > 0 && (SECTIONS as string[]).includes(current.id) && (
            <p role="alert" className="mt-4 text-[12.5px] text-bad">
              Fix the highlighted fields to continue.
            </p>
          )}
        </div>

        <AnimatePresence>
          {created && (
            <motion.div
              className="absolute inset-0 z-10 grid place-items-center bg-surface/85 backdrop-blur-sm"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.2 }}
            >
              <div className="flex flex-col items-center gap-3 text-center">
                <SuccessBurst show size={64} label="Monitor created" />
                <p className="text-[15px] font-semibold text-ink">Monitor created</p>
                <p className="text-[13px] text-muted">Opening it now. The first check runs within seconds.</p>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <footer className="flex items-center justify-between gap-2 border-t border-line bg-[#fafbfd] px-5 py-3">
          <Button variant="ghost" onClick={() => go(step - 1)} disabled={step === 0 || creating}>
            <ArrowLeft className="size-4" /> Back
          </Button>
          {current.id === "review" ? (
            <Button onClick={create} loading={creating}>
              Create monitor
            </Button>
          ) : (
            <Button onClick={next}>
              {current.id === "test" && !test.result ? "Skip test" : "Continue"} <ArrowRight className="size-4" />
            </Button>
          )}
        </footer>
      </section>
    </div>
  );
}

function TestStep({
  test,
  stale,
  canRun,
  onRun,
  cfg,
}: {
  test: { result?: TestResult; error?: unknown; busy: boolean };
  stale: boolean;
  canRun: boolean;
  onRun: () => void;
  cfg: MonitorConfig;
}) {
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[9px] border border-line bg-bg/60 px-4 py-3">
        <p className="min-w-0 truncate text-[13px]">
          <MethodTag method={cfg.method} /> <span className="ml-1.5 font-mono text-ink">{cfg.url}</span>
        </p>
        <Button onClick={onRun} loading={test.busy} disabled={!canRun}>
          <Send className="size-3.5" /> {test.result || test.error ? "Send again" : "Send test request"}
        </Button>
      </div>
      {!canRun && <p className="text-[13px] text-muted">Your role can&apos;t send test requests. You can still create the monitor.</p>}
      {stale && (
        <p className="rounded-[8px] border border-line bg-warn-soft px-3 py-2 text-[13px] text-ink" role="status">
          The configuration changed since this test. Send it again to see current results.
        </p>
      )}
      {test.busy && !test.result && <div className="skeleton h-40 rounded-[9px]" aria-label="Sending request" />}
      {test.error != null && <TestError error={test.error} />}
      {test.result && <TestResultView result={test.result} />}
      {!test.busy && !test.result && test.error == null && (
        <p className="text-[13px] text-muted">
          The test uses your request settings and expected-response rules exactly as configured, so you can see whether checks will pass before saving.
        </p>
      )}
    </div>
  );
}

function TestError({ error }: { error: unknown }) {
  if (error instanceof ApiError && (error.code === "BLOCKED_DESTINATION" || error.code === "DNS_ERROR")) {
    return (
      <div role="alert" className="rounded-[9px] border border-[#f3c9c9] bg-bad-soft px-4 py-3">
        <p className="text-[13.5px] font-semibold text-bad">{error.code === "BLOCKED_DESTINATION" ? "This destination is blocked" : "The hostname couldn't be resolved"}</p>
        <p className="mt-1 text-[13px] text-ink">{error.message}</p>
        <p className="mt-1 text-[12.5px] text-muted">
          {error.code === "BLOCKED_DESTINATION"
            ? "For security, monitors can't call private, loopback or internal network addresses. Use a publicly reachable URL."
            : "Check the URL in step 1 for typos."}
        </p>
      </div>
    );
  }
  return <FormError error={error} />;
}

function Group({ title, step, onEdit, children }: { title: string; step: number; onEdit: (step: number) => void; children: React.ReactNode }) {
  return (
    <section className="py-4 first:pt-0">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[13.5px] font-semibold text-ink">{title}</h3>
        <button type="button" onClick={() => onEdit(step)} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-accent hover:underline">
          <Pencil className="size-3" aria-hidden /> Edit<span className="sr-only"> {title}</span>
        </button>
      </div>
      <dl className="grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-[180px_1fr]">{children}</dl>
    </section>
  );
}

function Row({ k, children, mono }: { k: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <>
      <dt className="text-muted">{k}</dt>
      <dd className={cn("min-w-0 break-words text-ink", mono && "font-mono text-[12.5px]")}>{children}</dd>
    </>
  );
}

function Review({ cfg, onEdit, tested }: { cfg: MonitorConfig; onEdit: (step: number) => void; tested: boolean }) {
  const project = useApi<{ name: string; client_name: string | null; environment: string }>(cfg.project_id ? `/projects/${cfg.project_id}` : null);
  const channels = useApi<Channel[]>("/notification-channels");
  const opLabel = (op: string) => OPERATORS.find((o) => o.value === op)?.label ?? op;
  const authLabel = { none: "None", bearer: "Bearer token", basic: "Basic auth", api_key: "API key" }[cfg.auth.type];

  return (
    <div className="divide-y divide-line">
      <Group onEdit={onEdit} title="Basic info" step={0}>
        <Row k="Name">{cfg.name}</Row>
        <Row k="Client / project">{project.data ? `${project.data.client_name ?? "—"} / ${project.data.name}` : project.loading ? "Loading…" : "—"}</Row>
        <Row k="Environment">{project.data?.environment ?? "—"}</Row>
        <Row k="Type">{cfg.kind === "api" ? "Your API" : "Third-party dependency"}</Row>
        <Row k="URL" mono>
          {cfg.url}
        </Row>
      </Group>
      <Group onEdit={onEdit} title="Request" step={1}>
        <Row k="Method">
          <MethodTag method={cfg.method} />
        </Row>
        <Row k="Headers" mono>
          {cfg.headers.filter((h) => h.name).map((h) => `${h.name}: ${h.value}`).join("\n") || "—"}
        </Row>
        <Row k="Query parameters" mono>
          {cfg.query_params.filter((q) => q.name).map((q) => `${q.name}=${q.value}`).join("&") || "—"}
        </Row>
        {hasBody(cfg.method) && <Row k="Body">{cfg.body.trim() ? `${cfg.body.length.toLocaleString()} characters (${cfg.body_content_type})` : "None"}</Row>}
        <Row k="Authentication">{authLabel}{cfg.auth.type !== "none" && " · encrypted on save"}</Row>
        {isWriteMethod(cfg.method) && (
          <Row k="Changes data">
            {cfg.allow_writes && (cfg.method !== "DELETE" || cfg.confirm_delete)
              ? "Runs on a schedule (you confirmed it may change data)"
              : "Created paused: it won’t run until you turn it on"}
          </Row>
        )}
        <Row k="Timeout" mono>
          {cfg.timeout_ms / 1000} s
        </Row>
      </Group>
      <Group onEdit={onEdit} title="Schedule" step={2}>
        <Row k="Interval">Every {fmtInterval(cfg.interval_seconds)}</Row>
      </Group>
      <Group onEdit={onEdit} title="Expected response" step={3}>
        <Row k="Status codes" mono>
          {cfg.expected_statuses.length ? cfg.expected_statuses.join(", ") : "Any 2xx"}
        </Row>
        <Row k="Content type" mono>
          {cfg.expected_content_type || "Any"}
        </Row>
        <Row k="Max response time" mono>
          {cfg.max_response_ms ? `${cfg.max_response_ms} ms` : "No limit"}
        </Row>
        <Row k="Validation rules">
          {cfg.assertions.length === 0 ? (
            "None"
          ) : (
            <ul className="flex flex-col gap-0.5 font-mono text-[12.5px]">
              {cfg.assertions.map((a) => (
                <li key={a.key} className={cn(!a.enabled && "text-muted line-through")}>
                  {a.source === "header" ? `header ${a.path}` : a.path || "$"} {opLabel(a.operator)} {a.operator === "between" ? `${a.min}–${a.max}` : a.text}
                </li>
              ))}
            </ul>
          )}
        </Row>
        <Row k="JSON Schema">{cfg.json_schema.trim() ? "Configured" : "None"}</Row>
        <Row k="Change detection">{cfg.baseline_enabled ? `On · policy: ${cfg.change_policy}` : "Off"}</Row>
        <Row k="Incident after">{cfg.failure_threshold} consecutive failure{cfg.failure_threshold === 1 ? "" : "s"}{cfg.degraded_creates_incident ? " (including degraded)" : ""}{cfg.confirm_failures ? ", confirmed by a re-check" : ""}</Row>
      </Group>
      <Group onEdit={onEdit} title="Notifications" step={4}>
        <Row k="Channels">
          {cfg.notification_channel_ids.length === 0 ? (
            "Workspace defaults"
          ) : (
            <span className="flex flex-wrap gap-1">
              {cfg.notification_channel_ids.map((id) => (
                <Tag key={id}>{channels.data?.find((c) => c.id === id)?.name ?? "Channel"}</Tag>
              ))}
            </span>
          )}
        </Row>
      </Group>
      <section className="pt-4">
        <p className="text-[13px] text-muted">
          {tested ? "Tested with the current configuration." : (
            <>
              Not tested with the current configuration.{" "}
              <button type="button" onClick={() => onEdit(5)} className="font-medium text-accent hover:underline">
                Send a test request
              </button>
            </>
          )}{" "}
          The first scheduled check runs right after you create the monitor. See{" "}
          <Link href="/app/monitors" className="text-accent hover:underline">
            all monitors
          </Link>
          .
        </p>
      </section>
    </div>
  );
}
