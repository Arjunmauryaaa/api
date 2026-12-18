"use client";
import Link from "next/link";
import { useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { api, useApi } from "@/lib/api";
import { incidentReason, incidentStory, isOngoing, relTime } from "@/lib/plain";
import type { Incident } from "@/lib/types";
import { Button, ButtonLink } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { useNow } from "@/components/app/ops/hooks";
import { ErrorState } from "@/components/app/ui";
import { PlainStatus, ReasonBlock, Rich, SimplePage, SimpleSkeleton, SoftCard } from "./kit";
import { alertedFromTimeline, useAlertChannels, type IncidentWithCause } from "./data";

const HELP = [
  { q: "What is a problem?", a: "When an API fails twice in a row, we open a problem, email your alert contacts, and keep checking. When it works again, we close it and tell you how long it lasted." },
  { q: "What does “I'm on it” do?", a: "It tells your team someone is looking at the problem, so two people don't chase the same thing. It doesn't fix or hide anything." },
  { q: "Do I need to close problems?", a: "No. They close by themselves as soon as the API works again." },
  { q: "Where is the full timeline?", a: "Open a problem to see every event, email and comment in order." },
];

type Filter = "ongoing" | "resolved";

export function SimpleProblems() {
  const [filter, setFilter] = useState<Filter>("ongoing");
  const active = useApi<IncidentWithCause[]>("/incidents", { status: "active", page_size: 50 }, { refreshMs: 30000 });
  const all = useApi<IncidentWithCause[]>(filter === "resolved" ? "/incidents" : null, { page_size: 50 }, { refreshMs: 60000 });
  const now = useNow(30000);
  const list = filter === "ongoing" ? active.data : all.data?.filter((i) => !isOngoing(i.status));
  const err = filter === "ongoing" ? active.error : all.error;
  const ongoingCount = active.data?.length ?? 0;

  return (
    <SimplePage title="Problems" intro="Every time one of your APIs stopped working, told as a short story: what broke, why, and for how long." help={HELP}>
      <div role="tablist" aria-label="Show" className="mb-5 inline-flex rounded-[10px] border border-line bg-surface p-1">
        {(
          [
            ["ongoing", `Ongoing${active.data ? ` (${ongoingCount})` : ""}`],
            ["resolved", "Fixed"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={filter === id}
            onClick={() => setFilter(id)}
            className={`rounded-[8px] px-4 py-1.5 text-[14.5px] font-medium ${filter === id ? "bg-accent text-white" : "text-muted hover:text-ink"}`}
          >
            {label}
          </button>
        ))}
      </div>
      {err && !list ? (
        <SoftCard>
          <ErrorState error={err} onRetry={filter === "ongoing" ? active.reload : all.reload} />
        </SoftCard>
      ) : !list ? (
        <SimpleSkeleton rows={3} />
      ) : list.length === 0 ? (
        <SoftCard tone={filter === "ongoing" ? "ok" : undefined} className="flex items-center gap-3 p-6">
          <CheckCircle2 className="size-7 shrink-0 text-ok" aria-hidden />
          <p className="text-[16px] text-ink">{filter === "ongoing" ? "No ongoing problems. All your checked APIs are working." : "No fixed problems in your history yet."}</p>
        </SoftCard>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.map((i) => (
            <StoryCard key={i.id} i={i} now={now} onChange={active.reload} />
          ))}
        </ul>
      )}
    </SimplePage>
  );
}

export function StoryCard({ i, now, onChange }: { i: IncidentWithCause; now: number; onChange?: () => void }) {
  const { user, can } = useSession();
  const toast = useToast();
  const channels = useAlertChannels();
  const ongoing = isOngoing(i.status);
  const full = useApi<Incident>(ongoing ? `/incidents/${i.id}` : null);
  const [busy, setBusy] = useState(false);
  const story = incidentStory(i, { now, tz: user.timezone, alerted: alertedFromTimeline(full.data, channels.data, user.email), withReason: !ongoing });
  const reason = incidentReason(i);
  const slow = i.cause === "degraded";

  async function ack() {
    setBusy(true);
    try {
      await api(`/incidents/${i.id}/acknowledge`, { method: "POST", body: {} });
      toast({ kind: "success", title: "Marked as being handled" });
      onChange?.();
      full.reload();
    } catch (e) {
      toast({ kind: "error", title: "Couldn't update it", description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <li>
      <SoftCard tone={ongoing ? (slow ? "warn" : "bad") : undefined}>
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <PlainStatus k={ongoing ? (slow ? "slow" : "down") : "working"} size="sm" label={ongoing ? (i.status === "acknowledged" ? `Ongoing · ${i.acknowledged_by_name ?? "someone"} is on it` : "Ongoing") : "Fixed"} />
              <span className="text-[13.5px] text-muted">
                {i.client_name ? `${i.client_name} · ` : ""}
                {ongoing ? `started ${relTime(i.started_at, now)}` : `fixed ${relTime(i.resolved_at, now)}`}
              </span>
            </div>
            <p className="mt-2 text-[17px] font-semibold text-ink">{story.headline}</p>
            <p className="mt-1 text-[15px] leading-relaxed text-muted">
              <Rich text={story.sentence} />
            </p>
            {ongoing && <ReasonBlock className="mt-3 border-t border-line pt-3" reason={reason} evidence={(i.latest_cause ?? i.root_cause)?.evidence} />}
          </div>
          <div className="flex shrink-0 flex-wrap gap-2 md:flex-col md:items-stretch">
            {i.status === "open" && can("incident.update") && (
              <Button onClick={ack} loading={busy}>
                I&apos;m on it
              </Button>
            )}
            <ButtonLink href={`/app/monitors/${i.monitor_id}`} variant="secondary">
              View the API
            </ButtonLink>
            <Link href={`/app/incidents/${i.id}`} className="text-center text-[13.5px] font-medium text-accent hover:underline">
              Full timeline
            </Link>
          </div>
        </div>
      </SoftCard>
    </li>
  );
}
