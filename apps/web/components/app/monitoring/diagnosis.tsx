"use client";
/**
 * Detailed-view rendering of the backend failure diagnosis (MonitorResult.diagnosis):
 * headline, explanation, whose side, the phase stepper, suggestions, facts and the exact (masked) response.
 */
import { AlertTriangle, Building2, CheckCircle2, ChevronDown, ChevronRight, CircleHelp, Globe, Lightbulb, Settings2, XCircle } from "lucide-react";
import { useId, useState } from "react";
import { cn } from "@/lib/cn";
import { fmtDateTime, fmtMs, timeAgo } from "@/lib/format";
import type { Diagnosis, DiagnosisCert, DiagnosisPhase, DiagnosisWho, LastFailure } from "@/lib/types";
import { CopyButton } from "@/components/ui/copy-button";
import { CodeBlock } from "./results";

const WHO: Record<DiagnosisWho, { label: string; Icon: typeof Globe; cls: string; hint: string }> = {
  api_provider: { label: "API provider's side", Icon: Building2, cls: "border-[#f3c9c9] bg-bad-soft text-bad", hint: "The problem is in the API itself. Contact whoever runs it." },
  your_settings: { label: "Your settings", Icon: Settings2, cls: "border-[#f1dcb6] bg-warn-soft text-[#8a5210]", hint: "Something in this monitor's setup needs a change." },
  network: { label: "Network", Icon: Globe, cls: "border-line bg-info-soft text-info", hint: "Something between us and the API. Usually temporary." },
  third_party: { label: "Third-party service", Icon: Building2, cls: "border-line bg-info-soft text-info", hint: "A service your app depends on reports a problem. It's on their side, not yours." },
  unknown: { label: "Not sure yet", Icon: CircleHelp, cls: "border-line bg-[#eef0f4] text-muted", hint: "We couldn't tell whose side the problem is on." },
};

export function WhoChip({ who }: { who?: DiagnosisWho | null }) {
  const w = WHO[who ?? "unknown"] ?? WHO.unknown;
  return (
    <span title={w.hint} className={cn("inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] font-medium whitespace-nowrap", w.cls)}>
      <w.Icon className="size-3.5" aria-hidden />
      <span className="sr-only">Whose side: </span>
      {w.label}
    </span>
  );
}

type Step = { id: string; label: string; phases: DiagnosisPhase[] };
const STEPS: Step[] = [
  { id: "dns", label: "Find server", phases: ["dns"] },
  { id: "connect", label: "Connect", phases: ["connect"] },
  { id: "tls", label: "Secure connection", phases: ["tls"] },
  { id: "request", label: "Send request", phases: ["request"] },
  { id: "response", label: "Response", phases: ["response"] },
  { id: "checks", label: "Checks", phases: ["validation"] },
];

/** DNS → Connect → Secure connection → Request → Response → Checks, with the failed step marked. */
export function PhaseStepper({ phase, https = true }: { phase?: DiagnosisPhase | null; https?: boolean }) {
  const steps: Step[] = phase === "setup" ? [{ id: "setup", label: "Sign-in step", phases: ["setup"] }, ...STEPS] : STEPS;
  const failIdx = steps.findIndex((s) => phase != null && s.phases.includes(phase));
  return (
    <ol className="flex flex-wrap items-center gap-x-1 gap-y-1.5 text-[12px]" aria-label="Where the check failed">
      {steps.map((s, i) => {
        const skipped = s.id === "tls" && !https;
        const state = failIdx < 0 ? "unknown" : i < failIdx ? "ok" : i === failIdx ? "failed" : "notrun";
        return (
          <li key={s.id} className="flex items-center gap-1">
            <span
              className={cn(
                "inline-flex items-center gap-1 rounded-[6px] border px-1.5 py-0.5",
                state === "ok" && !skipped && "border-[#cde9d6] bg-ok-soft text-ok",
                state === "failed" && "border-[#f3c9c9] bg-bad-soft font-semibold text-bad",
                (state === "notrun" || state === "unknown" || skipped) && "border-line bg-bg text-muted",
              )}
              aria-current={state === "failed" ? "step" : undefined}
            >
              {state === "ok" && !skipped && <CheckCircle2 className="size-3" aria-hidden />}
              {state === "failed" && <XCircle className="size-3" aria-hidden />}
              {s.label}
              <span className="sr-only">
                {skipped ? " (not used)" : state === "ok" ? " (passed)" : state === "failed" ? " (failed here)" : " (not reached)"}
              </span>
            </span>
            {i < steps.length - 1 && <ChevronRight className="size-3 text-muted" aria-hidden />}
          </li>
        );
      })}
    </ol>
  );
}

function fmtVal(v: unknown): string {
  if (v == null) return "—";
  if (typeof v === "string") return v;
  return JSON.stringify(v);
}

/** Plain list of every fact the diagnosis carries. */
export function FactsList({ d }: { d: Diagnosis }) {
  const x = d.details ?? {};
  const cert = (x.cert ?? null) as DiagnosisCert | null;
  const rows: [string, React.ReactNode][] = [];
  if (x.method || x.url_path) rows.push(["Request", <span key="r" className="font-mono">{[x.method, x.url_path].filter(Boolean).join(" ")}</span>]);
  if (x.host) rows.push(["Server", <span key="h" className="font-mono">{x.host}{x.port ? `:${x.port}` : ""}{x.ip && x.ip !== x.host ? ` (${x.ip})` : ""}</span>]);
  if (x.status_code) rows.push(["Answer", <span key="s" className="font-mono">{x.status_code} {x.status_text ?? ""}</span>]);
  if (x.api_error_message) rows.push(["The API said", <q key="m" className="font-mono">{x.api_error_message}</q>]);
  if (x.retry_after != null) rows.push(["Retry-After", <span key="ra" className="font-mono">{String(x.retry_after)}</span>]);
  if (x.www_authenticate) rows.push(["Expected sign-in", <span key="wa" className="font-mono">{x.www_authenticate}</span>]);
  if (x.elapsed_ms != null) rows.push(["Waited", `${fmtMs(x.elapsed_ms)}${x.timeout_ms ? ` (timeout ${fmtMs(x.timeout_ms)})` : ""}`]);
  if (x.latency_ms != null) rows.push(["Response time", `${fmtMs(x.latency_ms)}${x.latency_limit_ms ? ` (limit ${fmtMs(x.latency_limit_ms)})` : ""}`]);
  if (cert) {
    const exp = cert.not_after ? fmtDateTime(cert.not_after) : null;
    const days = cert.days_left;
    rows.push([
      "Certificate",
      <span key="c">
        {[cert.subject, cert.issuer ? `issued by ${cert.issuer}` : null].filter(Boolean).join(", ")}
        {exp && <> · {days != null && days < 0 ? `expired ${exp} (${Math.abs(days)} days ago)` : `expires ${exp}${days != null ? ` (in ${days} days)` : ""}`}</>}
        {cert.hostname_match === false && <> · doesn&apos;t cover this host</>}
      </span>,
    ]);
  }
  if (x.setup_step) rows.push(["Sign-in step", `${x.setup_step.name ?? "Sign in"}${x.setup_step.status_code ? ` answered ${x.setup_step.status_code}` : ""}${x.setup_step.reason ? `: ${x.setup_step.reason}` : ""}`]);
  if (x.json_error) {
    const je = x.json_error as { message?: string; line?: number; column?: number; snippet?: string };
    rows.push(["JSON error", <span key="j">{je.message}{je.line ? ` at line ${je.line}, column ${je.column}` : ""}{je.snippet && <code className="ml-1 rounded bg-bg px-1 font-mono text-[11.5px]">{je.snippet}</code>}</span>]);
  }
  if (x.redirects?.length) rows.push(["Redirects", <span key="rd" className="font-mono text-[11.5px]">{x.redirects.map((r) => `${r.status} → ${r.location}`).join("  ·  ")}</span>]);
  return (
    <div className="flex flex-col gap-3">
      {rows.length > 0 && (
        <dl className="grid grid-cols-1 gap-x-4 gap-y-1.5 text-[12.5px] sm:grid-cols-[150px_1fr]">
          {rows.map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-muted">{k}</dt>
              <dd className="min-w-0 break-words text-ink">{v}</dd>
            </div>
          ))}
        </dl>
      )}
      {!!x.failed_checks?.length && (
        <FactTable title="Checks that failed" head={["Check", "Expected", "Got"]} rows={x.failed_checks.map((f) => [f.label ?? f.path ?? "", fmtVal(f.expected), fmtVal(f.actual)])} />
      )}
      {!!x.schema_errors?.length && <FactTable title="Schema problems" head={["Field", "Problem"]} rows={x.schema_errors.map((e) => [e.path ?? "", e.message ?? ""])} />}
      {!!x.changes?.length && (
        <FactTable
          title="Format changes vs. the approved baseline"
          head={["Field", "Change"]}
          rows={x.changes.map((c) => [c.path ?? "", c.kind === "removed" ? `removed (was ${fmtVal(c.from)})` : c.kind === "added" ? `added (${fmtVal(c.to)})` : `${fmtVal(c.from)} → ${fmtVal(c.to)}`])}
        />
      )}
    </div>
  );
}

function FactTable({ title, head, rows }: { title: string; head: string[]; rows: string[][] }) {
  return (
    <div>
      <h5 className="mb-1 text-[12px] font-semibold text-ink">{title}</h5>
      <div className="overflow-x-auto rounded-[8px] border border-line">
        <table className="w-full text-left text-[12px]">
          <thead className="bg-[#fbfbfc] text-muted">
            <tr>{head.map((h) => <th key={h} scope="col" className="px-2.5 py-1 font-medium">{h}</th>)}</tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r, i) => (
              <tr key={i}>{r.map((c, j) => <td key={j} className={cn("px-2.5 py-1 align-top", j > 0 && "font-mono text-[11.5px]")}>{c}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function prettyBody(s: string): string {
  try {
    return JSON.stringify(JSON.parse(s), null, 2);
  } catch {
    return s;
  }
}

/** "Show the exact response": masked status, allow-listed headers and a ≤2 KB body excerpt. */
export function EvidenceBlock({ d }: { d: Diagnosis }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  const ev = d.evidence;
  if (!ev) return null;
  const headers = Object.entries(ev.response_headers ?? {});
  const text = [
    `HTTP ${ev.status_code ?? ""} ${d.details?.status_text ?? ""}`.trim(),
    ...headers.map(([k, v]) => `${k}: ${v}`),
    "",
    ev.body_excerpt ? prettyBody(ev.body_excerpt) : "(no body kept)",
  ].join("\n");
  return (
    <div>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-controls={id} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-accent hover:underline">
        {open ? <ChevronDown className="size-3.5" aria-hidden /> : <ChevronRight className="size-3.5" aria-hidden />}
        {open ? "Hide the exact response" : "Show the exact response"}
      </button>
      {open && (
        <div id={id} className="mt-2 flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11.5px] text-muted">Secrets are masked and only safe headers are kept{ev.body_truncated ? "; body cut to 2 KB" : ""}.</p>
            <CopyButton value={text} label="Copy response" />
          </div>
          <CodeBlock text={text} label="Exact response from the API (masked)" className="max-h-[300px]" />
        </div>
      )}
    </div>
  );
}

/** The full diagnosis body (monitor panel, history rows, incidents). */
export function DiagnosisBody({ d, onEditChecks, compact }: { d: Diagnosis; onEditChecks?: () => void; compact?: boolean }) {
  const [facts, setFacts] = useState(!compact);
  const scheme = d.details?.scheme;
  const https = scheme ? scheme === "https" : d.details?.port ? d.details.port !== 80 : true;
  return (
    <div className="flex flex-col gap-3">
      {d.explanation && <p className="text-[13px] leading-relaxed text-ink">{d.explanation}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <WhoChip who={d.who} />
        {d.code && <span className="font-mono text-[11px] text-muted">{d.code}</span>}
      </div>
      <PhaseStepper phase={d.phase} https={https} />
      {!!d.suggestions?.length && (
        <div>
          <h5 className="mb-1 flex items-center gap-1 text-[12.5px] font-semibold text-ink">
            <Lightbulb className="size-3.5 text-[#a86513]" aria-hidden /> What you can do
          </h5>
          <ul className="ml-5 list-disc space-y-0.5 text-[13px] text-ink">
            {d.suggestions.map((s, i) => <li key={i}>{s}</li>)}
          </ul>
          {d.who === "your_settings" && onEditChecks && (
            <button type="button" onClick={onEditChecks} className="mt-2 inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-line bg-surface px-2.5 text-[13px] font-medium text-ink hover:border-line-strong">
              <Settings2 className="size-3.5" aria-hidden /> Edit checks
            </button>
          )}
        </div>
      )}
      {compact ? (
        <div>
          <button type="button" onClick={() => setFacts((f) => !f)} aria-expanded={facts} className="inline-flex items-center gap-1 text-[12.5px] font-medium text-accent hover:underline">
            {facts ? <ChevronDown className="size-3.5" aria-hidden /> : <ChevronRight className="size-3.5" aria-hidden />} Facts
          </button>
          {facts && <div className="mt-2"><FactsList d={d} /></div>}
        </div>
      ) : (
        <FactsList d={d} />
      )}
      <EvidenceBlock d={d} />
    </div>
  );
}

/** Prominent "Why it's failing" / "Last problem" panel at the top of the monitor detail page. */
export function WhyFailingPanel({ lastFailure, onEditChecks }: { lastFailure?: LastFailure | null; onEditChecks?: () => void }) {
  const d = lastFailure?.diagnosis;
  if (!lastFailure || !d) return null;
  const ongoing = lastFailure.ongoing ?? true;
  const n = lastFailure.consecutive_failures ?? 0;
  return (
    <section aria-labelledby="why-failing-title" className={cn("mb-5 rounded-[12px] border px-4 py-4 sm:px-5", ongoing ? "border-[#f3c9c9] bg-[#fffafa]" : "border-line bg-surface")}>
      <div className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className={cn("flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide", ongoing ? "text-bad" : "text-muted")}>
            {ongoing ? <XCircle className="size-3.5" aria-hidden /> : <AlertTriangle className="size-3.5" aria-hidden />}
            <span id="why-failing-title">{ongoing ? "Why it's failing" : "Last problem"}</span>
          </p>
          <h2 className="mt-1 text-[16px] font-semibold leading-snug text-ink">{d.headline}</h2>
        </div>
        <p className="text-[12px] text-muted sm:text-right">
          {ongoing ? (
            <>
              Failing since {timeAgo(lastFailure.failing_since)}
              {n > 0 && <> · {n} check{n === 1 ? "" : "s"} in a row</>}
            </>
          ) : (
            <>
              Seen {timeAgo(lastFailure.checked_at)}
              {lastFailure.last_success_at && <> · healthy since {timeAgo(lastFailure.last_success_at)}</>}
            </>
          )}
          <br />
          Last seen {fmtDateTime(lastFailure.checked_at, { second: "2-digit" })}
        </p>
      </div>
      <DiagnosisBody d={d} onEditChecks={onEditChecks} compact={!ongoing} />
    </section>
  );
}
