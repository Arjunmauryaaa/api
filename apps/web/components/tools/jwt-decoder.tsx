"use client";
import { useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, KeyRound, RefreshCw, RotateCcw, ShieldAlert, XCircle } from "lucide-react";
import { decodeJwt, REGISTERED_CLAIMS } from "@/lib/tools/jwt";
import { CopyButton } from "@/components/ui/copy-button";
import { CodeInput, CodeOutput, EmptyState, Notice, Panel, StatusItem, ToolButton, ToolFrame } from "@/components/tools/tool-ui";
import { Metric, MetricStrip, PaneHeader, ToolbarChip } from "@/components/tools/tool-parts";
import { useIsClient } from "@/components/tools/use-is-client";
import { cn } from "@/lib/cn";

/** Sample token with a fake signature. Expires 2030-01-01. */
const SAMPLE =
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ1c2VyXzg0MjEiLCJuYW1lIjoiQW5hbnlhIEl5ZXIiLCJlbWFpbCI6ImFuYW55YUBleGFtcGxlLmNvbSIsInJvbGUiOiJhZ2VuY3lfYWRtaW4iLCJ3b3Jrc3BhY2UiOiJOb3J0aHdpbmQgU3R1ZGlvIOKAlCDgpK7gpYHgpJbgpY3gpK8iLCJpc3MiOiJodHRwczovL2F1dGguZXhhbXBsZS5jb20iLCJhdWQiOiJhcGkuZXhhbXBsZS5jb20iLCJpYXQiOjE3NjU4NDMyMDAsIm5iZiI6MTc2NTg0MzIwMCwiZXhwIjoxODkzNDU2MDAwfQ.kq3B7mXbW1pLr9yQe0aZt4sVn2uGcHd8fJ5oIwE6TxY";

const SEG = {
  header: "text-[#b8402f]",
  payload: "text-[#6b3fc4]",
  signature: "text-[#0e7c86]",
};

function fmtDate(d: Date, tz?: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "long", timeZone: tz }).format(d);
}

export function JwtDecoderTool() {
  const [token, setToken] = useState(SAMPLE);
  const [now, setNow] = useState(() => new Date());
  const isClient = useIsClient();
  const result = useMemo(() => (token.trim() ? decodeJwt(token, now) : null), [token, now]);

  const jwt = result?.ok ? result.jwt : null;
  const headerJson = jwt ? JSON.stringify(jwt.header, null, 2) : "";
  const payloadJson = jwt ? JSON.stringify(jwt.payload, null, 2) : "";
  const claims = jwt && jwt.payload && typeof jwt.payload === "object" && !Array.isArray(jwt.payload) ? (jwt.payload as Record<string, unknown>) : {};

  const StatusIcon =
    jwt?.status.kind === "expired" ? XCircle : jwt?.status.kind === "not-yet-valid" ? Clock : jwt?.status.kind === "valid" ? CheckCircle2 : AlertTriangle;
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start gap-2.5 rounded-[10px] border border-[#f0d6b2] bg-warn-soft px-4 py-3 text-[13.5px] text-ink">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-[#a86513]" aria-hidden />
        <p>
          <strong className="font-semibold">Decoding is not verification.</strong> This tool reads the header and payload but does{" "}
          <strong className="font-semibold">not</strong> check the signature, so it cannot tell you whether the token is genuine. The token is decoded
          entirely in your browser and never leaves it. Even so, avoid pasting live production tokens: anyone holding a valid token can use it.
        </p>
      </div>

      <ToolFrame
        label="JWT decoder"
        toolbar={
          <ToolbarChip>
            <KeyRound className="size-3.5 text-muted" aria-hidden />
            JSON Web Token
          </ToolbarChip>
        }
        actions={
          <>
            <ToolButton onClick={() => setToken(SAMPLE)}>Load sample</ToolButton>
            <ToolButton onClick={() => setToken("")} disabled={!token}>
              <RotateCcw className="size-3.5" aria-hidden />
              Reset
            </ToolButton>
          </>
        }
        status={
          <>
            {!result ? (
              <StatusItem>Waiting for a token</StatusItem>
            ) : result.ok ? (
              <StatusItem tone="ok">Decoded</StatusItem>
            ) : (
              <StatusItem tone="bad">Cannot decode</StatusItem>
            )}
            {jwt && typeof jwt.header.alg === "string" && <StatusItem>alg {jwt.header.alg}</StatusItem>}
            {jwt && typeof jwt.header.typ === "string" && <StatusItem>typ {jwt.header.typ}</StatusItem>}
            {jwt && (
              <StatusItem>
                {jwt.parts.header.length}+{jwt.parts.payload.length}+{jwt.parts.signature.length} chars
              </StatusItem>
            )}
            {jwt && isClient && (
              <StatusItem tone={jwt.status.kind === "valid" ? "ok" : jwt.status.kind === "expired" ? "bad" : "warn"}>
                {jwt.status.kind === "valid" ? "Not expired" : jwt.status.kind === "expired" ? "Expired" : jwt.status.kind === "not-yet-valid" ? "Not yet valid" : "No expiry"}
              </StatusItem>
            )}
            <span className="ml-auto hidden sm:inline">Never leaves your browser</span>
          </>
        }
      >
        <PaneHeader label="Encoded token" meta="a leading 'Bearer ' is removed automatically" />
        <CodeInput
          label="JSON Web Token"
          value={token}
          onChange={setToken}
          rows={5}
          placeholder="eyJhbGciOi..."
          invalid={result?.ok === false}
          describedBy={result?.ok === false ? "jwt-error" : undefined}
          className="break-all"
        />
        {jwt && (
          <div className="border-t border-line bg-[#fbfbfc] px-3 py-3">
            <p className="font-mono text-[12.5px] leading-relaxed break-all" aria-label="Token split into its three parts">
              <span className={SEG.header}>{jwt.parts.header}</span>
              <span className="text-muted">.</span>
              <span className={SEG.payload}>{jwt.parts.payload}</span>
              <span className="text-muted">.</span>
              <span className={SEG.signature}>{jwt.parts.signature}</span>
            </p>
            <ul className="mt-2.5 flex flex-wrap gap-2 text-[12px]">
              <li className={cn("inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2 py-0.5", SEG.header)}>
                <span aria-hidden className="size-2 rounded-full bg-current" />1 · Header (algorithm and type)
              </li>
              <li className={cn("inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2 py-0.5", SEG.payload)}>
                <span aria-hidden className="size-2 rounded-full bg-current" />2 · Payload (claims)
              </li>
              <li className={cn("inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2 py-0.5", SEG.signature)}>
                <span aria-hidden className="size-2 rounded-full bg-current" />3 · Signature (not verified)
              </li>
            </ul>
          </div>
        )}
        {!token.trim() && (
          <EmptyState
            className="border-t border-line bg-[#fbfbfc]"
            icon={<KeyRound className="size-5" aria-hidden />}
            title="Paste a token to decode it"
            action={<ToolButton onClick={() => setToken(SAMPLE)}>Load sample</ToolButton>}
          >
            A JWT has three base64url parts separated by dots: header, payload and signature.
          </EmptyState>
        )}
      </ToolFrame>

      <div aria-live="polite">
        {result && !result.ok && (
          <div id="jwt-error">
            <Notice tone="bad" title="Could not decode this token">
              {result.error}
            </Notice>
          </div>
        )}
      </div>

      {jwt && (
        <>
          <div className="flex flex-col gap-2">
            <MetricStrip>
              <Metric
                label="Status"
                icon={<StatusIcon className="size-3.5" aria-hidden />}
                tone={jwt.status.kind === "valid" ? "ok" : jwt.status.kind === "expired" ? "bad" : "warn"}
                value={
                  isClient
                    ? jwt.status.kind === "valid"
                      ? "Not expired"
                      : jwt.status.kind === "expired"
                        ? "Expired"
                        : jwt.status.kind === "not-yet-valid"
                          ? "Not yet valid"
                          : "No expiry"
                    : "…"
                }
                hint={isClient ? jwt.status.text : undefined}
              />
              <Metric
                label="Algorithm"
                value={<span className="font-mono">{typeof jwt.header.alg === "string" ? jwt.header.alg : "—"}</span>}
                hint="Signature not verified"
              />
              {(["iat", "exp"] as const).map((c) => {
                const t = jwt.times.find((x) => x.claim === c);
                return (
                  <Metric
                    key={c}
                    label={c === "iat" ? "Issued (iat)" : "Expires (exp)"}
                    value={t && isClient ? new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(t.date) : t ? "…" : "—"}
                    hint={t && isClient ? new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(t.date) : t ? undefined : "Not present"}
                  />
                );
              })}
            </MetricStrip>
            <div className="flex justify-end">
              <ToolButton onClick={() => setNow(new Date())}>
                <RefreshCw className="size-3.5" aria-hidden />
                Re-check against current time
              </ToolButton>
            </div>
          </div>

          {jwt.warnings.length > 0 && (
            <Notice tone="warn" title="Things to check" live={false}>
              <ul className="list-disc space-y-1 pl-5">
                {jwt.warnings.map((w) => (
                  <li key={w}>{w}</li>
                ))}
              </ul>
            </Notice>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            <Panel title={<span className={SEG.header}>Header</span>} actions={<CopyButton value={headerJson} label="Copy header" />}>
              <CodeOutput value={headerJson} label="Decoded header JSON" className="min-h-0" />
            </Panel>
            <Panel title={<span className={SEG.payload}>Payload</span>} actions={<CopyButton value={payloadJson} label="Copy payload" />}>
              <CodeOutput value={payloadJson} label="Decoded payload JSON" className="min-h-0 max-h-96" />
            </Panel>
          </div>

          <Panel title="Claims">
            <div className="overflow-x-auto">
              <table className="w-full text-[13px]">
                <caption className="sr-only">Standard claims and time claims in the payload</caption>
                <thead>
                  <tr className="border-b border-line text-left text-[12px] text-muted">
                    <th scope="col" className="px-3 py-2 font-medium">Claim</th>
                    <th scope="col" className="px-3 py-2 font-medium">Value</th>
                    <th scope="col" className="px-3 py-2 font-medium">Meaning</th>
                  </tr>
                </thead>
                <tbody>
                  {Object.keys(REGISTERED_CLAIMS)
                    .filter((k) => k in claims)
                    .map((k) => {
                      const time = jwt.times.find((t) => t.claim === k);
                      return (
                        <tr key={k} className="border-b border-line last:border-0 align-top">
                          <th scope="row" className="px-3 py-2 text-left font-mono font-medium text-ink">{k}</th>
                          <td className="px-3 py-2 text-ink [overflow-wrap:anywhere]">
                            <span className="font-mono">{JSON.stringify(claims[k])}</span>
                            {time && isClient && (
                              <span className="block text-[12.5px] text-muted">
                                {fmtDate(time.date)} · {fmtDate(time.date, "UTC")}
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-muted">{REGISTERED_CLAIMS[k]}</td>
                        </tr>
                      );
                    })}
                  {Object.keys(REGISTERED_CLAIMS).every((k) => !(k in claims)) && (
                    <tr>
                      <td colSpan={3} className="px-3 py-3 text-muted">
                        No registered claims (iss, sub, aud, exp, nbf, iat, jti) in this payload.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}
