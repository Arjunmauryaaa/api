"use client";
/** Shared renderers for check outcomes: failures, timing breakdown, structure changes, test results. */
import { AlertTriangle, CheckCircle2, Info, MinusCircle, ShieldAlert, XCircle } from "lucide-react";
import { cn } from "@/lib/cn";
import { fmtBytes, fmtMs } from "@/lib/format";
import type { Change, Failure } from "@/lib/types";
import { StatusBadge } from "@/components/ui/status";
import { OUTCOME_LABEL, OUTCOME_STATUS, prettyJson, type TestResult } from "./common";

export function FailuresList({ failures }: { failures: Failure[] }) {
  if (!failures.length) return <p className="text-[13px] text-muted">No failed rules.</p>;
  return (
    <ul className="flex flex-col gap-1.5">
      {failures.map((f, i) => (
        <li key={i} className="flex items-start gap-2 text-[13px]">
          <XCircle className="mt-0.5 size-3.5 shrink-0 text-bad" aria-hidden />
          <span className="min-w-0">
            <span className="text-ink">{f.message}</span>
            <span className="ml-2 font-mono text-[11.5px] text-muted">
              {f.rule}
              {f.path ? ` · ${f.path}` : ""}
            </span>
          </span>
        </li>
      ))}
    </ul>
  );
}

type Timings = { dns_ms: number | null; connect_ms: number | null; tls_ms: number | null; ttfb_ms: number | null; total_ms?: number | null };

export function TimingBreakdown({ timings, total }: { timings: Timings; total?: number | null }) {
  const rows: [string, number | null][] = [
    ["DNS", timings.dns_ms],
    ["Connect", timings.connect_ms],
    ["TLS", timings.tls_ms],
    ["Time to first byte", timings.ttfb_ms],
  ];
  const t = total ?? timings.total_ms ?? null;
  const max = Math.max(1, t ?? 0, ...rows.map(([, v]) => v ?? 0));
  return (
    <dl className="flex flex-col gap-1.5">
      {rows.map(([label, v]) => (
        <div key={label} className="grid grid-cols-[120px_1fr_72px] items-center gap-3 text-[12.5px]">
          <dt className="text-muted">{label}</dt>
          <div className="h-1.5 rounded-full bg-[#eef0f4]" aria-hidden>
            {v != null && <div className="h-1.5 rounded-full bg-accent/70" style={{ width: `${Math.max(2, (v / max) * 100)}%` }} />}
          </div>
          <dd className="text-right font-mono tabular-nums text-ink">{v == null ? "n/a" : fmtMs(v)}</dd>
        </div>
      ))}
      {t != null && (
        <div className="grid grid-cols-[120px_1fr_72px] items-center gap-3 border-t border-line pt-1.5 text-[12.5px]">
          <dt className="font-medium text-ink">Total</dt>
          <span />
          <dd className="text-right font-mono font-medium tabular-nums text-ink">{fmtMs(t)}</dd>
        </div>
      )}
    </dl>
  );
}

const SEV: Record<Change["severity"], { label: string; Icon: typeof Info; cls: string; desc: string }> = {
  breaking: { label: "Breaking", Icon: ShieldAlert, cls: "text-bad", desc: "Removed fields or incompatible type changes that can break integrations." },
  warning: { label: "Warning", Icon: AlertTriangle, cls: "text-[#a86513]", desc: "Compatible type changes or values that became null." },
  informational: { label: "Informational", Icon: Info, cls: "text-info", desc: "New fields. Usually safe." },
};

/** Structure changes grouped by severity, each with an icon + label (never colour alone). */
export function ChangesList({ changes, empty = "No structure changes compared with the baseline." }: { changes: Change[]; empty?: string }) {
  if (!changes.length)
    return (
      <p className="flex items-center gap-2 text-[13px] text-ok">
        <CheckCircle2 className="size-4" aria-hidden /> {empty}
      </p>
    );
  return (
    <div className="flex flex-col gap-4">
      {(["breaking", "warning", "informational"] as const).map((sev) => {
        const list = changes.filter((c) => c.severity === sev);
        if (!list.length) return null;
        const s = SEV[sev];
        return (
          <section key={sev} aria-label={`${s.label} changes`}>
            <h4 className={cn("flex items-center gap-1.5 text-[13px] font-semibold", s.cls)}>
              <s.Icon className="size-4" aria-hidden /> {s.label}
              <span className="font-mono text-[12px] font-normal text-muted">({list.length})</span>
            </h4>
            <p className="mb-1.5 text-[12px] text-muted">{s.desc}</p>
            <ul className="divide-y divide-line rounded-[8px] border border-line">
              {list.map((c, i) => (
                <li key={i} className="flex items-center justify-between gap-3 px-3 py-1.5 text-[12.5px]">
                  <span className="min-w-0 truncate font-mono text-ink" title={c.path}>
                    {c.path}
                  </span>
                  <span className="shrink-0 text-muted">{c.kind === "added" ? "Added" : c.kind === "removed" ? "Removed" : c.message.split(": ").slice(1).join(": ") || "Type changed"}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

export function ValidationLabel({ passed }: { passed: boolean | null }) {
  if (passed == null)
    return (
      <span className="inline-flex items-center gap-1 text-[12.5px] text-muted">
        <MinusCircle className="size-3.5" aria-hidden /> —
      </span>
    );
  return passed ? (
    <span className="inline-flex items-center gap-1 text-[12.5px] text-ok">
      <CheckCircle2 className="size-3.5" aria-hidden /> Passed
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-[12.5px] text-bad">
      <XCircle className="size-3.5" aria-hidden /> Failed
    </span>
  );
}

export function CodeBlock({ text, className, label }: { text: string; className?: string; label?: string }) {
  return (
    <pre
      tabIndex={0}
      aria-label={label}
      className={cn("code-area max-h-[360px] overflow-auto rounded-[8px] border border-line bg-[#fbfbfc] p-3 text-[12.5px] text-ink", className)}
    >
      {text}
    </pre>
  );
}

/** Result of POST /monitors/test. */
export function TestResultView({ result }: { result: TestResult }) {
  const r = result.response;
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2 rounded-[9px] border border-line bg-surface px-4 py-3">
        <StatusBadge status={OUTCOME_STATUS[result.outcome]} label={OUTCOME_LABEL[result.outcome]} />
        <dl className="flex flex-wrap gap-x-6 gap-y-1 text-[13px]">
          <div className="flex gap-1.5">
            <dt className="text-muted">Status</dt>
            <dd className="font-mono tabular-nums text-ink">{r.status_code ?? "—"} {r.reason ?? ""}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-muted">Response time</dt>
            <dd className="font-mono tabular-nums text-ink">{fmtMs(r.latency_ms)}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-muted">Size</dt>
            <dd className="font-mono tabular-nums text-ink">{fmtBytes(r.response_bytes)}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-muted">Fields detected</dt>
            <dd className="font-mono tabular-nums text-ink">{result.fields_detected}</dd>
          </div>
          <div className="flex gap-1.5">
            <dt className="text-muted">Region</dt>
            <dd className="text-ink">{r.region}</dd>
          </div>
        </dl>
      </div>

      {r.error_message && (
        <div role="alert" className="rounded-[8px] border border-[#f3c9c9] bg-bad-soft px-3 py-2 text-[13px] text-bad">
          <span className="font-mono text-[12px]">{r.error_type ?? "error"}</span>: {r.error_message}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <section>
          <h4 className="mb-2 text-[13px] font-semibold text-ink">Validation</h4>
          <div className="mb-2">
            <ValidationLabel passed={result.validation_passed} />
          </div>
          <FailuresList failures={result.failures} />
        </section>
        <section>
          <h4 className="mb-2 text-[13px] font-semibold text-ink">Timing</h4>
          <TimingBreakdown timings={r.timings} total={r.latency_ms} />
          {(r.redirects ?? 0) > 0 && (
            <p className="mt-2 text-[12px] text-muted">
              Followed {r.redirects} redirect(s) to <span className="font-mono">{r.final_url}</span>
            </p>
          )}
        </section>
      </div>

      <section>
        <h4 className="mb-2 flex items-center justify-between text-[13px] font-semibold text-ink">
          Response preview
          <span className="font-mono text-[12px] font-normal text-muted">{r.content_type ?? "no content type"}</span>
        </h4>
        {r.body ? <CodeBlock text={prettyJson(r.body)} label="Response body" /> : <p className="text-[13px] text-muted">Empty response body.</p>}
        {r.truncated && <p className="mt-1 text-[12px] text-muted">Preview truncated to the first 64 KB.</p>}
      </section>
    </div>
  );
}
