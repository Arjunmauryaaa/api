"use client";
import Link from "next/link";
import { Activity, CheckCircle2, Clock, Eye, EyeOff, Globe, HardDrive, Plus, RotateCcw, Send, Square, Trash2, XCircle } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Input, Select, Textarea } from "@/components/ui/field";
import { CodeOutput, EmptyState, Notice, Panel, StatusItem, ToolButton, ToolFrame } from "@/components/tools/tool-ui";
import { Metric, MetricStrip, PaneHeader, ToolbarChip } from "@/components/tools/tool-parts";
import { cn } from "@/lib/cn";
import {
  explainProbeError,
  formatBytes,
  formatMs,
  isSensitiveHeader,
  PROBE_METHODS,
  ProbeError,
  prettyBody,
  runProbe,
  toCurl,
  validateHeaders,
  validateProbeUrl,
  type ProbeMethod,
  type ProbeRequest,
  type ProbeResult,
  type ProbeTimings,
} from "@/lib/tools/probe";

type Row = { id: number; name: string; value: string; reveal: boolean };

const SAMPLE = {
  url: "https://httpbin.org/get",
  method: "GET" as ProbeMethod,
  headers: [{ name: "Accept", value: "application/json" }],
};

export function ApiStatusChecker() {
  const formId = useId();
  const seq = useRef(1);
  const [url, setUrl] = useState("");
  const [method, setMethod] = useState<ProbeMethod>("GET");
  const [rows, setRows] = useState<Row[]>([{ id: 0, name: "", value: "", reveal: false }]);
  const [body, setBody] = useState("");
  const [timeoutS, setTimeoutS] = useState(10);
  const [loading, setLoading] = useState(false);
  const [inputError, setInputError] = useState<string | null>(null);
  const [error, setError] = useState<ProbeError | null>(null);
  const [result, setResult] = useState<ProbeResult | null>(null);
  const [sent, setSent] = useState<ProbeRequest | null>(null);
  const abort = useRef<AbortController | null>(null);

  const bodyAllowed = method !== "GET" && method !== "HEAD";

  const request = (): ProbeRequest => ({
    url: url.trim(),
    method,
    headers: rows.map((r) => ({ name: r.name, value: r.value })),
    body: bodyAllowed && body ? body : undefined,
    timeout_ms: timeoutS * 1000,
  });

  async function send(e?: React.FormEvent) {
    e?.preventDefault();
    const req = request();
    const err = validateProbeUrl(req.url) ?? validateHeaders(req.headers);
    if (err) {
      setInputError(err);
      return;
    }
    setInputError(null);
    setError(null);
    setResult(null);
    setLoading(true);
    const ctrl = new AbortController();
    abort.current = ctrl;
    try {
      const res = await runProbe(req, ctrl.signal);
      setResult(res);
      setSent(req);
    } catch (x) {
      setError(x instanceof ProbeError ? x : new ProbeError("UNAVAILABLE", "The check failed."));
    } finally {
      setLoading(false);
      abort.current = null;
    }
  }

  function loadSample() {
    setUrl(SAMPLE.url);
    setMethod(SAMPLE.method);
    setRows(SAMPLE.headers.map((h) => ({ id: seq.current++, ...h, reveal: false })));
    setBody("");
    setTimeoutS(10);
    setInputError(null);
  }

  function reset() {
    abort.current?.abort();
    setUrl("");
    setMethod("GET");
    setRows([{ id: seq.current++, name: "", value: "", reveal: false }]);
    setBody("");
    setTimeoutS(10);
    setInputError(null);
    setError(null);
    setResult(null);
    setSent(null);
  }

  const updateRow = (id: number, patch: Partial<Row>) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const curl = toCurl(sent ?? request());

  return (
    <div className="flex flex-col gap-5">
      <Notice tone="warn" title="Do not paste production secrets" live={false}>
        Use test credentials or short-lived tokens. Requests are sent from our server, not your browser, and the response is shown only to you.
      </Notice>

      <ToolFrame
        label="API status checker"
        toolbar={
          <ToolbarChip>
            <Globe className="size-3.5 text-info" aria-hidden />
            Sent through our secure checker
          </ToolbarChip>
        }
        actions={
          <>
            <ToolButton onClick={loadSample} disabled={loading}>
              Load sample
            </ToolButton>
            <ToolButton onClick={reset}>
              <RotateCcw className="size-3.5" aria-hidden /> Reset
            </ToolButton>
            <CopyButton value={url.trim() ? curl : ""} label="Copy as cURL" />
          </>
        }
        status={
          <>
            {loading ? (
              <StatusItem>Checking…</StatusItem>
            ) : result ? (
              <StatusItem tone={result.ok ? "ok" : "bad"}>
                {result.status_code ?? "No response"} {result.ok ? "reachable" : "failed"}
              </StatusItem>
            ) : error ? (
              <StatusItem tone="bad">{error.code}</StatusItem>
            ) : (
              <StatusItem>Ready</StatusItem>
            )}
            {result && <StatusItem>{formatMs(result.latency_ms)}</StatusItem>}
            {result && <StatusItem>Region: {result.region || "not available"}</StatusItem>}
            <StatusItem>
              {method} · timeout {timeoutS} s
            </StatusItem>
            <span className="ml-auto hidden sm:inline">Not stored</span>
          </>
        }
      >
        <form id={formId} onSubmit={send} noValidate>
          <div className="flex flex-col gap-2 border-b border-line p-3 sm:flex-row sm:items-end">
            <div className="sm:w-28">
              <label htmlFor={`${formId}-method`} className="mb-1 block text-[12px] font-medium text-muted">
                Method
              </label>
              <Select id={`${formId}-method`} value={method} onChange={(e) => setMethod(e.target.value as ProbeMethod)} className="font-mono text-[13px]">
                {PROBE_METHODS.map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </Select>
            </div>
            <div className="min-w-0 flex-1">
              <label htmlFor={`${formId}-url`} className="mb-1 block text-[12px] font-medium text-muted">
                URL
              </label>
              <Input
                id={`${formId}-url`}
                type="url"
                inputMode="url"
                placeholder="https://api.example.com/health"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                aria-invalid={inputError ? true : undefined}
                aria-describedby={inputError ? `${formId}-err` : undefined}
                className="font-mono text-[13px]"
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <div className="sm:w-24">
              <label htmlFor={`${formId}-timeout`} className="mb-1 block text-[12px] font-medium text-muted">
                Timeout (s)
              </label>
              <Input
                id={`${formId}-timeout`}
                type="number"
                min={1}
                max={10}
                step={1}
                value={timeoutS}
                onChange={(e) => setTimeoutS(Math.min(10, Math.max(1, Math.round(Number(e.target.value) || 1))))}
              />
            </div>
            <div className="flex gap-2">
              <Button type="submit" loading={loading} className="flex-1 sm:flex-none">
                {!loading && <Send className="size-4" aria-hidden />}
                {loading ? "Checking…" : "Send request"}
              </Button>
              {loading && (
                <Button variant="secondary" onClick={() => abort.current?.abort()}>
                  <Square className="size-3.5" aria-hidden /> Cancel
                </Button>
              )}
            </div>
          </div>
          {inputError && (
            <p id={`${formId}-err`} role="alert" className="flex items-center gap-1.5 border-b border-line bg-bad-soft px-3 py-2 text-[13px] text-bad">
              <XCircle className="size-4" aria-hidden /> {inputError}
            </p>
          )}

          <div className="grid lg:grid-cols-2 lg:divide-x lg:divide-line">
            <fieldset className="min-w-0">
              <legend className="sr-only">Headers</legend>
              <PaneHeader label="Headers" meta={`${rows.filter((r) => r.name.trim()).length} set`} />
              <ul className="flex flex-col gap-2 p-3">
                {rows.map((r, i) => {
                  const sensitive = isSensitiveHeader(r.name);
                  return (
                    <li key={r.id} className="flex items-center gap-2">
                      <div className="w-[40%] shrink-0">
                        <Input
                          aria-label={`Header ${i + 1} name`}
                          placeholder="Header name"
                          value={r.name}
                          onChange={(e) => updateRow(r.id, { name: e.target.value })}
                          className="font-mono text-[13px]"
                          autoComplete="off"
                          spellCheck={false}
                        />
                      </div>
                      <div className="relative min-w-0 flex-1">
                        <Input
                          aria-label={`Header ${i + 1} value`}
                          placeholder="Value"
                          type={sensitive && !r.reveal ? "password" : "text"}
                          value={r.value}
                          onChange={(e) => updateRow(r.id, { value: e.target.value })}
                          className={cn("font-mono text-[13px]", sensitive && "pr-9")}
                          autoComplete="off"
                          spellCheck={false}
                        />
                        {sensitive && (
                          <button
                            type="button"
                            onClick={() => updateRow(r.id, { reveal: !r.reveal })}
                            className="absolute inset-y-0 right-1 my-auto flex size-7 items-center justify-center rounded-md text-muted hover:text-ink"
                            aria-label={r.reveal ? `Hide ${r.name} value` : `Show ${r.name} value`}
                            aria-pressed={r.reveal}
                          >
                            {r.reveal ? <EyeOff className="size-4" aria-hidden /> : <Eye className="size-4" aria-hidden />}
                          </button>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => setRows((rs) => (rs.length > 1 ? rs.filter((x) => x.id !== r.id) : [{ id: seq.current++, name: "", value: "", reveal: false }]))}
                        className="flex size-9 shrink-0 items-center justify-center rounded-[8px] text-muted hover:bg-bg hover:text-bad"
                        aria-label={`Remove header ${i + 1}`}
                      >
                        <Trash2 className="size-4" aria-hidden />
                      </button>
                    </li>
                  );
                })}
                <li>
                  <ToolButton
                    onClick={() => setRows((rs) => [...rs, { id: seq.current++, name: "", value: "", reveal: false }])}
                    disabled={rows.length >= 20}
                  >
                    <Plus className="size-3.5" aria-hidden /> Add header
                  </ToolButton>
                </li>
              </ul>
            </fieldset>
            <div className="min-w-0 border-t border-line lg:border-t-0">
              <PaneHeader
                label={<label htmlFor={`${formId}-body`}>Request body</label>}
                meta={!bodyAllowed ? `not sent with ${method}` : "raw text or JSON"}
              />
              <Textarea
                id={`${formId}-body`}
                rows={6}
                value={body}
                onChange={(e) => setBody(e.target.value)}
                disabled={!bodyAllowed}
                placeholder={bodyAllowed ? '{"name": "test"}' : "GET and HEAD requests have no body."}
                className="code-area rounded-none border-0 focus:ring-inset"
                spellCheck={false}
              />
            </div>
          </div>
        </form>
      </ToolFrame>

      <div aria-live="polite" className="flex flex-col gap-5">
        {error && (
          <Notice tone={error.code === "ABORTED" ? "info" : "bad"} title={error.code === "ABORTED" ? "Cancelled" : `Check failed (${error.code})`}>
            <p>{error.message}</p>
            {explainProbeError(error.code) && <p className="mt-1 text-muted">{explainProbeError(error.code)}</p>}
          </Notice>
        )}
        {result && sent && <ProbeResultView result={result} curl={toCurl(sent)} />}
        {!result && !error && !loading && (
          <div className="rounded-[12px] border border-dashed border-line-strong bg-surface">
            <EmptyState
              icon={<Activity className="size-5" aria-hidden />}
              title="No request sent yet"
              action={
                <ToolButton onClick={loadSample}>Load sample request</ToolButton>
              }
            >
              Enter a public URL and press Send. You will see the status, a timing breakdown, headers and the body here.
            </EmptyState>
          </div>
        )}
        {loading && (
          <div aria-hidden className="flex flex-col gap-3">
            <div className="skeleton h-20 w-full" />
            <div className="skeleton h-40 w-full" />
          </div>
        )}
      </div>
    </div>
  );
}

function ProbeResultView({ result, curl }: { result: ProbeResult; curl: string }) {
  const body = prettyBody(result.body, result.content_type);
  const headerEntries = Object.entries(result.headers ?? {});
  const failedBeforeResponse = result.status_code == null;
  return (
    <div className="flex flex-col gap-4">
      <div
        className={cn(
          "flex flex-wrap items-center gap-3 rounded-[12px] border px-4 py-3",
          result.ok ? "border-[#cde8dc] bg-ok-soft" : "border-[#f1cccc] bg-bad-soft",
        )}
      >
        <span className={cn("inline-flex items-center gap-1.5 text-[15px] font-semibold", result.ok ? "text-ok" : "text-bad")}>
          {result.ok ? <CheckCircle2 className="size-5" aria-hidden /> : <XCircle className="size-5" aria-hidden />}
          {result.ok ? "Reachable" : "Failed"}
        </span>
        <span className="font-mono text-[18px] font-semibold text-ink">
          {result.status_code ?? "No response"}
          {result.reason && <span className="ml-2 text-[14px] font-medium text-muted">{result.reason}</span>}
        </span>
        <span className="text-[13px] text-muted sm:ml-auto">
          Measured from <strong className="font-medium text-ink">{result.region || "our server"}</strong> at{" "}
          <time dateTime={result.checked_at}>{formatDate(result.checked_at)}</time>
        </span>
      </div>

      <MetricStrip>
        <Metric
          label="Status"
          icon={result.ok ? <CheckCircle2 className="size-3.5" aria-hidden /> : <XCircle className="size-3.5" aria-hidden />}
          tone={result.ok ? "ok" : "bad"}
          value={<span className="font-mono">{result.status_code ?? "—"}</span>}
          hint={result.reason ?? (result.ok ? "Reachable" : "Failed")}
        />
        <Metric label="Total time" icon={<Clock className="size-3.5" aria-hidden />} value={formatMs(result.latency_ms)} hint={`TTFB ${formatMs(result.timings?.ttfb_ms)}`} />
        <Metric
          label="Size"
          icon={<HardDrive className="size-3.5" aria-hidden />}
          value={formatBytes(result.response_bytes)}
          hint={result.truncated ? "Body truncated" : (result.content_type ?? "No content type")}
        />
        <Metric
          label="Region"
          icon={<Globe className="size-3.5" aria-hidden />}
          value={<span className="text-[15px]">{result.region || "not available"}</span>}
          hint={`${result.redirects?.length ?? 0} redirect${(result.redirects?.length ?? 0) === 1 ? "" : "s"}`}
        />
      </MetricStrip>

      {(result.error_type || result.error_message) && (
        <Notice tone="bad" title={result.error_type ?? "Request error"} live={false}>
          {result.error_message ?? "The request did not complete."}
        </Notice>
      )}
      {result.status_code != null && !result.ok && !result.error_type && (
        <p className="text-[13px] text-muted">
          The server responded, but with a non-success status. See the{" "}
          <Link className="text-accent underline underline-offset-2" href="/tools/http-status-code-lookup">
            HTTP status code reference
          </Link>
          .
        </p>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Timing waterfall">
          <TimingBars timings={result.timings} />
          {failedBeforeResponse && (
            <p className="px-4 pb-4 text-[12.5px] text-muted">Phases after the failure point are not available.</p>
          )}
        </Panel>
        <Panel title="Request path">
          <div className="p-4 text-[13px]">
            {result.redirects?.length ? (
              <ol className="flex flex-col gap-1.5">
                {result.redirects.map((r, i) => (
                  <li key={`${r}-${i}`} className="font-mono break-all text-muted">
                    {i + 1}. {r}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="text-muted">No redirects were followed.</p>
            )}
            <p className="mt-3 text-[12px] font-medium text-muted">Final URL</p>
            <p className="font-mono break-all text-ink">{result.final_url ?? "not available"}</p>
          </div>
        </Panel>
      </div>

      <Panel title={`Response headers (${headerEntries.length})`}>
        {headerEntries.length ? (
          <div className="max-h-80 overflow-auto">
            <table className="w-full table-fixed text-left text-[13px]">
              <colgroup>
                <col className="w-[40%]" />
                <col />
              </colgroup>
              <thead className="sticky top-0 bg-surface">
                <tr className="border-b border-line">
                  <th scope="col" className="px-4 py-2 font-semibold text-ink">Name</th>
                  <th scope="col" className="px-4 py-2 font-semibold text-ink">Value</th>
                </tr>
              </thead>
              <tbody>
                {headerEntries.map(([k, v]) => (
                  <tr key={k} className="border-b border-line last:border-0 align-top">
                    <td className="px-4 py-1.5 font-mono text-muted [overflow-wrap:anywhere]">{k}</td>
                    <td className="px-4 py-1.5 font-mono text-ink [overflow-wrap:anywhere]">{v}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="p-4 text-[13px] text-muted">No headers were received.</p>
        )}
      </Panel>

      <Panel
        title={body.json ? "Response body (JSON, formatted)" : "Response body"}
        actions={
          <>
            <CopyButton value={body.text} label="Copy body" />
            <CopyButton value={curl} label="Copy as cURL" />
          </>
        }
      >
        {result.truncated && (
          <p className="border-b border-line bg-warn-soft px-3 py-1.5 text-[12.5px] text-[#a86513]">
            The body was truncated by the checker; only the first part is shown.
          </p>
        )}
        <CodeOutput value={body.text} label="Response body" className="max-h-[480px]" empty="No body was returned." />
      </Panel>
    </div>
  );
}

const PHASES: { key: keyof ProbeTimings; label: string }[] = [
  { key: "dns_ms", label: "DNS lookup" },
  { key: "connect_ms", label: "TCP connect" },
  { key: "tls_ms", label: "TLS handshake" },
  { key: "ttfb_ms", label: "Time to first byte" },
  { key: "total_ms", label: "Total" },
];

/**
 * Timing waterfall. The checker reports each phase's own duration, so bars are laid out one after another;
 * a phase the checker could not measure is shown as "not available" and takes no space.
 */
export function TimingBars({ timings }: { timings: ProbeTimings }) {
  const phases = PHASES.filter((p) => p.key !== "total_ms");
  const sum = phases.reduce((acc, p) => acc + (timings[p.key] ?? 0), 0);
  const scale = Math.max(1, sum, timings.total_ms ?? 0);
  const starts = phases.map((_, i) => phases.slice(0, i).reduce((acc, q) => acc + (timings[q.key] ?? 0), 0));
  return (
    <div className="p-4">
      <ul className="flex flex-col gap-2.5">
        {phases.map((p, i) => {
          const v = timings[p.key];
          const start = starts[i];
          return (
            <li key={p.key} className="grid grid-cols-[112px_minmax(0,1fr)_76px] items-center gap-3 text-[13px] sm:grid-cols-[130px_minmax(0,1fr)_88px]">
              <span className="text-muted">{p.label}</span>
              <span className="relative h-3 rounded-[3px] bg-bg" aria-hidden>
                {v != null && (
                  <span
                    className="absolute inset-y-0 rounded-[3px] bg-accent"
                    style={{ left: `${(start / scale) * 100}%`, width: `${Math.max(1, (v / scale) * 100)}%` }}
                  />
                )}
              </span>
              <span className={cn("text-right font-mono", v == null ? "text-[12px] text-muted" : "text-ink")}>{formatMs(v)}</span>
            </li>
          );
        })}
        <li className="grid grid-cols-[112px_minmax(0,1fr)_76px] items-center gap-3 border-t border-line pt-2.5 text-[13px] sm:grid-cols-[130px_minmax(0,1fr)_88px]">
          <span className="font-medium text-ink">Total</span>
          <span className="relative h-3 rounded-[3px] bg-bg" aria-hidden>
            {timings.total_ms != null && (
              <span className="absolute inset-y-0 left-0 rounded-[3px] bg-ink" style={{ width: `${Math.max(1, (timings.total_ms / scale) * 100)}%` }} />
            )}
          </span>
          <span className={cn("text-right font-mono", timings.total_ms == null ? "text-[12px] text-muted" : "font-semibold text-ink")}>
            {formatMs(timings.total_ms)}
          </span>
        </li>
      </ul>
      <p className="mt-3 text-[12px] text-muted">Phases are drawn in sequence, as measured by the checker.</p>
    </div>
  );
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" });
}

