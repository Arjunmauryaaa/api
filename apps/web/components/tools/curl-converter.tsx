"use client";
import { useDeferredValue, useMemo, useState } from "react";
import { ArrowRight, FileCode2, RotateCcw, Terminal } from "lucide-react";
import { curlToFetch, curlToPython, tokenizeShell } from "@/lib/tools/curl";
import { CopyButton, downloadText } from "@/components/ui/copy-button";
import { MethodTag } from "@/components/ui/status";
import { CodeInput, CodeOutput, EmptyState, Notice, StatusItem, ToolButton, ToolFrame } from "@/components/tools/tool-ui";
import { PaneHeader, ToolbarChip, ToolbarDivider } from "@/components/tools/tool-parts";

const SAMPLES: { label: string; value: string }[] = [
  {
    label: "JSON POST",
    value: `curl -X POST https://api.example.com/v1/projects \\
  -H 'Authorization: Bearer YOUR_TOKEN' \\
  -H 'Content-Type: application/json' \\
  -d '{"name": "Client portal", "monitors": 3, "active": true, "tags": ["acme", "prod"]}' \\
  --max-time 10`,
  },
  {
    label: "Query + basic auth",
    value: `curl -G https://api.example.com/v1/incidents \\
  -u 'reporter:YOUR_PASSWORD' \\
  --data-urlencode 'status=open' \\
  --data-urlencode 'client=Acme & Co' \\
  -H 'Accept: application/json' -sSL`,
  },
  {
    label: "File upload",
    value: `curl https://api.example.com/v1/reports/upload \\
  -H 'X-API-Key: YOUR_KEY' \\
  -F 'file=@report.pdf;type=application/pdf' \\
  -F 'client_id=42'`,
  },
  {
    label: "Windows cmd",
    value: `curl ^"https://api.example.com/v1/health^" ^
  -H ^"Accept: application/json^" ^
  --compressed`,
  },
];

export function CurlConverter({ target }: { target: "fetch" | "python" }) {
  const [input, setInput] = useState(SAMPLES[0].value);
  const deferred = useDeferredValue(input);
  const result = useMemo(() => {
    if (!deferred.trim()) return null;
    return target === "fetch" ? curlToFetch(deferred) : curlToPython(deferred);
  }, [deferred, target]);
  const tokenCount = useMemo(() => {
    if (!deferred.trim()) return 0;
    try {
      return tokenizeShell(deferred).length;
    } catch {
      return null;
    }
  }, [deferred]);

  const code = result?.ok ? result.code : "";
  const lang = target === "fetch" ? "JavaScript fetch" : "Python requests";
  const outputLabel = target === "fetch" ? "JavaScript fetch code" : "Python requests code";
  const outLines = code ? code.split("\n").length : 0;
  let host = "";
  if (result?.ok) {
    try {
      host = new URL(result.request.url).host;
    } catch {
      host = result.request.url;
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <ToolFrame
        label={`cURL to ${lang} converter`}
        toolbar={
          <>
            <ToolbarChip>
              <Terminal className="size-3.5 text-muted" aria-hidden />
              cURL
              <ArrowRight className="size-3 text-muted" aria-hidden />
              {lang}
            </ToolbarChip>
            <ToolbarDivider />
            <label className="sr-only" htmlFor={`curl-sample-${target}`}>
              Load a sample command
            </label>
            <select
              id={`curl-sample-${target}`}
              className="h-8 rounded-[7px] border border-line bg-surface px-2 text-[13px] text-ink hover:border-line-strong"
              value=""
              onChange={(e) => {
                const s = SAMPLES.find((x) => x.label === e.target.value);
                if (s) setInput(s.value);
              }}
            >
              <option value="" disabled>
                Load sample…
              </option>
              {SAMPLES.map((s) => (
                <option key={s.label} value={s.label}>
                  {s.label}
                </option>
              ))}
            </select>
            <ToolButton onClick={() => setInput("")} disabled={!input}>
              <RotateCcw className="size-3.5" aria-hidden />
              Reset
            </ToolButton>
          </>
        }
        actions={
          <>
            <CopyButton value={code} label="Copy code" />
            <ToolButton
              disabled={!code}
              onClick={() => downloadText(target === "fetch" ? "request.mjs" : "request.py", code, "text/plain")}
            >
              <FileCode2 className="size-3.5" aria-hidden />
              Download
            </ToolButton>
          </>
        }
        status={
          <>
            {!result ? (
              <StatusItem>Waiting for input</StatusItem>
            ) : result.ok ? (
              <StatusItem tone="ok">Parsed</StatusItem>
            ) : (
              <StatusItem tone="bad">Parse error</StatusItem>
            )}
            {tokenCount !== null && tokenCount > 0 && <StatusItem>{tokenCount} tokens</StatusItem>}
            {result?.ok && <StatusItem>{result.request.headers.length} headers</StatusItem>}
            {result?.ok && (
              <StatusItem tone={result.unsupported.length ? "warn" : undefined}>
                {result.unsupported.length} unsupported
              </StatusItem>
            )}
            {outLines > 0 && <StatusItem>{outLines} lines out</StatusItem>}
            <span className="ml-auto hidden sm:inline">Converted in your browser</span>
          </>
        }
      >
        <div className="grid lg:grid-cols-2 lg:divide-x lg:divide-line">
          <div className="min-w-0">
            <PaneHeader label="Input" meta="cURL command" />
            <CodeInput
              label="cURL command"
              value={input}
              onChange={setInput}
              rows={14}
              placeholder="curl https://api.example.com/v1/health -H 'Accept: application/json'"
              invalid={result?.ok === false}
              describedBy={result?.ok === false ? `curl-error-${target}` : undefined}
              className="min-h-72"
            />
          </div>
          <div className="min-w-0 border-t border-line lg:border-t-0">
            <PaneHeader label="Output" meta={lang} />
            {code ? (
              <CodeOutput value={code} label={outputLabel} className="min-h-72" />
            ) : (
              <EmptyState
                className="min-h-72 bg-[#fbfbfc]"
                icon={<FileCode2 className="size-5" aria-hidden />}
                title={result && !result.ok ? "Fix the command to see code" : "Paste a cURL command"}
                action={
                  <ToolButton onClick={() => setInput(SAMPLES[0].value)}>Load sample</ToolButton>
                }
              >
                Copy a request from your browser&apos;s network tab (&ldquo;Copy as cURL&rdquo;) or from API docs.
              </EmptyState>
            )}
          </div>
        </div>
      </ToolFrame>

      <div aria-live="polite" className="flex flex-col gap-3">
        {result && !result.ok && (
          <div id={`curl-error-${target}`}>
            <Notice tone="bad" title="Could not parse the command">
              {result.error}
            </Notice>
          </div>
        )}
        {result?.ok && (
          <>
            <section aria-label="Parsed request" className="rounded-[10px] border border-line bg-surface">
              <PaneHeader label="Parsed request" />
              <div className="flex flex-col gap-3 p-3.5">
                <p className="flex min-w-0 items-center gap-2">
                  <span className="rounded-[5px] border border-line bg-bg px-1.5 py-0.5">
                    <MethodTag method={result.request.method} />
                  </span>
                  <span className="min-w-0 break-all font-mono text-[13px] text-ink">{result.request.url}</span>
                </p>
                <dl className="grid gap-x-6 gap-y-2 text-[13px] sm:grid-cols-2 lg:grid-cols-4">
                  <div>
                    <dt className="text-[12px] text-muted">Host</dt>
                    <dd className="truncate font-mono text-ink">{host || "—"}</dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-muted">Body</dt>
                    <dd className="text-ink">{result.request.body ? `${result.request.body.kind}` : "none"}</dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-muted">Auth</dt>
                    <dd className="text-ink">{result.request.auth ? `Basic (${result.request.auth.user})` : "none"}</dd>
                  </div>
                  <div>
                    <dt className="text-[12px] text-muted">Timeout · redirects</dt>
                    <dd className="text-ink">
                      {result.request.timeoutSeconds ? `${result.request.timeoutSeconds} s` : "default"} ·{" "}
                      {result.request.followRedirects ? "follow" : "don't follow"}
                    </dd>
                  </div>
                </dl>
                {result.request.headers.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5" aria-label="Headers">
                    {result.request.headers.map(([k], i) => (
                      <li key={`${k}-${i}`}>
                        <code className="rounded-[5px] border border-line bg-bg px-1.5 py-px font-mono text-[12px] text-ink">{k}</code>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
            {result.unsupported.length > 0 && (
              <Notice tone="warn" title={`Unsupported options (${result.unsupported.length}): not reflected in the generated code`} live={false}>
                <ul className="mt-1 flex flex-wrap gap-1.5">
                  {result.unsupported.map((u) => (
                    <li key={u}>
                      <code className="rounded border border-line bg-surface px-1.5 py-px font-mono text-[12.5px]">{u}</code>
                    </li>
                  ))}
                </ul>
              </Notice>
            )}
            {result.ignored.length > 0 && (
              <Notice tone="info" title="Ignored output options (they do not change the request)" live={false}>
                <ul className="mt-1 flex flex-wrap gap-1.5">
                  {result.ignored.map((u) => (
                    <li key={u}>
                      <code className="rounded border border-line bg-surface px-1.5 py-px font-mono text-[12.5px]">{u}</code>
                    </li>
                  ))}
                </ul>
              </Notice>
            )}
            {result.warnings.length > 0 && (
              <Notice tone="info" title="Notes about this conversion" live={false}>
                <ul className="mt-1 list-disc space-y-1 pl-5">
                  {result.warnings.map((w) => (
                    <li key={w}>{w}</li>
                  ))}
                </ul>
              </Notice>
            )}
          </>
        )}
      </div>
    </div>
  );
}
