"use client";
/** Simple mode: /app/reports and /app/reports/[id]. Make a client report in one step; past reports in plain words. */
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, CheckCircle2, Download, FileText, Link2, RefreshCw, Sparkles, XCircle, AlertTriangle, CircleDashed } from "lucide-react";
import { api, ApiError, download, useApi } from "@/lib/api";
import { fmtDate, displayTimezone } from "@/lib/format";
import { downtimeWords, pctText, plural, secondsText } from "@/lib/plain";
import type { Report, ReportSummary } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { useViewMode } from "@/components/app/view-mode";
import { ErrorState, FormError, Pagination, UpgradeNotice } from "@/components/app/ui";
import { useClientOptions, useSubscription } from "@/components/app/ops/hooks";
import { ReportView } from "@/components/app/ops/report-view";
import { ShareModal, pdfName } from "@/components/app/ops/report-detail";
import { Section, SimplePage, SimpleSkeleton, SoftCard, type QA } from "./kit";

const HELP: QA[] = [
  { q: "What is in a report?", a: "How much of the time your client's APIs worked, what broke and for how long, how fast they answered, and which one was slowest. Written so your client can read it." },
  { q: "How do I send it to my client?", a: "Open the report and click “Download PDF” to attach it to an email, or “Get a link” to send a web page your client can open without an account." },
  { q: "Will the numbers change later?", a: "No. A report is a snapshot of the period you chose, taken when you made it. Click “Update with latest data” to take a fresh one." },
  { q: "Can reports go out on their own?", a: "Yes, if your plan includes scheduled reports you can set them up in Detailed view. Otherwise make one here whenever you need it." },
];

type Period = "last_month" | "this_month" | "last30" | "last7";
const PERIODS: { id: Period; label: string }[] = [
  { id: "last_month", label: "Last month" },
  { id: "this_month", label: "This month so far" },
  { id: "last30", label: "Last 30 days" },
  { id: "last7", label: "Last 7 days" },
];

function periodOf(p: Period): { start: Date; end: Date; words: string } {
  const now = new Date();
  const day = 86400000;
  const month = (d: Date) => d.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
  switch (p) {
    case "last7":
      return { start: new Date(now.getTime() - 7 * day), end: now, words: "last 7 days" };
    case "last30":
      return { start: new Date(now.getTime() - 30 * day), end: now, words: "last 30 days" };
    case "this_month":
      return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: now, words: `${month(now)} so far` };
    case "last_month": {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      return { start, end: new Date(now.getFullYear(), now.getMonth(), 1), words: month(start) };
    }
  }
}

/** "1 Nov – 30 Nov 2026" in the user's time zone (end is exclusive, so show the day before when it's midnight). */
function periodWords(r: Pick<Report, "period_start" | "period_end">) {
  const tz = displayTimezone();
  const s = new Date(r.period_start);
  let e = new Date(r.period_end);
  if (e.getTime() - s.getTime() > 86400000 && e.toISOString().endsWith("T00:00:00.000Z")) e = new Date(e.getTime() - 1);
  const sameYear = s.getFullYear() === e.getFullYear();
  const a = s.toLocaleDateString("en-GB", { day: "numeric", month: "short", ...(sameYear ? {} : { year: "numeric" }), timeZone: tz });
  const b = e.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: tz });
  return `${a} – ${b}`;
}

/** Plain one-liner for a report's numbers. */
function summaryLine(s: ReportSummary | null | undefined): string {
  if (!s) return "Not made yet";
  if (!s.total_checks) return "No checks in this period";
  const bits = [`worked ${pctText(s.uptime_pct)} of the time`];
  bits.push(s.incidents ? plural(s.incidents, "problem") : "no problems");
  return bits.join(" · ").replace(/^./, (c) => c.toUpperCase());
}

/* ------------------------------------------------------------------ list */

export function SimpleReports() {
  const { can } = useSession();
  const reduce = useReducedMotion();
  const [page, setPage] = useState(1);
  const list = useApi<Report[]>("/reports", { page, page_size: 20 });
  const sub = useSubscription();
  const featureMissing = sub.data && !sub.data.features.client_reports;
  const rows = list.data ?? [];

  return (
    <SimplePage title="Reports" intro="A short, client-ready summary of how their APIs did: what worked, what broke and how fast things were. Send it as a PDF or a link." help={HELP}>
      {featureMissing ? (
        <UpgradeNotice error={new ApiError(402, "FEATURE_NOT_IN_PLAN", `Client reports are not included in your ${sub.data?.plan_name} plan. Upgrade to make and share them.`)} />
      ) : (
        can("manage") && <MakeReport />
      )}

      <Section title="Past reports" sub={rows.length ? "Newest first. Click one to open, download or share it." : undefined}>
        {list.error && !list.data ? (
          <SoftCard>
            <ErrorState error={list.error} onRetry={list.reload} />
          </SoftCard>
        ) : !list.data ? (
          <SimpleSkeleton rows={2} />
        ) : rows.length === 0 ? (
          <SoftCard className="flex items-center gap-3">
            <FileText className="size-6 shrink-0 text-muted" aria-hidden />
            <p className="text-[15px] text-muted">No reports yet. Your first one will show up here.</p>
          </SoftCard>
        ) : (
          <>
            <motion.ul
              className="flex flex-col gap-2.5"
              initial="hidden"
              animate="show"
              variants={{ hidden: {}, show: { transition: { staggerChildren: reduce ? 0 : 0.04 } } }}
            >
              {rows.map((r) => (
                <motion.li key={r.id} variants={{ hidden: reduce ? { opacity: 0 } : { opacity: 0, y: 6 }, show: { opacity: 1, y: 0 } }}>
                  <Link
                    href={`/app/reports/${r.id}`}
                    className="surface-elevated group flex flex-col gap-2 rounded-[14px] border border-line/90 px-5 py-4 transition-colors hover:border-[#c9d3f5] sm:flex-row sm:items-center sm:gap-4"
                  >
                    <ReportIcon status={r.status} />
                    <span className="min-w-0 flex-1">
                      <span className="block text-[16px] font-semibold text-ink">
                        {r.client_name ?? "All clients"}
                        <span className="font-normal text-muted"> · {periodWords(r)}</span>
                      </span>
                      <span className="mt-0.5 block text-[14px] text-muted">
                        {r.status === "failed" ? "Something went wrong making this report. Open it to try again." : summaryLine(r.summary)}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-[14px] font-medium text-accent">
                      Open <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                    </span>
                  </Link>
                </motion.li>
              ))}
            </motion.ul>
            <Pagination meta={list.meta} onPage={setPage} />
          </>
        )}
      </Section>
    </SimplePage>
  );
}

function ReportIcon({ status }: { status: Report["status"] }) {
  const map = {
    ready: { Icon: CheckCircle2, cls: "bg-ok-soft text-ok", label: "Ready" },
    failed: { Icon: XCircle, cls: "bg-bad-soft text-bad", label: "Failed" },
    draft: { Icon: CircleDashed, cls: "bg-[#eef0f4] text-muted", label: "Not made yet" },
  }[status];
  return (
    <span className={`hidden size-10 shrink-0 place-items-center rounded-full sm:grid ${map.cls}`} title={map.label}>
      <map.Icon className="size-5" aria-label={map.label} />
    </span>
  );
}

function MakeReport() {
  const router = useRouter();
  const toast = useToast();
  const clients = useClientOptions();
  const [clientId, setClientId] = useState("");
  const [period, setPeriod] = useState<Period>("last_month");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const list = clients.data ?? [];
  // One client is the common case: pick it for them.
  const chosen = clientId || (list.length === 1 ? list[0].id : "");

  async function make(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const p = periodOf(period);
      const name = list.find((c) => c.id === chosen)?.name;
      const r = await api<Report>("/reports", {
        body: {
          kind: chosen ? "client" : period === "last7" ? "weekly" : "monthly",
          title: `${name ?? "All clients"}: ${p.words}`.slice(0, 200),
          client_id: chosen || null,
          project_id: null,
          period_start: p.start.toISOString(),
          period_end: p.end.toISOString(),
          generate: true,
        },
      });
      toast({ kind: "success", title: "Your report is ready", description: "Download it or get a link for your client." });
      router.push(`/app/reports/${r.data.id}`);
    } catch (x) {
      setErr(x);
      setBusy(false);
    }
  }

  return (
    <SoftCard className="p-0">
      <form onSubmit={make} className="p-5 sm:p-6">
        <p className="flex items-center gap-2 text-[18px] font-semibold text-ink">
          <Sparkles className="size-5 text-accent" aria-hidden /> Make a report for a client
        </p>
        <p className="mt-1 text-[14.5px] text-muted">Pick who it&apos;s for and which period. We do the rest in a few seconds.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
          <Field label="Who is it for?">
            {(p) => (
              <Select {...p} value={chosen} onChange={(e) => setClientId(e.target.value)} disabled={clients.loading}>
                <option value="">{clients.loading ? "Loading clients…" : "All clients together"}</option>
                {list.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Which period?">
            {(p) => (
              <Select {...p} value={period} onChange={(e) => setPeriod(e.target.value as Period)}>
                {PERIODS.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Button type="submit" loading={busy} className="h-10">
            Make the report
          </Button>
        </div>
        {err != null && (
          <div className="mt-3">
            {err instanceof ApiError && err.status === 402 ? <UpgradeNotice error={err} /> : <FormError error={err} />}
          </div>
        )}
      </form>
    </SoftCard>
  );
}

/* ------------------------------------------------------------------ detail */

export function SimpleReportDetail() {
  const { reportId } = useParams<{ reportId: string }>();
  const toast = useToast();
  const { can } = useSession();
  const { showDetailedHere } = useViewMode();
  const res = useApi<Report>(`/reports/${reportId}`);
  const [busy, setBusy] = useState<"pdf" | "regen" | null>(null);
  const [shareOpen, setShareOpen] = useState(false);
  const back = { href: "/app/reports", label: "All reports" };

  if (!res.data) {
    return (
      <SimplePage title="Report" intro="Loading the report…" back={back}>
        {res.error ? (
          <SoftCard>
            {res.error instanceof ApiError && res.error.status === 404 ? (
              <p className="text-[15px] text-muted">This report doesn&apos;t exist any more. It may have been deleted.</p>
            ) : (
              <ErrorState error={res.error} onRetry={res.reload} />
            )}
          </SoftCard>
        ) : (
          <SimpleSkeleton rows={2} />
        )}
      </SimplePage>
    );
  }

  const r = res.data;
  const manage = can("manage");
  const ready = r.status === "ready" && !!r.data && !("error" in (r.data as object));
  const s = r.summary;

  const pdf = async () => {
    setBusy("pdf");
    try {
      await download(`/reports/${r.id}/pdf`, pdfName(r));
    } catch (e) {
      toast({ kind: "error", title: "Download failed", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(null);
    }
  };
  const regenerate = async () => {
    setBusy("regen");
    try {
      const out = await api<Report>(`/reports/${r.id}/generate`, { method: "POST" });
      res.setData(out.data);
      toast({ kind: "success", title: "Report updated", description: "It now includes the latest checks." });
    } catch (e) {
      toast({ kind: "error", title: "Couldn't update the report", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(null);
    }
  };

  const facts: { ok: boolean | null; text: string }[] = s
    ? [
        { ok: s.uptime_pct == null ? null : s.uptime_pct >= 99.5, text: s.total_checks ? `The APIs worked ${pctText(s.uptime_pct)} of the time` : "We didn't run any checks in this period" },
        {
          ok: s.incidents === 0,
          text: s.incidents === 0 ? "Nothing broke" : `${plural(s.incidents, "problem")}${s.resolved_incidents === s.incidents ? (s.incidents === 1 ? ", fixed" : ", all fixed") : `, ${s.resolved_incidents} fixed`}`,
        },
        ...(s.downtime_seconds > 0 ? [{ ok: false, text: downtimeWords(s.downtime_seconds).replace(/^./, (c) => c.toUpperCase()) }] : []),
        ...(s.avg_latency_ms != null ? [{ ok: null, text: `On average they answered in ${secondsText(s.avg_latency_ms)}` }] : []),
        ...(s.slowest_api ? [{ ok: null, text: `Slowest: ${s.slowest_api.name} (${secondsText(s.slowest_api.avg_latency_ms)} on average)` }] : []),
        { ok: null, text: `${plural(s.monitors, "API")} checked ${s.total_checks.toLocaleString("en-US")} times` },
      ]
    : [];

  return (
    <SimplePage
      title={`${r.client_name ?? "All clients"} report`}
      intro={<>For {periodWords(r)}. This is a snapshot: the numbers won&apos;t change unless you update it.</>}
      back={back}
      actions={
        <>
          {manage && ready && (
            <Button variant="secondary" onClick={() => setShareOpen(true)}>
              <Link2 className="size-4" aria-hidden /> Get a link
            </Button>
          )}
          <Button onClick={pdf} loading={busy === "pdf"} disabled={!ready}>
            <Download className="size-4" aria-hidden /> Download PDF
          </Button>
        </>
      }
    >
      {!ready ? (
        <SoftCard tone="warn" className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
          <AlertTriangle className="size-6 shrink-0 text-[#a86513]" aria-hidden />
          <p className="flex-1 text-[15px] text-ink">{r.status === "failed" ? "Something went wrong while making this report." : "This report hasn't been made yet."}</p>
          {manage && (
            <Button onClick={regenerate} loading={busy === "regen"}>
              Try again
            </Button>
          )}
        </SoftCard>
      ) : (
        <>
          <SoftCard>
            <p className="text-[17px] font-semibold text-ink">In short</p>
            <ul className="mt-2 grid gap-x-6 sm:grid-cols-2">
              {facts.map((f) => (
                <li key={f.text} className="flex items-start gap-2.5 py-1.5 text-[15px] text-ink">
                  {f.ok === true ? (
                    <CheckCircle2 className="mt-0.5 size-[18px] shrink-0 text-ok" aria-hidden />
                  ) : f.ok === false ? (
                    <AlertTriangle className="mt-0.5 size-[18px] shrink-0 text-[#a86513]" aria-hidden />
                  ) : (
                    <span className="mt-2 size-1.5 shrink-0 rounded-full bg-[#b6bcc8]" aria-hidden />
                  )}
                  {f.text}
                </li>
              ))}
            </ul>
            <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line pt-3 text-[13.5px] text-muted">
              <span>Made {r.generated_at ? fmtDate(r.generated_at) : "—"}</span>
              {manage && (
                <button type="button" onClick={regenerate} disabled={busy === "regen"} className="inline-flex items-center gap-1 font-medium text-accent hover:underline disabled:opacity-60">
                  <RefreshCw className={`size-3.5 ${busy === "regen" ? "animate-spin" : ""}`} aria-hidden /> Update with latest data
                </button>
              )}
              <button type="button" onClick={showDetailedHere} className="font-medium text-accent hover:underline">
                Manage links and more
              </button>
            </p>
          </SoftCard>

          <Section title="What your client sees" sub="The PDF and the shared link look like this.">
            {r.data && <ReportView data={r.data} />}
          </Section>
        </>
      )}
      <ShareModal open={shareOpen} reportId={r.id} onClose={() => setShareOpen(false)} onCreated={res.reload} />
    </SimplePage>
  );
}
