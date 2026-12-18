"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, CheckCircle2, ClipboardPaste, FileUp, FlaskConical, PauseCircle, Plus, Upload, XCircle, AlertTriangle, KeyRound, CircleDashed } from "lucide-react";
import { api, useApi } from "@/lib/api";
import {
  countStatuses,
  durationShort,
  intervalWords,
  plural,
  relTime,
  sinceWords,
  statusKeyOf,
  uptimeSentence,
  workingOf,
  alertedSentence,
  type GroupCounts,
  type PlainStatusKey,
  type PlainTone,
} from "@/lib/plain";
import type { Client, Incident, MonitorSummary, PortfolioAnalytics } from "@/lib/types";
import { Button, ButtonLink } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { useNow } from "@/components/app/ops/hooks";
import { ErrorState, FormError } from "@/components/app/ui";
import { PlainStatus, ReasonBlock, Section, SimplePage, SimpleSkeleton, SoftCard, StatusHero, Strip, TONE, type QA } from "./kit";
import { alertedFromTimeline, byWorst, dailyCellsFromSpark, ensureHome, monitorReason, useAlertChannels, type MonitorWithFailure } from "./data";
import { browserTimezone } from "@/components/app/monitoring/common";

export const SAMPLE_API_URL =
  process.env.NEXT_PUBLIC_SAMPLE_API_URL ?? (process.env.NODE_ENV === "development" ? "http://127.0.0.1:8099/v1/users/1" : "https://jsonplaceholder.typicode.com/users/1");

const HOME_HELP: QA[] = [
  { q: "What is an API?", a: "It's how apps and websites talk to each other behind the scenes, for example to take a payment or show a booking. If an API stops working, the app that uses it breaks." },
  { q: "What do you check?", a: "Every few minutes we call each API, like a customer would, and check it answers correctly and quickly. If it doesn't, we tell you here and by email." },
  { q: "What does “Worked 99.9% of the time” mean?", a: "Out of all our checks this week, that share of them found the API working. 99.9% means it was down for about 10 minutes in a week." },
  { q: "What does “Paused” mean?", a: "We've stopped checking that API, so we can't tell you if it breaks. Resume it from its page when you want checks back." },
  { q: "Where are the charts and numbers?", a: "Switch to Detailed at the top of the page to see every technical metric. You can switch back any time." },
];

export function SimpleHome() {
  const { user, can } = useSession();
  const monitors = useApi<MonitorSummary[]>("/monitors", { page_size: 200 }, { refreshMs: 30000 });
  const now = useNow(30000);

  if (monitors.error && !monitors.data) {
    return (
      <SimplePage title="Home" intro="Whether your APIs are working, at a glance.">
        <SoftCard>
          <ErrorState error={monitors.error} onRetry={monitors.reload} />
        </SoftCard>
      </SimplePage>
    );
  }
  if (!monitors.data) {
    return (
      <SimplePage title="Home" intro="Whether your APIs are working, at a glance.">
        <SimpleSkeleton />
      </SimplePage>
    );
  }
  if (monitors.data.length === 0) return <Welcome firstName={user.first_name || user.full_name.split(" ")[0] || "there"} canManage={can("manage")} onAdded={monitors.reload} />;
  return <HomeBody monitors={monitors.data} now={now} />;
}

/* ------------------------------------------------------------------ the answer */

function heroFor(c: GroupCounts): { tone: PlainTone; title: string; Icon: typeof CheckCircle2 } {
  const attention = c.down + c.slow + c.setup;
  if (c.down) return { tone: "bad", title: `${plural(c.down, "API")} ${c.down === 1 ? "isn't" : "aren't"} working`, Icon: XCircle };
  if (c.slow) return { tone: "warn", title: `${plural(c.slow, "API")} ${c.slow === 1 ? "is" : "are"} slow`, Icon: AlertTriangle };
  if (c.setup) return { tone: "info", title: `${plural(c.setup, "API")} ${c.setup === 1 ? "needs" : "need"} a few details`, Icon: KeyRound };
  if (attention === 0 && c.working) {
    const active = c.working;
    const title = active === 1 ? "Your API is working" : c.paused ? `All ${active} active APIs are working` : `All ${active} APIs are working`;
    return { tone: "ok", title, Icon: CheckCircle2 };
  }
  if (c.pending) return { tone: "muted", title: `${plural(c.pending, "API")} waiting for the first check`, Icon: CircleDashed };
  return { tone: "muted", title: c.paused === 1 ? "Your only API is paused" : `All ${c.paused} APIs are paused`, Icon: PauseCircle };
}

function commonInterval(ms: MonitorSummary[]) {
  const counts = new Map<number, number>();
  for (const m of ms) if (!m.is_paused) counts.set(m.interval_seconds, (counts.get(m.interval_seconds) ?? 0) + 1);
  const all = Array.from(counts.keys()).sort((a, b) => a - b);
  if (!all.length) return null;
  if (all.length === 1) return `checks run ${intervalWords(all[0])}`;
  const short = (s: number) => (s < 3600 ? `${Math.round(s / 60)} min` : `${Math.round(s / 3600)} h`);
  return `checks run every ${short(all[0])} to ${short(all[all.length - 1])}`;
}

function HomeBody({ monitors, now }: { monitors: MonitorSummary[]; now: number }) {
  const { can } = useSession();
  const reduce = useReducedMotion();
  const c = countStatuses(monitors);
  const hero = heroFor(c);
  const lastChecked = monitors.reduce<string | null>((acc, m) => (m.last_checked_at && (!acc || m.last_checked_at > acc) ? m.last_checked_at : acc), null);
  const problems = monitors.filter((m) => ["down", "slow", "setup"].includes(statusKeyOf(m))).sort(byWorst);
  const working = c.working;
  const intervalText = commonInterval(monitors);
  const sub = [lastChecked ? `Last checked ${relTime(lastChecked, now)}` : "No checks yet", intervalText].filter(Boolean).join(" · ");

  return (
    <SimplePage
      title="Home"
      intro="Here you see whether every API we check for you is working, and what needs your attention."
      help={HOME_HELP}
      actions={
        can("manage") && (
          <>
            <ButtonLink href="/app/monitors/import" variant="secondary">
              <Upload className="size-4" /> Import APIs
            </ButtonLink>
            <ButtonLink href="/app/monitors/new" data-tour="add-api">
              <Plus className="size-4" /> Add an API
            </ButtonLink>
          </>
        )
      }
    >
      <StatusHero tone={hero.tone} title={hero.title} sub={sub} icon={hero.Icon} data-tour="hero">
        {[working, c.down, c.slow, c.setup].filter(Boolean).length > 1 && (
          <ul className="flex flex-wrap gap-2">
            <SummaryChip k="working" n={working} word="working" />
            <SummaryChip k="down" n={c.down} word="not working" />
            <SummaryChip k="slow" n={c.slow} word="slow" />
            <SummaryChip k="setup" n={c.setup} word="waiting for details" />
          </ul>
        )}
      </StatusHero>
      {c.paused > 0 && (
        <p className="mt-3 flex flex-wrap items-center gap-x-2 px-1 text-[14px] text-muted">
          <PauseCircle className="size-4" aria-hidden />
          {c.paused === 1 ? "1 API is paused and not being checked" : `${c.paused} APIs are paused and not being checked`}
          <span aria-hidden>·</span>
          <Link href="/app/monitors?filter=paused" className="font-medium text-accent hover:underline">
            Show
          </Link>
        </p>
      )}

      <Section
        title="Needs attention"
        sub={problems.length ? "Worst first. Each card says what's wrong and what to do." : undefined}
        data-tour="attention"
        action={
          <Link href="/app/incidents" className="text-[14px] font-medium text-accent hover:underline">
            What happened recently →
          </Link>
        }
      >
        {problems.length === 0 ? (
          <SoftCard className="flex items-center gap-3">
            <CheckCircle2 className="size-6 shrink-0 text-ok" aria-hidden />
            <p className="text-[15.5px] text-ink">Nothing needs your attention right now. We&apos;ll email you if anything breaks.</p>
          </SoftCard>
        ) : (
          <motion.ul
            className="flex flex-col gap-3"
            initial="hidden"
            animate="show"
            variants={{ hidden: {}, show: { transition: { staggerChildren: reduce ? 0 : 0.05 } } }}
          >
            {problems.slice(0, 8).map((m) => (
              <motion.li key={m.id} variants={{ hidden: reduce ? { opacity: 0 } : { opacity: 0, y: 8 }, show: { opacity: 1, y: 0 } }}>
                <AttentionCard m={m} now={now} />
              </motion.li>
            ))}
            {problems.length > 8 && (
              <li className="text-[14px] text-muted">
                And {plural(problems.length - 8, "more API")}.{" "}
                <Link href="/app/monitors?filter=down" className="font-medium text-accent hover:underline">
                  See all
                </Link>
              </li>
            )}
          </motion.ul>
        )}
      </Section>

      <ClientsSection monitors={monitors} />
    </SimplePage>
  );
}

function SummaryChip({ k, n, word }: { k: PlainStatusKey; n: number; word: string }) {
  if (!n) return null;
  return (
    <li>
      <PlainStatus k={k} size="sm" label={`${n} ${word}`} className="bg-surface" />
    </li>
  );
}

/* ------------------------------------------------------------------ needs attention */

function AttentionCard({ m, now }: { m: MonitorSummary; now: number }) {
  const { user, can } = useSession();
  const toast = useToast();
  const k = statusKeyOf(m);
  const detail = useApi<MonitorWithFailure>(k === "setup" ? null : `/monitors/${m.id}`);
  const incId = detail.data?.active_incident?.id;
  const inc = useApi<Incident>(incId ? `/incidents/${incId}` : null);
  const channels = useAlertChannels();
  const [ackBusy, setAckBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const d = detail.data;
  const reason = monitorReason({ ...m, last_failure: d?.last_failure, max_response_ms: d?.max_response_ms });
  const since = d?.last_failure?.failing_since ?? d?.active_incident?.started_at ?? null;
  const alerted = alertedFromTimeline(inc.data, channels.data, user.email);
  const tone = k === "down" ? "bad" : k === "slow" ? "warn" : "info";
  const incident = inc.data;

  async function acknowledge() {
    if (!incId) return;
    setAckBusy(true);
    setErr(null);
    try {
      await api(`/incidents/${incId}/acknowledge`, { method: "POST", body: {} });
      toast({ kind: "success", title: "Marked as being handled", description: "Your team can see someone is on it." });
      inc.reload();
    } catch (e) {
      setErr(e);
    } finally {
      setAckBusy(false);
    }
  }

  return (
    <SoftCard tone={tone} className="p-0">
      <div className="flex flex-col gap-4 p-5 md:flex-row md:items-start md:justify-between">
        <div className="min-w-0 flex-1">
          <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <PlainStatus k={k} size="sm" />
            <Link href={`/app/monitors/${m.id}`} className="text-[17px] font-semibold text-ink hover:text-accent hover:underline">
              {m.name}
            </Link>
            {m.client_name && <span className="text-[14px] text-muted">for {m.client_name}</span>}
          </div>
          <ReasonBlock reason={reason} evidence={d?.last_failure?.diagnosis?.evidence} />
          <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[13.5px] text-muted">
            {since && (
              <span>
                Not working {sinceWords(since, now, user.timezone)} ({durationShort((now - new Date(since).getTime()) / 1000)})
              </span>
            )}
            {alerted.length > 0 && <span>{alertedSentence(alerted)}</span>}
            {incident?.status === "acknowledged" && <span className="font-medium text-ink">{incident.acknowledged_by_name ? `${incident.acknowledged_by_name} is on it.` : "Someone on your team is on it."}</span>}
          </p>
          {err != null && <div className="mt-2"><FormError error={err} /></div>}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2 md:flex-col md:items-stretch">
          {k === "setup" ? (
            can("manage") && (
              <ButtonLink href={`/app/monitors/credentials?ids=${m.id}`}>
                <KeyRound className="size-4" /> Add missing details
              </ButtonLink>
            )
          ) : incident?.status === "open" && can("incident.update") ? (
            <Button onClick={acknowledge} loading={ackBusy} title="Tell your team someone is looking at it">
              I&apos;m on it
            </Button>
          ) : null}
          <ButtonLink href={`/app/monitors/${m.id}`} variant="secondary">
            View details <ArrowRight className="size-4" />
          </ButtonLink>
        </div>
      </div>
    </SoftCard>
  );
}

/* ------------------------------------------------------------------ clients */

function ClientsSection({ monitors }: { monitors: MonitorSummary[] }) {
  const clients = useApi<Client[]>("/clients", { page_size: 200, status: "active" });
  const portfolio = useApi<PortfolioAnalytics>("/analytics/portfolio", { range: "7d" }, { refreshMs: 120000 });
  const { user } = useSession();
  const rollups = new Map((portfolio.data?.clients ?? []).map((r) => [r.id, r]));
  const list = (clients.data ?? [])
    .map((cl) => ({ cl, ms: monitors.filter((m) => m.client_id === cl.id) }))
    .filter((x) => x.ms.length > 0)
    .sort((a, b) => byWorst(worstOf(a.ms), worstOf(b.ms)) || a.cl.name.localeCompare(b.cl.name));
  if (clients.data && list.length <= 1 && (clients.data?.length ?? 0) <= 1) return null; // a single "My APIs" bucket adds nothing
  return (
    <Section
      title="Your clients"
      sub="Each card is one client. Click to see their APIs."
      action={
        <Link href="/app/clients" className="text-[14px] font-medium text-accent hover:underline">
          All clients →
        </Link>
      }
    >
      {!clients.data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton h-[150px] rounded-[14px]" />
          ))}
        </div>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {list.map(({ cl, ms }) => {
            const c = countStatuses(ms);
            const k = groupKey(c);
            const r = rollups.get(cl.id);
            return (
              <li key={cl.id}>
                <Link href={`/app/clients/${cl.id}`} className="surface-elevated surface-lift block h-full rounded-[14px] border border-line/90 p-5 transition-colors hover:border-[#c9d3f5]">
                  <div className="flex items-start justify-between gap-3">
                    <p className="min-w-0 truncate text-[17px] font-semibold text-ink">{cl.name}</p>
                    <span className={`mt-1.5 size-3 shrink-0 rounded-full ${TONE[toneOf(k)].dot}`} aria-hidden />
                  </div>
                  <p className="mt-2">
                    <PlainStatus k={k} size="sm" label={workingOf(c)} />
                  </p>
                  <p className="mt-2 text-[14px] text-muted">{r ? uptimeSentence(r.uptime_pct, "this week").replace(" of the time", "") : portfolio.data ? "No checks this week" : " "}</p>
                  <Strip className="mt-3" height="h-3" cells={dailyCellsFromSpark(r?.sparkline, user.timezone)} label={`Last 7 days for ${cl.name}`} />
                  <p className="mt-1 flex justify-between text-[11.5px] text-muted">
                    <span>7 days ago</span>
                    <span>Today</span>
                  </p>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

function worstOf(ms: MonitorSummary[]): MonitorSummary {
  return [...ms].sort(byWorst)[0];
}

export function groupKey(c: GroupCounts): PlainStatusKey {
  if (c.down) return "down";
  if (c.slow) return "slow";
  if (c.setup) return "setup";
  if (c.working) return "working";
  if (c.pending) return "pending";
  return "paused";
}

function toneOf(k: PlainStatusKey): PlainTone {
  return { working: "ok", slow: "warn", down: "bad", paused: "muted", setup: "info", pending: "muted" }[k] as PlainTone;
}

/* ------------------------------------------------------------------ first run */

function Welcome({ firstName, canManage, onAdded }: { firstName: string; canManage: boolean; onAdded: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);

  async function trySample() {
    setBusy(true);
    setErr(null);
    try {
      const { project } = await ensureHome(null, browserTimezone());
      const m = (
        await api<MonitorSummary>("/monitors", {
          body: {
            name: "Sample users API",
            project_id: project.id,
            url: SAMPLE_API_URL,
            method: "GET",
            interval_seconds: 300,
            expected_statuses: [200],
            max_response_ms: 2000,
            assertions: [{ source: "body", path: "id", operator: "exists", expected: null, enabled: true }],
          },
        })
      ).data;
      await api(`/monitors/${m.id}/run-now`, { method: "POST" }).catch(() => {});
      toast({ kind: "success", title: "Sample API added", description: "We checked it once already. It runs every 5 minutes from now on." });
      onAdded();
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(false);
    }
  }

  const choices = [
    { Icon: ClipboardPaste, title: "Paste an API link", desc: "Have a web address for an API? Paste it and we'll test it right away.", onClick: () => router.push("/app/monitors/new"), cta: "Paste a link", tour: "add-api" },
    { Icon: FileUp, title: "Import from a file", desc: "Bring many APIs at once from Postman, Swagger/OpenAPI or a spreadsheet.", onClick: () => router.push("/app/monitors/import"), cta: "Import a file" },
    { Icon: FlaskConical, title: "Try with a sample API", desc: "Not sure yet? Add our demo API in one click and see how it looks.", onClick: trySample, cta: "Add the sample", busy },
  ];

  return (
    <SimplePage
      title={`Welcome, ${firstName}!`}
      intro="We watch your APIs around the clock and tell you, in plain words, when something breaks and why. Let's add your first one."
      help={HOME_HELP}
    >
      <h2 className="mb-4 text-[20px] font-semibold text-ink">What would you like to do?</h2>
      {canManage ? (
        <ul className="grid gap-4 md:grid-cols-3">
          {choices.map((c, i) => (
            <li key={c.title}>
              <button
                type="button"
                onClick={c.onClick}
                disabled={c.busy}
                data-tour={c.tour}
                className="surface-elevated surface-lift group flex h-full w-full flex-col items-start rounded-[16px] border border-line/90 p-6 text-left transition-colors hover:border-accent/40 disabled:opacity-60"
              >
                <span className={`grid size-12 place-items-center rounded-[12px] ${i === 0 ? "bg-accent text-white" : "bg-accent-soft text-accent"}`}>
                  <c.Icon className="size-6" aria-hidden />
                </span>
                <span className="mt-4 text-[18px] font-semibold text-ink">{c.title}</span>
                <span className="mt-1.5 flex-1 text-[14.5px] leading-relaxed text-muted">{c.desc}</span>
                <span className="mt-4 inline-flex items-center gap-1.5 text-[14.5px] font-semibold text-accent">
                  {c.busy ? "Adding…" : c.cta} <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <SoftCard>
          <p className="text-[15px] text-ink">There are no APIs here yet. Ask a company admin to add one; you&apos;ll see its status here.</p>
        </SoftCard>
      )}
      {err != null && (
        <div className="mt-4">
          <FormError error={err} />
        </div>
      )}
    </SimplePage>
  );
}
