"use client";
import Link from "next/link";
import { KeyRound, ArrowRight } from "lucide-react";
import { useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { timeAgo } from "@/lib/format";
import type { MonitorSummary } from "@/lib/types";

/** Small amber pill shown in place of the status for monitors waiting on a sign-in detail. */
export function NeedsCredentialsBadge({ monitorId, className }: { monitorId?: string; className?: string }) {
  const body = (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-warn/40 bg-warn/10 px-2 py-0.5 text-[11.5px] font-medium text-[#8a5a00]",
        className,
      )}
      title="This check is waiting for a password or key before it can start"
    >
      <KeyRound className="size-3" aria-hidden /> Needs credentials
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
  if (monitor.setup_state !== "needs_credentials") return null;
  const a = monitor.setup_auth;
  const what = a?.type === "basic" ? "a username and password" : a?.type === "api_key" ? `an API key${a?.header_name ? ` (sent as ${a.header_name})` : ""}` : "an access token";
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
        Add credentials <ArrowRight className="size-3.5" aria-hidden />
      </Link>
    </div>
  );
}

/** Overview notice: "N checks are waiting for credentials". Renders nothing when zero. */
export function NeedsCredentialsNotice() {
  const { data } = useApi<{ needs_credentials: number }>("/monitors-setup/summary");
  const n = data?.needs_credentials ?? 0;
  if (!n) return null;
  return (
    <Link
      href="/app/monitors/credentials"
      className="flex items-center gap-3 rounded-xl border border-warn/40 bg-warn/10 px-4 py-3 text-[13.5px] hover:bg-warn/15"
    >
      <KeyRound className="size-4 shrink-0 text-[#8a5a00]" aria-hidden />
      <span className="flex-1">
        <span className="font-medium text-ink">
          {n} {n === 1 ? "check is" : "checks are"} waiting for credentials.
        </span>{" "}
        <span className="text-muted">They&apos;ll start as soon as someone adds the sign-in details.</span>
      </span>
      <ArrowRight className="size-4 text-muted" aria-hidden />
    </Link>
  );
}
