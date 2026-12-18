"use client";
/** Simple mode: /app/analytics answers three plain questions: how reliable, which are slowest, what broke most. */
import Link from "next/link";
import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { AlertTriangle, CheckCircle2, Gauge, Timer, Wrench } from "lucide-react";
import { useApi } from "@/lib/api";
import { explainErrorType, pctText, plural, secondsText, speedVerdict, whoLabel } from "@/lib/plain";
import type { PortfolioAnalytics } from "@/lib/types";
import { cn } from "@/lib/cn";
import { ErrorState } from "@/components/app/ui";
import { SimplePage, SimpleSkeleton, SoftCard, type QA } from "./kit";

const HELP: QA[] = [
  { q: "What does “worked 99.5% of the time” mean?", a: "Out of every check we ran in the period, that share found the API answering correctly. In a week, 99.5% is roughly 50 minutes of trouble; 99.9% is about 10 minutes." },
  { q: "How do you measure speed?", a: "We time how long each API takes to answer. We show the slower end (95 out of 100 answers were at least this fast), because that is what users notice." },
  { q: "What counts as “broke”?", a: "A check that didn't get the right answer: an error, no answer in time, or data that didn't match what we expected." },
  { q: "Where are the charts?", a: "Switch to Detailed at the top for trends, percentiles, heatmaps and comparisons with the previous period." },
];

type Range = "7d" | "30d" | "90d";
const RANGES: { id: Range; label: string; words: string; seconds: number }[] = [
  { id: "7d", label: "This week", words: "this week", seconds: 7 * 86400 },
  { id: "30d", label: "This month", words: "in the last 30 days", seconds: 30 * 86400 },
  { id: "90d", label: "Last 3 months", words: "in the last 3 months", seconds: 90 * 86400 },
];

function troubleWords(pct: number | null | undefined, seconds: number) {
  if (pct == null) return null;
  const down = ((100 - pct) / 100) * seconds;
  if (down < 60) return "less than a minute of trouble";
  const m = Math.round(down / 60);
  if (m < 120) return `about ${plural(m, "minute")} of trouble`;
  const h = Math.round(m / 60);
  return h < 48 ? `about ${plural(h, "hour")} of trouble` : `about ${plural(Math.round(h / 24), "day")} of trouble`;
}

export function SimpleAnalytics() {
  const [range, setRange] = useState<Range>("7d");
  const q = useApi<PortfolioAnalytics>("/analytics/portfolio", { range });
  const r = RANGES.find((x) => x.id === range)!;
  const intro = "Three questions, answered in plain words. Pick a period to look back over.";

  const picker = (
    <div role="radiogroup" aria-label="Period" className="surface-elevated flex h-9 items-center rounded-[9px] border border-line p-0.5">
      {RANGES.map((o) => (
        <button
          key={o.id}
          type="button"
          role="radio"
          aria-checked={range === o.id}
          onClick={() => setRange(o.id)}
          className={cn("h-full rounded-[7px] px-2.5 text-[13px] font-medium transition-colors", range === o.id ? "bg-accent text-white" : "text-muted hover:text-ink")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );

  return (
    <SimplePage title="Analytics" intro={intro} help={HELP} actions={picker}>
      {q.error && !q.data ? (
        <SoftCard>
          <ErrorState error={q.error} onRetry={q.reload} />
        </SoftCard>
      ) : !q.data ? (
        <SimpleSkeleton rows={3} />
      ) : (
        <div className={cn("flex flex-col gap-5 transition-opacity", q.loading && "opacity-70")} aria-busy={q.loading}>
          <Reliability d={q.data} r={r} />
          <Slowest d={q.data} words={r.words} />
          <BrokeMost d={q.data} words={r.words} />
        </div>
      )}
    </SimplePage>
  );
}

function Question({ n, icon: Icon, q, children, delay = 0 }: { n: number; icon: typeof Gauge; q: string; children: React.ReactNode; delay?: number }) {
  const reduce = useReducedMotion();
  return (
    <motion.section
      initial={reduce ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay: reduce ? 0 : delay, ease: [0.16, 1, 0.3, 1] }}
      aria-labelledby={`q${n}`}
      className="surface-elevated rounded-[16px] border border-line/90 p-5 sm:p-6"
    >
      <h2 id={`q${n}`} className="flex items-center gap-2.5 text-[19px] font-semibold tracking-[-0.01em] text-ink">
        <span className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-accent-soft text-accent">
          <Icon className="size-[18px]" aria-hidden />
        </span>
        {q}
      </h2>
      <div className="mt-4">{children}</div>
    </motion.section>
  );
}

function Bar({ pct, tone }: { pct: number; tone: "ok" | "warn" | "bad" }) {
  const reduce = useReducedMotion();
  return (
    <span className="block h-2 w-full overflow-hidden rounded-full bg-[#eef0f4]" aria-hidden>
      <motion.span
        className={cn("block h-full rounded-full", tone === "ok" ? "bg-ok" : tone === "warn" ? "bg-warn" : "bg-bad")}
        initial={reduce ? false : { width: 0 }}
        animate={{ width: `${Math.max(2, Math.min(100, pct))}%` }}
        transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
      />
    </span>
  );
}

const toneFor = (p: number | null | undefined) => (p == null ? "warn" : p >= 99.5 ? "ok" : p >= 97 ? "warn" : "bad");

function Reliability({ d, r }: { d: PortfolioAnalytics; r: (typeof RANGES)[number] }) {
  const up = d.kpis?.uptime_pct;
  const cur = up?.current;
  const prev = up?.previous;
  const checks = d.kpis?.checks?.current ?? 0;
  const clients = [...(d.clients ?? [])].filter((c) => c.checks > 0).sort((a, b) => (a.uptime_pct ?? 101) - (b.uptime_pct ?? 101));
  const t = toneFor(cur);
  let compare: string | null = null;
  if (cur != null && prev != null && (d.kpis?.checks?.previous ?? 0) >= checks * 0.1) {
    const diff = cur - prev;
    compare = Math.abs(diff) < 0.05 ? "About the same as the period before." : diff > 0 ? `Better than the period before (${pctText(prev)}).` : `Worse than the period before (${pctText(prev)}).`;
  }
  return (
    <Question n={1} icon={Gauge} q="How reliable were my APIs?">
      {!checks ? (
        <p className="text-[15.5px] text-muted">We didn&apos;t run any checks {r.words}, so there&apos;s nothing to measure yet.</p>
      ) : (
        <>
          <p className="text-[24px] font-semibold leading-tight tracking-[-0.02em] text-ink sm:text-[28px]">
            They worked <span className={t === "ok" ? "text-ok" : t === "warn" ? "text-[#a86513]" : "text-bad"}>{pctText(cur)}</span> of the time {r.words}.
          </p>
          <p className="mt-1.5 text-[15px] text-muted">
            That&apos;s {troubleWords(cur, r.seconds)} across all of them, from {checks.toLocaleString("en-US")} checks. {compare}
          </p>
          {clients.length > 1 && (
            <div className="mt-5">
              <p className="mb-2 text-[14px] font-semibold text-ink">By client, least reliable first</p>
              <ul className="flex flex-col gap-2.5">
                {clients.slice(0, 8).map((c) => (
                  <li key={c.id}>
                    <Link href={`/app/clients/${c.id}`} className="-mx-2 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 rounded-[8px] px-2 py-1 hover:bg-bg sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)_auto]">
                      <span className="truncate text-[14.5px] font-medium text-ink">{c.name}</span>
                      <span className="order-3 col-span-2 sm:order-none sm:col-span-1">
                        <Bar pct={c.uptime_pct ?? 0} tone={toneFor(c.uptime_pct)} />
                      </span>
                      <span className="text-right text-[14px] tabular-nums text-muted">worked {pctText(c.uptime_pct)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </Question>
  );
}

function Slowest({ d, words }: { d: PortfolioAnalytics; words: string }) {
  const list = (d.top_slowest ?? []).filter((m) => (m.p95_latency_ms ?? m.value) != null).slice(0, 5);
  const max = Math.max(1, ...list.map((m) => m.p95_latency_ms ?? m.value ?? 0));
  return (
    <Question n={2} icon={Timer} q="Which are slowest?" delay={0.06}>
      {list.length === 0 ? (
        <p className="text-[15.5px] text-muted">Not enough checks {words} to say yet.</p>
      ) : (
        <>
          <p className="text-[15px] text-muted">How long the slowest answers took {words}. Under 1 second feels instant to users; over 3 seconds feels broken.</p>
          <ol className="mt-4 flex flex-col gap-3">
            {list.map((m, i) => {
              const v = m.p95_latency_ms ?? m.value ?? 0;
              const verdict = speedVerdict(v, 1000);
              const tone = verdict === "slow" ? (v > 3000 ? "bad" : "warn") : "ok";
              return (
                <li key={m.id}>
                  <Link href={`/app/monitors/${m.id}`} className="-mx-2 block rounded-[8px] px-2 py-1 hover:bg-bg">
                    <span className="flex flex-wrap items-baseline justify-between gap-x-3">
                      <span className="min-w-0 truncate text-[15px] font-medium text-ink">
                        <span className="mr-1.5 text-muted">{i + 1}.</span>
                        {m.name}
                        {m.client_name && <span className="font-normal text-muted"> for {m.client_name}</span>}
                      </span>
                      <span className="text-[14px] tabular-nums text-muted">
                        up to <b className="font-semibold text-ink">{secondsText(v)}</b>
                      </span>
                    </span>
                    <span className="mt-1.5 block">
                      <Bar pct={(v / max) * 100} tone={tone} />
                    </span>
                  </Link>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </Question>
  );
}

function BrokeMost({ d, words }: { d: PortfolioAnalytics; words: string }) {
  const failing = (d.top_failing ?? []).filter((m) => (m.failed_checks ?? m.value ?? 0) > 0).slice(0, 5);
  const reasons = (d.error_breakdown ?? []).filter((e) => e.count > 0).slice(0, 3);
  const problems = d.kpis?.incidents_opened?.current ?? 0;
  if (!failing.length) {
    return (
      <Question n={3} icon={Wrench} q="What broke most?" delay={0.12}>
        <p className="flex items-center gap-2.5 text-[16px] text-ink">
          <CheckCircle2 className="size-6 shrink-0 text-ok" aria-hidden /> Nothing broke {words}. Every check passed.
        </p>
      </Question>
    );
  }
  return (
    <Question n={3} icon={Wrench} q="What broke most?" delay={0.12}>
      <p className="text-[15px] text-muted">
        {problems ? `${plural(problems, "problem")} started ${words}.` : "No outage lasted long enough to count as a problem, but some checks failed."} These failed the most:
      </p>
      <ol className="mt-3 divide-y divide-line">
        {failing.map((m, i) => {
          const n = m.failed_checks ?? m.value ?? 0;
          return (
            <li key={m.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2.5">
              <Link href={`/app/monitors/${m.id}`} className="min-w-0 truncate text-[15px] font-medium text-ink hover:text-accent hover:underline">
                <span className="mr-1.5 text-muted">{i + 1}.</span>
                {m.name}
                {m.client_name && <span className="font-normal text-muted"> for {m.client_name}</span>}
              </Link>
              <span className="text-[14px] text-muted">
                failed {plural(n, "check")}
                {m.failure_rate_pct != null && ` (${m.failure_rate_pct < 0.1 ? "under 0.1" : Math.round(m.failure_rate_pct * 10) / 10}% of them)`}
              </span>
            </li>
          );
        })}
      </ol>
      {reasons.length > 0 && (
        <div className="mt-4 rounded-[12px] bg-bg px-4 py-3.5">
          <p className="flex items-center gap-1.5 text-[14px] font-semibold text-ink">
            <AlertTriangle className="size-4 text-[#a86513]" aria-hidden /> The most common reasons
          </p>
          <ul className="mt-2 flex flex-col gap-2">
            {reasons.map((e) => {
              const x = explainErrorType(e.error_type);
              const who = whoLabel(x.who);
              return (
                <li key={e.error_type} className="text-[14.5px] leading-snug">
                  <span className="font-medium text-ink">{x.title}</span>
                  <span className="text-muted">
                    {" "}
                    · {e.pct_of_failures != null ? `${Math.round(e.pct_of_failures)}% of failures` : plural(e.count, "time")}
                    {who ? ` · ${who.toLowerCase()}` : ""}
                  </span>
                  <span className="block text-[13.5px] text-muted">{x.detail}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Question>
  );
}
