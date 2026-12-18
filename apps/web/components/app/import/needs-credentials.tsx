"use client";
import Link from "next/link";
import { KeyRound, ArrowRight, RefreshCw } from "lucide-react";
import { useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { timeAgo } from "@/lib/format";
import { humanizeVar } from "@/lib/imports";
import type { MonitorSummary } from "@/lib/types";

/** Small amber pill shown in place of the status for monitors waiting on a sign-in detail. */
export function NeedsCredentialsBadge({ monitorId, className, state }: { monitorId?: string; className?: string; state?: string }) {
  const body = (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-warn/40 bg-warn/10 px-2 py-0.5 text-[11.5px] font-medium text-[#8a5a00]",
        className,
      )}
      title={state === "needs_input" ? "This check is waiting for a detail (like an ID) before it can start" : "This check is waiting for a password or key before it can start"}
    >
      <KeyRound className="size-3" aria-hidden /> {state === "needs_input" ? "Needs details" : "Needs login details"}
    </span>
  );
  if (!monitorId) return body;
  return (
    <Link href={`/app/monitors/credentials?ids=${monitorId}`} className="rounded-full focus-visible:outline-2 focus-visible:outline-accent">
      {body}
    </Link>
  );
}

/** Callout for the monitor detail page. */
export function NeedsCredentialsCallout({ monitor }: { monitor: Pick<MonitorSummary, "id" | "setup_state" | "setup_note" | "setup_auth"> }) {
  if (!monitor.setup_state || monitor.setup_state === "ready") return null;
  const a = monitor.setup_auth;
  const cred = !a?.type ? null : a.type === "basic" ? "a username and password" : a.type === "api_key" ? `an API key${a.header_name ? ` (sent as ${a.header_name})` : ""}` : "an access token";
  const vals = a?.needs_values?.length ? a.needs_values.map(humanizeVar).join(", ") : null;
  const what = [vals, cred].filter(Boolean).join(" and ") || "a few details";
  return (
    <div role="status" className="flex flex-col gap-3 rounded-xl border border-warn/40 bg-warn/10 p-4 sm:flex-row sm:items-center">
      <KeyRound className="size-5 shrink-0 text-[#8a5a00]" aria-hidden />
      <div className="min-w-0 flex-1 text-[13.5px]">
        <p className="font-medium text-ink">This check hasn&apos;t started yet — it needs {what}.</p>
        <p className="text-muted">
          {monitor.setup_note || "Someone with access to this API can add it in under a minute."}
          {a?.requested_to?.length ? ` Request sent to ${a.requested_to.join(", ")}${a.requested_at ? ` ${timeAgo(a.requested_at)}` : ""}.` : ""}
        </p>
      </div>
      <Link
        href={`/app/monitors/credentials?ids=${monitor.id}`}
        className="inline-flex items-center justify-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-[13px] font-medium text-white hover:bg-accent/90"
      >
        Complete setup <ArrowRight className="size-3.5" aria-hidden />
      </Link>
    </div>
  );
}

/** Overview notice: "N checks are waiting for credentials". Renders nothing when zero. */
export function NeedsCredentialsNotice() {
  const { data } = useApi<{ needs_credentials: number; needs_input?: number; total?: number }>("/monitors-setup/summary");
  const n = data?.total ?? data?.needs_credentials ?? 0;
  if (!n) return null;
  return (
    <Link
      href="/app/monitors/credentials"
      className="flex items-center gap-3 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-[13.5px] hover:bg-warn/15"
    >
      <KeyRound className="size-4 shrink-0 text-[#8a5a00]" aria-hidden />
      <span className="flex-1">
        <span className="font-medium text-ink">
          {n} {n === 1 ? "check is" : "checks are"} waiting for details.
        </span>{" "}
        <span className="text-muted">They&apos;ll start as soon as someone adds the sign-in details or IDs.</span>
      </span>
      <ArrowRight className="size-4 text-muted" aria-hidden />
    </Link>
  );
}

/** "Signs in first using <Login>": shown on monitors that run a setup request before every check. */
export function SetupStepNote({ monitor }: { monitor: Pick<MonitorSummary, "setup_step"> }) {
  const st = monitor.setup_step;
  if (!st) return null;
  const vars = st.extract.map((e) => humanizeVar(e.var)).join(", ");
  return (
    <div className="flex min-w-0 items-start gap-2.5 rounded-xl border border-accent/25 bg-accent-soft/40 px-4 py-3 text-[13px]">
      <RefreshCw className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
      <p className="min-w-0 text-ink">
        <span className="font-medium">Logs in first using “{st.name}”.</span>{" "}
        <span className="text-muted">
          Before every check we send {st.method} {st.url ? <span className="break-all font-mono text-[12px]">{st.url}</span> : "the sign-in request"} and use the fresh{" "}
          {vars || "value"} it returns, so the login never runs out. Nothing is stored.
        </span>
      </p>
    </div>
  );
}
