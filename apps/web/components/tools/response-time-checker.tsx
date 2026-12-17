"use client";
import { ArrowDown, ArrowUp, CheckCircle2, Gauge, Globe, Play, RotateCcw, Sigma, Square, Timer, XCircle } from "lucide-react";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/field";
import { EmptyState, Notice, Panel, StatusItem, ToolButton, ToolFrame } from "@/components/tools/tool-ui";
import { Metric, MetricStrip, ToolbarChip } from "@/components/tools/tool-parts";
import { cn } from "@/lib/cn";
import {
  explainProbeError,
  formatBytes,
  formatMs,
  latencyStats,
  ProbeError,
  runProbe,
  validateProbeUrl,
} from "@/lib/tools/probe";

/** Hard cap on samples per run, enforced here regardless of UI input. */
export const MAX_SAMPLES = 5;

type Sample = {
  n: number;
  at: string;
  ok: boolean;
  status: number | null;
  latency: number | null;
  bytes: number | null;
  error: string | null;
  region: string;
};

export function ResponseTimeChecker() {
  const id = useId();
  const [url, setUrl] = useState("");
  const [method, setMethod] = useState<"GET" | "HEAD">("GET");
  const [count, setCount] = useState(5);
  const [running, setRunning] = useState(false);
  const [samples, setSamples] = useState<Sample[]>([]);
  const [planned, setPlanned] = useState(0);
  const [inputError, setInputError] = useState<string | null>(null);
  const [stopReason, setStopReason] = useState<ProbeError | null>(null);
  const ctrl = useRef<AbortController | null>(null);

  async function start(e?: React.FormEvent) {
    e?.preventDefault();
    const err = validateProbeUrl(url);
    if (err) {
      setInputError(err);
      return;
    }
    setInputError(null);
    setStopReason(null);
    setSamples([]);
    const total = Math.min(MAX_SAMPLES, Math.max(1, Math.floor(count)));
    setPlanned(total);
    setRunning(true);
    const ac = new AbortController();
    ctrl.current = ac;
    try {
      for (let i = 1; i <= total; i++) {
        if (ac.signal.aborted) break;
        try {
          const r = await runProbe({ url, method, headers: [], timeout_ms: 10_000 }, ac.signal);
          setSamples((s) => [
            ...s,
            {
              n: i,
              at: r.checked_at,
              ok: r.ok,
              status: r.status_code,
              latency: r.latency_ms ?? r.timings?.total_ms ?? null,
              bytes: r.response_bytes,
              error: r.error_message ?? r.error_type,
              region: r.region,
            },
          ]);
        } catch (x) {
          const pe = x instanceof ProbeError ? x : new ProbeError("UNAVAILABLE", "The check failed.");
          setStopReason(pe);
          break; // rate limits, blocked destinations and outages all stop the run; partial results stay visible
        }
      }
    } finally {
      setRunning(false);
      ctrl.current = null;
    }
  }

  function reset() {
    ctrl.current?.abort();
    setUrl("");
    setMethod("GET");
    setCount(5);
    setSamples([]);
    setPlanned(0);
    setInputError(null);
    setStopReason(null);
  }

  const latencies = samples.filter((s) => s.latency != null).map((s) => s.latency as number);
  const stats = latencyStats(latencies);
  const region = samples[0]?.region;

  return (
    <div className="flex flex-col gap-5">
      <ToolFrame
        label="API response time checker"
        toolbar={
          <ToolbarChip>
            <Globe className="size-3.5 text-info" aria-hidden />
            Measured by our server{region ? ` · ${region}` : ""}
          </ToolbarChip>
        }
        actions={
          <>
            <ToolButton
              onClick={() => {
                setUrl("https://api.github.com");
                setMethod("GET");
                setCount(5);
                setInputError(null);
              }}
              disabled={running}
            >
              Load sample
            </ToolButton>
            <ToolButton onClick={reset}>
              <RotateCcw className="size-3.5" aria-hidden /> Reset
            </ToolButton>
          </>
        }
        status={
          <>
            {running ? (
              <StatusItem>
                Running {Math.min(samples.length + 1, planned)} of {planned}
              </StatusItem>
            ) : samples.length ? (
              <StatusItem tone={samples.every((x) => x.ok) ? "ok" : "warn"}>
                {samples.filter((x) => x.ok).length}/{samples.length} succeeded
              </StatusItem>
            ) : (
              <StatusItem>Ready</StatusItem>
            )}
            {stats && <StatusItem>p50 {formatMs(stats.p50)}</StatusItem>}
            <StatusItem>
              {method} · up to {MAX_SAMPLES} samples
            </StatusItem>
            <span className="ml-auto hidden sm:inline">Single region, not your browser</span>
          </>
        }
      >
        <form onSubmit={start} noValidate>
          <div className="flex flex-col gap-2 p-3 sm:flex-row sm:items-end">
            <div className="sm:w-24">
              <label htmlFor={`${id}-m`} className="mb-1 block text-[12px] font-medium text-muted">
                Method
              </label>
              <Select id={`${id}-m`} value={method} onChange={(e) => setMethod(e.target.value as "GET" | "HEAD")} disabled={running} className="font-mono text-[13px]">
                <option>GET</option>
                <option>HEAD</option>
              </Select>
            </div>
            <div className="min-w-0 flex-1">
              <label htmlFor={`${id}-u`} className="mb-1 block text-[12px] font-medium text-muted">
                URL
              </label>
              <Input
                id={`${id}-u`}
                type="url"
                inputMode="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder="https://api.example.com/health"
                className="font-mono text-[13px]"
                aria-invalid={inputError ? true : undefined}
                aria-describedby={inputError ? `${id}-err` : `${id}-note`}
                disabled={running}
                autoComplete="off"
                spellCheck={false}
              />
            </div>
            <div className="sm:w-28">
              <label htmlFor={`${id}-n`} className="mb-1 block text-[12px] font-medium text-muted">
                Samples (1–5)
              </label>
              <Select id={`${id}-n`} value={count} onChange={(e) => setCount(Number(e.target.value))} disabled={running}>
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex gap-2">
              <Button type="submit" loading={running} className="flex-1 sm:flex-none">
                {!running && <Play className="size-4" aria-hidden />}
                {running ? "Measuring…" : "Measure"}
              </Button>
              {running && (
                <Button variant="secondary" onClick={() => ctrl.current?.abort()}>
                  <Square className="size-3.5" aria-hidden /> Stop
                </Button>
              )}
            </div>
          </div>
          {inputError && (
            <p id={`${id}-err`} role="alert" className="flex items-center gap-1.5 border-t border-line bg-bad-soft px-3 py-2 text-[13px] text-bad">
              <XCircle className="size-4" aria-hidden /> {inputError}
            </p>
          )}
          {(running || samples.length > 0) && (
            <ol className="flex flex-wrap gap-1.5 border-t border-line px-3 py-2" aria-label="Sample progress">
              {Array.from({ length: planned }, (_, i) => {
                const smp = samples[i];
                const active = running && i === samples.length;
                return (
                  <li
                    key={i}
                    className={cn(
                      "inline-flex h-6 items-center gap-1 rounded-full border px-2 font-mono text-[11.5px]",
                      smp ? (smp.ok ? "border-[#cde8dc] bg-ok-soft text-ok" : "border-[#f1cccc] bg-bad-soft text-bad") : active ? "border-accent text-accent" : "border-line text-muted",
                    )}
                  >
                    {smp ? (smp.ok ? <CheckCircle2 className="size-3" aria-hidden /> : <XCircle className="size-3" aria-hidden />) : null}#{i + 1}
                    {smp ? ` ${formatMs(smp.latency)}` : active ? " running" : " queued"}
                  </li>
                );
              })}
            </ol>
          )}
          {running && (
            <div
              className="h-1 overflow-hidden bg-bg"
              role="progressbar"
              aria-label="Samples completed"
              aria-valuemin={0}
              aria-valuemax={planned}
              aria-valuenow={samples.length}
            >
              <div className="h-full bg-accent transition-[width] duration-200" style={{ width: `${(samples.length / Math.max(planned, 1)) * 100}%` }} />
            </div>
          )}
          <p id={`${id}-note`} className="border-t border-line px-3 py-2 text-[12.5px] text-muted">
            Samples run one after another from our server in a single region, not from your browser. Results reflect the network path from that region
            to the endpoint.
          </p>
        </form>
      </ToolFrame>

      <div aria-live="polite" className="flex flex-col gap-5">
        {stopReason && (
          <Notice
            tone={stopReason.code === "ABORTED" ? "info" : stopReason.code === "RATE_LIMITED" ? "warn" : "bad"}
            title={
              stopReason.code === "ABORTED"
                ? "Run stopped"
                : stopReason.code === "RATE_LIMITED"
                  ? "Rate limit reached: run stopped early"
                  : `Run stopped (${stopReason.code})`
            }
          >
            <p>{stopReason.code === "ABORTED" ? "Partial results are shown below." : stopReason.message}</p>
            {stopReason.code !== "ABORTED" && explainProbeError(stopReason.code) && (
              <p className="mt-1 text-muted">{explainProbeError(stopReason.code)}</p>
            )}
          </Notice>
        )}

        {samples.length === 0 && !running && !stopReason && (
          <div className="rounded-[12px] border border-dashed border-line-strong bg-surface">
            <EmptyState
              icon={<Timer className="size-5" aria-hidden />}
              title="No samples yet"
              action={
                <ToolButton
                  onClick={() => {
                    setUrl("https://api.github.com");
                    setMethod("GET");
                    setCount(5);
                    setInputError(null);
                  }}
                >
                  Load sample URL
                </ToolButton>
              }
            >
              Enter a public URL and press Measure. Min, average, median and max appear here with a chart and a table of every sample.
            </EmptyState>
          </div>
        )}
        {samples.length > 0 && (
          <>
            <MetricStrip>
              <Metric label="Min" icon={<ArrowDown className="size-3.5" aria-hidden />} value={<span className="font-mono">{formatMs(stats?.min)}</span>} />
              <Metric label="Average" icon={<Sigma className="size-3.5" aria-hidden />} value={<span className="font-mono">{formatMs(stats?.avg)}</span>} />
              <Metric
                label="Median (p50)"
                icon={<Gauge className="size-3.5" aria-hidden />}
                value={<span className="font-mono text-accent">{formatMs(stats?.p50)}</span>}
                hint="Typical response"
              />
              <Metric label="Max" icon={<ArrowUp className="size-3.5" aria-hidden />} value={<span className="font-mono">{formatMs(stats?.max)}</span>} />
            </MetricStrip>
            <p className="text-[12.5px] text-muted">
              {latencies.length} of {samples.length} sample{samples.length === 1 ? "" : "s"} returned a latency
              {region ? <> · measured from <strong className="font-medium text-ink">{region}</strong></> : null}. The median
              uses linear interpolation (for an even count it is the mean of the two middle values).
            </p>

            <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
              <Panel title="Latency per sample">
                <LatencyChart samples={samples} avg={stats?.avg ?? null} />
              </Panel>
              <Panel title="Samples">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[13px]">
                    <caption className="sr-only">Response time samples</caption>
                    <thead>
                      <tr className="border-b border-line">
                        <th scope="col" className="px-3 py-2 font-semibold">#</th>
                        <th scope="col" className="px-3 py-2 font-semibold">Time</th>
                        <th scope="col" className="px-3 py-2 font-semibold">Status</th>
                        <th scope="col" className="px-3 py-2 text-right font-semibold">Latency</th>
                        <th scope="col" className="px-3 py-2 text-right font-semibold">Size</th>
                      </tr>
                    </thead>
                    <tbody>
                      {samples.map((s) => (
                        <tr key={s.n} className="border-b border-line last:border-0">
                          <td className="px-3 py-2 text-muted">{s.n}</td>
                          <td className="px-3 py-2 font-mono text-[12.5px] whitespace-nowrap">
                            <time dateTime={s.at}>{fmtTime(s.at)}</time>
                          </td>
                          <td className="px-3 py-2">
                            <span className={cn("inline-flex items-center gap-1 font-medium", s.ok ? "text-ok" : "text-bad")}>
                              {s.ok ? <CheckCircle2 className="size-3.5" aria-hidden /> : <XCircle className="size-3.5" aria-hidden />}
                              {s.status ?? "No response"}
                              <span className="sr-only">{s.ok ? " (success)" : " (failed)"}</span>
                            </span>
                            {s.error && <span className="block text-[12px] text-muted [overflow-wrap:anywhere]">{s.error}</span>}
                          </td>
                          <td className="px-3 py-2 text-right font-mono">{formatMs(s.latency)}</td>
                          <td className="px-3 py-2 text-right font-mono">{formatBytes(s.bytes)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Simple SVG bar chart. Decorative: the same values are in the table next to it. */
function LatencyChart({ samples, avg }: { samples: Sample[]; avg: number | null }) {
  const max = Math.max(1, ...samples.map((s) => s.latency ?? 0));
  const W = 480;
  const H = 160;
  const pad = 24;
  const slot = (W - pad) / Math.max(samples.length, 5);
  const bw = Math.min(40, slot * 0.6);
  return (
    <div className="p-4">
      <svg viewBox={`0 0 ${W} ${H + 20}`} className="h-auto w-full" aria-hidden="true">
        <line x1={pad} y1={H} x2={W} y2={H} stroke="var(--color-line-strong)" />
        <text x={pad - 4} y={10} textAnchor="end" fontSize="9" fill="var(--color-muted)">
          {Math.round(max)}
        </text>
        <text x={pad - 4} y={H} textAnchor="end" fontSize="9" fill="var(--color-muted)">
          0
        </text>
        {avg != null && (
          <g>
            <line
              x1={pad}
              x2={W}
              y1={H - Math.max(2, (avg / max) * (H - 14))}
              y2={H - Math.max(2, (avg / max) * (H - 14))}
              stroke="var(--color-ink)"
              strokeDasharray="3 3"
              strokeOpacity="0.45"
            />
            <text x={W - 2} y={H - Math.max(2, (avg / max) * (H - 14)) - 3} textAnchor="end" fontSize="9" fill="var(--color-muted)">
              avg {Math.round(avg)} ms
            </text>
          </g>
        )}
        {samples.map((s, i) => {
          const h = s.latency != null ? Math.max(2, (s.latency / max) * (H - 14)) : 0;
          const x = pad + i * slot + (slot - bw) / 2;
          return (
            <g key={s.n}>
              {s.latency != null ? (
                <>
                  <rect x={x} y={H - h} width={bw} height={h} rx={3} fill={s.ok ? "var(--color-accent)" : "var(--color-bad)"} />
                  <text x={x + bw / 2} y={H - h - 4} textAnchor="middle" fontSize="9" fill="var(--color-ink)">
                    {Math.round(s.latency)}
                    {s.ok ? "" : " ✕"}
                  </text>
                </>
              ) : (
                <text x={x + bw / 2} y={H - 4} textAnchor="middle" fontSize="9" fill="var(--color-muted)">
                  n/a
                </text>
              )}
              <text x={x + bw / 2} y={H + 13} textAnchor="middle" fontSize="10" fill="var(--color-muted)">
                #{s.n}
              </text>
            </g>
          );
        })}
      </svg>
      <p className="mt-1 text-[12px] text-muted">Bar height is latency in milliseconds; the dashed line is the average. Failed samples are red and marked ✕.</p>
    </div>
  );
}

function fmtTime(iso: string) {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
