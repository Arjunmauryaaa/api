"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { CalendarClock, ChevronDown, Globe, Share2 } from "lucide-react";
import { api, ApiError, useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import {
  checkSentences,
  countStatuses,
  groupSentence,
  incidentStory,
  problemReason,
  relTime,
  speedSentence,
  statusKeyOf,
  uptimeSentence,
  verdictFor,
} from "@/lib/plain";
import type { CheckResult, Client, ClientAnalytics, MonitorSummary, Stats, WithDiagnosis } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { useSession } from "@/components/app/session";
import { useNow } from "@/components/app/ops/hooks";
import { ErrorState, FormError, UpgradeNotice } from "@/components/app/ui";
import { ShareModal } from "@/components/app/ops/report-detail";
import { CheckLine, PlainStatus, ReasonBlock, Rich, Section, SimplePage, SimpleSkeleton, SoftCard, Strip } from "./kit";
import { byWorst, dailyCells, monitorReason, type IncidentWithCause, type MonitorWithFailure } from "./data";
import { groupKey } from "./home";

const HELP = [
  { q: "What is on this page?", a: "Every API we check for this client, with whether it's working right now and how it did over the last 7 days." },
  { q: "What do the 7 blocks mean?", a: "One block per day, oldest on the left. Green: worked all day. Amber: slow at times. Red: had at least one failure." },
  { q: "How do I show this to my client?", a: "Click “Share status with client”. We create a read-only status report and give you a link to send. No sign-in needed." },
  { q: "Why are some APIs paused?", a: "Someone stopped checking them. Paused APIs aren't checked, so we can't warn you if they break." },
];

export function SimpleClient() {
  const { clientId } = useParams<{ clientId: string }>();
  const { can } = useSession();
  const client = useApi<Client>(`/clients/${clientId}`);
  const monitors = useApi<MonitorSummary[]>("/monitors", { client_id: clientId, page_size: 200 }, { refreshMs: 30000 });
  const analytics = useApi<ClientAnalytics>(`/analytics/clients/${clientId}`, { range: "7d" }, { refreshMs: 120000 });
  const now = useNow(30000);
  const [sharing, setSharing] = useState<null | "creating" | string>(null);
  const [shareErr, setShareErr] = useState<unknown>(null);

  if (client.error) {
    return (
      <SimplePage title="Client" intro="" back={{ href: "/app/clients", label: "All clients" }}>
        <SoftCard>
          <ErrorState error={client.error} onRetry={client.reload} />
        </SoftCard>
      </SimplePage>
    );
  }
  if (!client.data || !monitors.data) {
    return (
      <SimplePage title="Loading…" intro="" back={{ href: "/app/clients", label: "All clients" }}>
        <SimpleSkeleton />
      </SimplePage>
    );
  }
  const c = client.data;
  const ms = [...monitors.data].sort(byWorst);
  const counts = countStatuses(ms);
  const k = groupKey(counts);
  const up = analytics.data?.kpis?.uptime_pct?.current ?? null;
  const rollup = new Map((analytics.data?.monitors ?? []).map((r) => [r.id, r]));

  async function share() {
    setShareErr(null);
    setSharing("creating");
    try {
      const end = new Date();
      const start = new Date(end.getTime() - 7 * 86400000);
      const r = await api<{ id: string }>("/reports", {
        body: { kind: "client", client_id: clientId, title: `${c.name}: API status`, period_start: start.toISOString(), period_end: end.toISOString(), generate: true },
      });
      setSharing(r.data.id);
    } catch (e) {
      setShareErr(e);
      setSharing(null);
    }
  }

  return (
    <SimplePage
      back={{ href: "/app/clients", label: "All clients" }}
      title={c.name}
      intro="Every API we check for this client and whether it's working."
      help={HELP}
      actions={
        can("manage") && (
          <Button onClick={share} loading={sharing === "creating"}>
            <Share2 className="size-4" /> Share status with client
          </Button>
        )
      }
    >
      {shareErr != null && (
        <div className="mb-4">{shareErr instanceof ApiError && shareErr.status === 402 ? <UpgradeNotice error={shareErr} /> : <FormError error={shareErr} />}</div>
      )}
      <SoftCard tone={k === "working" ? "ok" : k === "down" ? "bad" : k === "slow" ? "warn" : undefined} className="p-6">
        <div className="flex flex-wrap items-center gap-3">
          <PlainStatus k={k} size="lg" />
        </div>
        <p className="mt-3 text-[18px] font-medium leading-snug text-ink">
          {groupSentence(counts)} {up != null && `${uptimeSentence(up, "this week")}.`}
          {counts.paused > 0 && <span className="text-muted"> {counts.paused === 1 ? "1 API is paused." : `${counts.paused} APIs are paused.`}</span>}
        </p>
      </SoftCard>

      <Section title="APIs" sub="Click a row to see what we check and the last problem.">
        {ms.length === 0 ? (
          <SoftCard className="text-[15px]">
            No APIs for this client yet.{" "}
            <Link href={`/app/monitors/new?client_id=${clientId}`} className="font-medium text-accent hover:underline">
              Add one
            </Link>
          </SoftCard>
        ) : (
          <ul className="flex flex-col gap-2.5">
            {ms.map((m) => (
              <ApiRow key={m.id} m={m} now={now} uptime={rollup.get(m.id)?.uptime_pct ?? null} />
            ))}
          </ul>
        )}
      </Section>

      <Section title="Keep your client in the loop" sub="Two ways to show your client how their APIs are doing, without them asking.">
        <div className="grid gap-3 md:grid-cols-2">
          <Link href={`/app/clients/${clientId}/status-page`} className="surface-elevated group rounded-[14px] border border-line/90 px-5 py-4 hover:border-accent">
            <span className="flex items-center gap-2 text-[16px] font-semibold text-ink">
              <Globe className="size-4 text-accent" aria-hidden /> Status page
            </span>
            <span className="mt-1 block text-[14px] text-muted">A public page in {c.name}&apos;s colours that shows if everything is working. Their customers can subscribe to updates.</span>
          </Link>
          <Link href={`/app/clients/${clientId}/auto-reports`} className="surface-elevated group rounded-[14px] border border-line/90 px-5 py-4 hover:border-accent">
            <span className="flex items-center gap-2 text-[16px] font-semibold text-ink">
              <CalendarClock className="size-4 text-accent" aria-hidden /> Monthly report by email
            </span>
            <span className="mt-1 block text-[14px] text-muted">We email {c.name} a short, branded report every week or month, automatically.</span>
          </Link>
        </div>
      </Section>

      {typeof sharing === "string" && sharing !== "creating" && <ShareModal open reportId={sharing} onClose={() => setSharing(null)} onCreated={() => {}} />}
    </SimplePage>
  );
}

function ApiRow({ m, now, uptime }: { m: MonitorSummary; now: number; uptime: number | null }) {
  const [open, setOpen] = useState(false);
  const { user } = useSession();
  const k = statusKeyOf(m);
  const stats = useApi<Stats>(k === "setup" ? null : `/monitors/${m.id}/statistics`, { range: "7d" });
  const speed = k === "working" || k === "slow" ? speedSentence(m.last_latency_ms) : null;
  const reason = k === "down" || k === "slow" || k === "setup" ? monitorReason(m) : null;
  return (
    <li className="surface-elevated overflow-hidden rounded-[14px] border border-line/90">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="grid w-full grid-cols-1 items-center gap-3 px-5 py-4 text-left hover:bg-[#fbfbfc] md:grid-cols-[minmax(0,1.4fr)_auto_minmax(0,1fr)_120px_auto]">
        <span className="min-w-0">
          <span className="block truncate text-[16px] font-semibold text-ink">{m.name}</span>
          <span className="block truncate text-[13.5px] text-muted">{reason ? <Rich text={reason.headline} /> : speed ? speed.charAt(0).toUpperCase() + speed.slice(1) : uptime != null ? uptimeSentence(uptime) : " "}</span>
        </span>
        <PlainStatus k={k} size="sm" className="w-fit" />
        <span className="text-[13.5px] text-muted">{m.last_checked_at ? `Checked ${relTime(m.last_checked_at, now)}` : "Not checked yet"}</span>
        <Strip cells={dailyCells(stats.data?.series, 7, user.timezone)} height="h-5" label={`Last 7 days for ${m.name}`} />
        <ChevronDown className={cn("hidden size-5 text-muted transition-transform md:block", open && "rotate-180")} aria-hidden />
      </button>
      {open && <RowDetail m={m} now={now} />}
    </li>
  );
}

function RowDetail({ m, now }: { m: MonitorSummary; now: number }) {
  const { user } = useSession();
  const detail = useApi<MonitorWithFailure>(`/monitors/${m.id}`);
  const last = useApi<(CheckResult & WithDiagnosis)[]>(`/monitors/${m.id}/results`, { range: "7d", page_size: 1 });
  const lastProblem = useApi<IncidentWithCause[]>("/incidents", { monitor_id: m.id, page_size: 1 });
  const d = detail.data;
  const r = last.data?.[0];
  const k = statusKeyOf(m);
  const reason =
    k === "down" || k === "slow" || k === "setup"
      ? d?.last_failure?.diagnosis?.headline || !r || r.outcome === "up"
        ? monitorReason({ ...m, last_failure: d?.last_failure, max_response_ms: d?.max_response_ms })
        : problemReason({ diagnosis: r.diagnosis, error_type: r.error_type, status_code: r.status_code, failures: r.failures, outcome: r.outcome, latency_ms: r.latency_ms, latency_limit_ms: d?.max_response_ms })
      : null;
  const byId = new Map((d?.assertions ?? []).map((a, i) => [`a:${a.id ?? i}`, a]));
  const story = lastProblem.data?.[0] ? incidentStory(lastProblem.data[0], { now, tz: user.timezone }) : null;
  return (
    <div className="grid gap-6 border-t border-line bg-[#fbfbfc] px-5 py-5 md:grid-cols-2">
      <div>
        {reason && (
          <div className="mb-5">
            <p className="mb-1 text-[13px] font-semibold uppercase tracking-wide text-muted">What&apos;s wrong</p>
            <ReasonBlock reason={reason} evidence={d?.last_failure?.diagnosis?.evidence ?? r?.diagnosis?.evidence} />
          </div>
        )}
        <p className="mb-1 text-[13px] font-semibold uppercase tracking-wide text-muted">What we check</p>
        {d ? (
          <ul>
            {checkSentences(d).map((s) => (
              <CheckLine key={s.id} verdict={verdictFor(s, r, d, byId.get(s.id))} text={s.text} />
            ))}
          </ul>
        ) : (
          <div className="skeleton h-20 rounded" />
        )}
      </div>
      <div>
        <p className="mb-1 text-[13px] font-semibold uppercase tracking-wide text-muted">Last problem</p>
        {story ? (
          <p className="text-[14.5px] leading-relaxed text-ink">
            <Rich text={story.sentence} />
          </p>
        ) : (
          <p className="text-[14.5px] text-muted">{lastProblem.data ? "No problems recorded." : "Loading…"}</p>
        )}
        <Link href={`/app/monitors/${m.id}`} className="mt-4 inline-block text-[14.5px] font-semibold text-accent hover:underline">
          Open this API →
        </Link>
      </div>
    </div>
  );
}
