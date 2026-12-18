"use client";
import { ExternalLink, Repeat, ShieldCheck, Waypoints } from "lucide-react";
import type { MonitorDetail } from "@/lib/types";
import { cn } from "@/lib/cn";

/** Plain-English reliability notes for an API page: third-party provider, re-check in progress, flakiness. */
export function ReliabilityNotes({ monitor: m, simple = false, className }: { monitor: MonitorDetail; simple?: boolean; className?: string }) {
  const notes: React.ReactNode[] = [];
  const dep = m.dependency;
  const providerDown = dep && (m.status === "down" || m.status === "degraded");

  if (dep) {
    notes.push(
      <Note key="dep" tone={providerDown ? "bad" : "info"} icon={Waypoints}>
        {providerDown ? (
          <>
            <b>{dep.name}</b> (a service your app depends on) is having problems: this is on {dep.name}&apos;s side, not yours.
          </>
        ) : (
          <>
            <b>{dep.name}</b> is a service your app depends on. We watch its own status page so you know when a problem is on their side.
          </>
        )}
        {dep.status_page && (
          <a href={dep.status_page} target="_blank" rel="noreferrer noopener" className="ml-1.5 inline-flex items-center gap-1 text-accent hover:underline">
            {dep.name} status <ExternalLink className="size-3" aria-hidden />
          </a>
        )}
        {dep.note && <span className="block text-[12px] text-muted">{dep.note}</span>}
      </Note>,
    );
  }
  if (m.awaiting_confirmation) {
    notes.push(
      <Note key="pending" tone="warn" icon={Repeat}>
        The last check failed. We&apos;re checking again before alerting anyone, in case it was a one-off blip.
      </Note>,
    );
  }
  if (m.flaky?.flaky) {
    const n = m.flaky.recent_count;
    notes.push(
      <Note key="flaky" tone="warn" icon={Repeat}>
        This API sometimes fails once and then works (flaky)
        {simple ? "." : `: ${n} time${n === 1 ? "" : "s"} in the last ${m.flaky.days} days the first check failed and the re-check passed. No alert was sent.`}
      </Note>,
    );
  }
  if (!simple && m.confirm_failures === false) {
    notes.push(
      <Note key="noconfirm" tone="info" icon={ShieldCheck}>
        Failures alert without a re-check for this API. Turn on “Confirm failures before alerting” in Settings to avoid false alarms.
      </Note>,
    );
  }
  if (!notes.length) return null;
  return <div className={cn("mb-5 flex flex-col gap-2", className)}>{notes}</div>;
}

function Note({ tone, icon: Icon, children }: { tone: "info" | "warn" | "bad"; icon: React.ComponentType<{ className?: string }>; children: React.ReactNode }) {
  const toneCls = tone === "bad" ? "bg-bad-soft text-bad" : tone === "warn" ? "bg-warn-soft text-warn" : "bg-info-soft text-info";
  return (
    <div role="status" className="flex items-start gap-2.5 rounded-[10px] border border-line px-3.5 py-2.5 text-[13px] text-ink surface-elevated">
      <span className={cn("mt-0.5 grid size-6 shrink-0 place-items-center rounded-full", toneCls)}>
        <Icon className="size-3.5" />
      </span>
      <p className="min-w-0 leading-relaxed">{children}</p>
    </div>
  );
}
