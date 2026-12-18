"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { ListChecks, Pause, Play, Settings2, SlidersHorizontal, Zap, KeyRound } from "lucide-react";
import { api, ApiError, useApi } from "@/lib/api";
import {
  checkSentences,
  durationShort,
  explainStatusCode,
  incidentStory,
  isOngoing,
  outcomeKey,
  pctText,
  plural,
  problemReason,
  relTime,
  sinceWords,
  secondsText,
  speedSentence,
  speedVerdict,
  SPEED_WORD,
  statusKeyOf,
  STATUS_WORDS,
  downtimeWords,
  verdictFor,
  intervalWords,
  type PlainStatusKey,
} from "@/lib/plain";
import type { CheckResult, Incident, MonitorAnalytics, WithDiagnosis } from "@/lib/types";
import { Button, ButtonLink } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { useNow } from "@/components/app/ops/hooks";
import { ErrorState } from "@/components/app/ui";
import { useViewMode } from "@/components/app/view-mode";
import { CheckLine, PlainStatus, ReasonBlock, Rich, Section, SimplePage, SimpleSkeleton, SoftCard, Strip, StripLegend, Term, type QA, type StripCell } from "./kit";
import { ReliabilityNotes } from "@/components/app/monitoring/reliability-notes";
import { WriteConfirmDialog, WriteHeldCallout, needsWriteConfirm } from "@/components/app/monitoring/write-guard";
import { locationsLabel } from "@/lib/reliability";
import { alertedFromTimeline, monitorReason, useAlertChannels, type IncidentWithCause, type MonitorWithFailure } from "./data";

type Result = CheckResult & WithDiagnosis;

const HELP: QA[] = [
  { q: "How often do you check?", a: "On the schedule shown under the status, for example every 5 minutes. “Check now” runs one extra check straight away." },
  { q: "What do the coloured blocks mean?", a: "Each block is one hour. Green: it worked. Amber: it answered but slowly. Red: it failed at least once. Grey: no checks in that hour." },
  { q: "What is “What we check”?", a: "The rules each check must pass, written as sentences. A green tick means it passed on the latest check; a red cross means it failed." },
  { q: "When do you email me?", a: "When a check fails we check again first (from another location if we have one). Only if it fails again do we open a problem and email your alert contacts. We email again when it recovers." },
  { q: "What does “flaky” mean?", a: "The first check failed but the re-check a moment later worked. We don't alert for that, but if it happens often the API may be unreliable." },
  { q: "I need the numbers.", a: "Click “Show technical details” to see response times, status codes, raw responses and every setting." },
];

export function SimpleMonitor() {
  const { monitorId } = useParams<{ monitorId: string }>();
  const { user, can } = useSession();
  const { showDetailedHere } = useViewMode();
  const toast = useToast();
  const now = useNow(30000);
  const [range, setRange] = useState<"24h" | "7d">("24h");
  const [busy, setBusy] = useState<null | "run" | "pause" | "resume">(null);
  const [writeOpen, setWriteOpen] = useState(false);

  const detail = useApi<MonitorWithFailure>(`/monitors/${monitorId}`, undefined, { refreshMs: 30000 });
  const results = useApi<Result[]>(`/monitors/${monitorId}/results`, { range: "7d", page_size: 10 }, { refreshMs: 30000 });
  const analytics = useApi<MonitorAnalytics>(`/analytics/monitors/${monitorId}`, { range }, { refreshMs: 120000 });
  const incidents = useApi<IncidentWithCause[]>("/incidents", { monitor_id: monitorId, page_size: 10 }, { refreshMs: 60000 });
  const m = detail.data;

  function openDetailed(tab?: string) {
    if (tab) {
      const u = new URL(window.location.href);
      u.searchParams.set("tab", tab);
      window.history.replaceState(window.history.state, "", u.pathname + u.search);
    }
    showDetailedHere();
  }

  async function runNow() {
    setBusy("run");
    try {
      const r = (await api<Result>(`/monitors/${monitorId}/run-now`, { method: "POST" })).data;
      const ok = r.outcome === "up";
      const reason = ok ? null : problemReason({ diagnosis: r.diagnosis, error_type: r.error_type, status_code: r.status_code, failures: r.failures, outcome: r.outcome, latency_ms: r.latency_ms, latency_limit_ms: m?.max_response_ms });
      toast({
        kind: ok ? "success" : r.outcome === "down" ? "error" : "info",
        title: ok ? `It works: answered in ${secondsText(r.latency_ms)}` : r.outcome === "degraded" ? "It answered, but slowly" : "It's not working",
        description: reason?.headline,
      });
      detail.reload();
      results.reload();
      analytics.reload();
      incidents.reload();
    } catch (e) {
      toast({ kind: "error", title: "Couldn't run the check", description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function pauseResume(action: "pause" | "resume") {
    if (action === "resume" && m && needsWriteConfirm(m)) return setWriteOpen(true); // changes data: needs its own "yes"
    setBusy(action);
    try {
      await api(`/monitors/${monitorId}/${action}`, { method: "POST" });
      toast({ kind: "success", title: action === "pause" ? "Paused: we've stopped checking this API" : "Resumed: checks are running again" });
      detail.reload();
    } catch (e) {
      toast({ kind: "error", title: `Couldn't ${action} it`, description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  if (detail.error && !m) {
    return (
      <SimplePage title="API" intro="" back={{ href: "/app/monitors", label: "All APIs" }}>
        <SoftCard>
          {detail.error instanceof ApiError && detail.error.status === 404 ? (
            <ErrorState error={new Error("This API doesn't exist any more, or you don't have access to it.")} />
          ) : (
            <ErrorState error={detail.error} onRetry={detail.reload} />
          )}
        </SoftCard>
      </SimplePage>
    );
  }
  if (!m) {
    return (
      <SimplePage title="Loading…" intro="" back={{ href: "/app/monitors", label: "All APIs" }}>
        <SimpleSkeleton />
      </SimplePage>
    );
  }

  const k = statusKeyOf(m);
  const last = results.data?.[0];
  const reason =
    k === "down" || k === "slow" || k === "setup"
      ? m.last_failure?.diagnosis?.headline
        ? monitorReason({ ...m, last_failure: m.last_failure })
        : last && last.outcome !== "up"
          ? problemReason({ diagnosis: last.diagnosis, error_type: last.error_type, status_code: last.status_code, failures: last.failures, outcome: last.outcome, latency_ms: last.latency_ms, latency_limit_ms: m.max_response_ms })
          : monitorReason({ ...m })
      : null;
  const evidence = m.last_failure?.diagnosis?.evidence ?? last?.diagnosis?.evidence;
  const speed = speedSentence(m.last_latency_ms, m.max_response_ms);
  const since = m.last_failure?.failing_since ?? m.active_incident?.started_at ?? null;
  const sentences = checkSentences(m);
  const assertionById = new Map(m.assertions.map((a, i) => [`a:${a.id ?? i}`, a]));

  return (
    <SimplePage
      back={{ href: m.client_id ? `/app/clients/${m.client_id}` : "/app/monitors", label: m.client_name ?? "All APIs" }}
      title={m.name}
      intro={
        <>
          One API we check for {m.client_name ?? "you"} {m.is_paused ? "(paused)" : intervalWords(m.interval_seconds)}. Here&apos;s whether it&apos;s working and why.
        </>
      }
      help={HELP}
      actions={
        <>
          {can("monitor.run") && !m.is_paused && (
            <Button onClick={runNow} loading={busy === "run"} disabled={!!busy}>
              {busy !== "run" && <Zap className="size-4" />} Check now
            </Button>
          )}
          {can("manage") &&
            (m.is_paused ? (
              <Button variant={k === "paused" ? "primary" : "secondary"} onClick={() => pauseResume("resume")} loading={busy === "resume"} disabled={!!busy}>
                {busy !== "resume" && <Play className="size-4" />} Resume
              </Button>
            ) : (
              <Button variant="secondary" onClick={() => pauseResume("pause")} loading={busy === "pause"} disabled={!!busy}>
                {busy !== "pause" && <Pause className="size-4" />} Pause
              </Button>
            ))}
        </>
      }
    >
      <ReliabilityNotes monitor={m} simple className="mb-0" />
      <WriteHeldCallout monitor={m} canManage={can("manage")} onDone={detail.reload} />
      <WriteConfirmDialog monitor={m} open={writeOpen} onClose={() => setWriteOpen(false)} onDone={detail.reload} />

      {/* Status */}
      <SoftCard tone={STATUS_WORDS[k].tone} className="p-6 sm:p-7">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="min-w-0 flex-1">
            <PlainStatus k={k} size="lg" />
            <p className="mt-3 text-[15px] text-muted">
              {m.last_checked_at ? `Checked ${relTime(m.last_checked_at, now)}` : "Not checked yet"}
              {m.last_checked_at && <> · {locationsLabel(m.check_locations).toLowerCase()}</>}
              {k === "working" && speed && <> · {speed}</>}
              {since && (k === "down" || k === "slow") && <> · not working {sinceWords(since, now, user.timezone)} ({durationShort((now - new Date(since).getTime()) / 1000)})</>}
            </p>
            {reason && <ReasonBlock className="mt-4" reason={reason} evidence={evidence} />}
            {k === "paused" && <p className="mt-3 text-[15px] text-ink">We aren&apos;t checking this API, so we can&apos;t warn you if it breaks. Click Resume to start again.</p>}
            {k === "working" && <p className="mt-3 text-[15px] text-ink">Everything looks normal. We&apos;ll email you if that changes.</p>}
            {k === "pending" && <p className="mt-3 text-[15px] text-ink">The first check runs shortly. Click “Check now” to run it straight away.</p>}
          </div>
          {k === "setup" && can("manage") && (
            <ButtonLink href={`/app/monitors/credentials?ids=${m.id}`}>
              <KeyRound className="size-4" /> Add missing details
            </ButtonLink>
          )}
        </div>
      </SoftCard>

      {/* History */}
      <Section
        title="History"
        sub={<HistorySummary a={analytics.data} range={range} />}
        action={
          <div role="radiogroup" aria-label="Time range" className="flex rounded-[9px] border border-line bg-surface p-0.5">
            {(["24h", "7d"] as const).map((r) => (
              <button
                key={r}
                role="radio"
                aria-checked={range === r}
                onClick={() => setRange(r)}
                className={`rounded-[7px] px-3 py-1 text-[13.5px] font-medium ${range === r ? "bg-accent text-white" : "text-muted hover:text-ink"}`}
              >
                {r === "24h" ? "Last 24 hours" : "Last 7 days"}
              </button>
            ))}
          </div>
        }
      >
        <SoftCard>
          {analytics.data ? (
            <>
              <Strip cells={hourCells(analytics.data, range, user.timezone)} height="h-10" label={`Hour by hour, ${range === "24h" ? "last 24 hours" : "last 7 days"}`} />
              <div className="mt-2 flex justify-between text-[12px] text-muted">
                <span>{range === "24h" ? "24 hours ago" : "7 days ago"}</span>
                <span>Now</span>
              </div>
              <div className="mt-3">
                <StripLegend />
              </div>
            </>
          ) : analytics.error ? (
            <ErrorState error={analytics.error} onRetry={analytics.reload} />
          ) : (
            <div className="skeleton h-10 rounded" />
          )}
        </SoftCard>
      </Section>

      {/* What we check */}
      <Section
        title="What we check"
        sub={last ? `Ticks show the result of the latest check (${relTime(last.checked_at, now)}).` : "Ticks appear after the first check."}
        action={
          can("manage") && (
            <Button variant="secondary" size="sm" onClick={() => openDetailed("validation")}>
              <ListChecks className="size-4" /> Edit checks
            </Button>
          )
        }
      >
        <SoftCard>
          <ul className="divide-y divide-line">
            {sentences.map((s) => (
              <CheckLine key={s.id} verdict={verdictFor(s, last, m, assertionById.get(s.id))} text={s.text} />
            ))}
          </ul>
        </SoftCard>
      </Section>

      {/* Problems */}
      <Section title="Problems" sub="Times this API stopped working, newest first.">
        {incidents.data?.length ? (
          <ul className="flex flex-col gap-3">
            {incidents.data.slice(0, 5).map((i) => (
              <ProblemStory key={i.id} i={i} now={now} />
            ))}
          </ul>
        ) : (
          <SoftCard className="text-[15px] text-ink">{incidents.data ? "No problems recorded. 🎉" : "Loading…"}</SoftCard>
        )}
      </Section>

      {/* Last 10 checks */}
      <Section title="Last 10 checks" sub="What happened each time we called it.">
        <SoftCard className="p-0">
          {results.data?.length ? (
            <ul className="divide-y divide-line">
              {results.data.map((r) => (
                <CheckRow key={r.id} r={r} now={now} limit={m.max_response_ms} />
              ))}
            </ul>
          ) : (
            <p className="p-5 text-[15px] text-muted">{results.data ? "No checks in the last 7 days." : "Loading…"}</p>
          )}
        </SoftCard>
      </Section>

      <div className="mt-10 flex flex-wrap items-center gap-3 border-t border-line pt-6">
        <Button variant="secondary" onClick={() => openDetailed()}>
          <SlidersHorizontal className="size-4" /> Show technical details
        </Button>
        {can("manage") && (
          <Button variant="ghost" onClick={() => openDetailed("settings")}>
            <Settings2 className="size-4" /> Settings
          </Button>
        )}
        <span className="text-[13px] text-muted">
          Web address:{" "}
          <Term tip="The exact address we call. Share it with a developer if something is wrong.">
            <span className="break-all font-mono text-[12.5px] text-ink">{m.url}</span>
          </Term>
        </span>
      </div>
    </SimplePage>
  );
}

function HistorySummary({ a, range }: { a: MonitorAnalytics | undefined; range: "24h" | "7d" }) {
  if (!a) return <span>&nbsp;</span>;
  const up = a.kpis.uptime_pct?.current;
  const down = a.sla?.actual_downtime_seconds;
  const n = a.kpis.incidents?.current ?? a.incidents.length;
  const period = range === "24h" ? "In the last 24 hours" : "This week";
  if (up == null) return <span>{period}: no checks.</span>;
  const bits = [`worked ${pctText(up)} of the time`];
  if (down != null) bits.push(downtimeWords(down));
  bits.push(n ? plural(n, "problem") : "no problems");
  return (
    <span>
      {period}: {bits.join(", ")}.
    </span>
  );
}

/** Hourly blocks from the analytics latency series (24h: 15-min buckets grouped by hour). */
function hourCells(a: MonitorAnalytics, range: "24h" | "7d", tz?: string): StripCell[] {
  const per = Math.max(1, Math.round(3600 / (a.bucket_seconds || 3600)));
  const pts = a.latency_series;
  const groups: (typeof pts)[] = [];
  for (let i = 0; i < pts.length; i += per) groups.push(pts.slice(i, i + per));
  const cells = groups.map((g): StripCell => {
    const t = new Date(g[0].t);
    const when = t.toLocaleString("en-GB", { weekday: range === "7d" ? "short" : undefined, hour: "2-digit", minute: "2-digit", timeZone: tz });
    const count = g.reduce((s, p) => s + (p.count || 0), 0);
    const fails = g.reduce((s, p) => s + (p.failures || 0), 0);
    const slow = g.reduce((s, p) => s + (p.degraded || 0), 0);
    if (!count) return { key: "none", label: `${when}: no checks` };
    if (fails) return { key: "down", label: `${when}: failed ${fails} of ${count} checks` };
    if (slow) return { key: "slow", label: `${when}: slow in ${slow} of ${count} checks` };
    return { key: "working", label: `${when}: worked (${plural(count, "check")})` };
  });
  return range === "24h" ? cells.slice(-24) : cells.slice(-168);
}

function ProblemStory({ i, now }: { i: IncidentWithCause; now: number }) {
  const { user } = useSession();
  const channels = useAlertChannels();
  const full = useApi<Incident>(isOngoing(i.status) ? `/incidents/${i.id}` : null);
  const story = incidentStory(i, { now, tz: user.timezone, alerted: alertedFromTimeline(full.data, channels.data, user.email) });
  const ongoing = isOngoing(i.status);
  return (
    <li>
      <SoftCard tone={ongoing ? "bad" : undefined} className="p-4">
        <div className="flex flex-wrap items-center gap-2">
          <PlainStatus k={ongoing ? (i.cause === "degraded" ? "slow" : "down") : "working"} size="sm" label={ongoing ? "Ongoing" : "Fixed"} />
          <p className="text-[15.5px] font-semibold text-ink">{story.headline}</p>
        </div>
        <p className="mt-1.5 text-[14.5px] leading-relaxed text-muted">
          <Rich text={story.sentence} />
        </p>
        <Link href={`/app/incidents/${i.id}`} className="mt-1.5 inline-block text-[13.5px] font-medium text-accent hover:underline">
          Full timeline →
        </Link>
      </SoftCard>
    </li>
  );
}

function CheckRow({ r, now, limit }: { r: Result; now: number; limit: number | null }) {
  const k: PlainStatusKey = outcomeKey(r.outcome);
  let text: string;
  if (r.outcome === "up") {
    const v = speedVerdict(r.latency_ms, limit);
    text = `${explainStatusCode(r.status_code)} in ${secondsText(r.latency_ms)}${v ? ` (${SPEED_WORD[v]})` : ""}`;
  } else {
    text = problemReason({ diagnosis: r.diagnosis, error_type: r.error_type, status_code: r.status_code, failures: r.failures, outcome: r.outcome, latency_ms: r.latency_ms, latency_limit_ms: limit }).headline;
  }
  return (
    <li className="flex flex-col gap-1 px-5 py-3 sm:flex-row sm:items-center sm:gap-4">
      <span className="w-28 shrink-0 text-[13.5px] text-muted">{relTime(r.checked_at, now)}</span>
      <PlainStatus k={k} size="sm" className="w-fit shrink-0" />
      <span className="min-w-0 text-[14.5px] text-ink">
        <Rich text={text} />
        {r.trigger === "manual" && <span className="ml-2 text-[12.5px] text-muted">(you ran this one)</span>}
      </span>
    </li>
  );
}
