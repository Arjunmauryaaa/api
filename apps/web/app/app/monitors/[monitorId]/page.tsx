"use client";
import { ByViewMode } from "@/components/app/view-mode";
import { SimpleMonitor } from "@/components/app/simple/monitor";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { AlertOctagon, Archive, ArrowRight, Pause, Pencil, Play, Zap } from "lucide-react";
import { useState } from "react";
import { api, ApiError, useApi } from "@/lib/api";
import { fmtDateTime, fmtInterval, fmtMs, fmtPct, timeAgo } from "@/lib/format";
import type { CheckResult, MonitorDetail, MonitorFailureInfo, Stats } from "@/lib/types";
import { WhyFailingPanel } from "@/components/app/monitoring/diagnosis";
import { Button, ButtonLink } from "@/components/ui/button";
import { MethodTag, StatusBadge, StatusDot, Tag } from "@/components/ui/status";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { ConfirmDialog, ErrorState, FormError, PageHeader, RangePicker, SkeletonBlock, Stat, StatRow, Tabs, type RangeValue } from "@/components/app/ui";
import { ChartSkeleton, LatencyChart, OutcomesChart } from "@/components/app/monitoring/charts";
import { OUTCOME_LABEL, envLabel, useSubscription } from "@/components/app/monitoring/common";
import { HistoryTab, reasonOf } from "@/components/app/monitoring/monitor-detail/history-tab";
import { ResponsesTab } from "@/components/app/monitoring/monitor-detail/responses-tab";
import { SettingsTab } from "@/components/app/monitoring/monitor-detail/settings-tab";
import { ValidationTab } from "@/components/app/monitoring/monitor-detail/validation-tab";
import { MonitorAnalyticsTab } from "@/components/app/analytics/monitor-analytics";
import { NeedsCredentialsCallout, SetupStepNote } from "@/components/app/import/needs-credentials";
import { ReliabilityNotes } from "@/components/app/monitoring/reliability-notes";
import { locationsLabel } from "@/lib/reliability";
import { WriteConfirmDialog, WriteHeldCallout, needsWriteConfirm } from "@/components/app/monitoring/write-guard";

type TabId = "overview" | "analytics" | "history" | "validation" | "responses" | "settings";
const RANGE_LABEL: Record<RangeValue, string> = { "24h": "24 hours", "7d": "7 days", "30d": "30 days", "90d": "90 days" };

function DetailedMonitorDetailPage() {
  const { monitorId } = useParams<{ monitorId: string }>();
  const router = useRouter();
  const toast = useToast();
  const { can } = useSession();
  // `?tab=analytics` deep-links into the analytics tab (from /app/analytics lists).
  const [tab, setTab] = useState<TabId>(() => {
    const t = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("tab") : null;
    return t && ["analytics", "history", "validation", "responses", "settings"].includes(t) ? (t as TabId) : "overview";
  });
  const [range, setRange] = useState<RangeValue>("24h");
  const [busy, setBusy] = useState<null | "pause" | "resume" | "run">(null);
  const [actionError, setActionError] = useState<unknown>(null);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [writeOpen, setWriteOpen] = useState(false);
  const [historyKey, setHistoryKey] = useState(0);

  const detail = useApi<MonitorDetail>(`/monitors/${monitorId}`, undefined, { refreshMs: 30000 });
  const stats = useApi<Stats>(`/monitors/${monitorId}/statistics`, { range }, { refreshMs: 60000 });
  const sub = useSubscription();
  const m = detail.data;
  const canManage = can("manage");

  async function pauseResume(action: "pause" | "resume") {
    if (action === "resume" && m && needsWriteConfirm(m)) return setWriteOpen(true); // a write request needs its own "yes"
    setBusy(action);
    setActionError(null);
    try {
      const r = await api(`/monitors/${monitorId}/${action}`, { method: "POST" });
      toast({ kind: "success", title: action === "pause" ? "Monitor paused" : "Monitor resumed", description: r.message });
      detail.reload();
    } catch (e) {
      setActionError(e);
      toast({ kind: "error", title: `Couldn't ${action} the monitor`, description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function runNow() {
    setBusy("run");
    setActionError(null);
    try {
      const r = await api<CheckResult>(`/monitors/${monitorId}/run-now`, { method: "POST" });
      const c = r.data;
      const summary = [OUTCOME_LABEL[c.outcome], c.status_code != null ? String(c.status_code) : null, fmtMs(c.latency_ms)].filter(Boolean).join(" · ");
      const reason = reasonOf(c);
      toast({
        kind: c.outcome === "up" ? "success" : c.outcome === "down" ? "error" : "info",
        title: `Check completed: ${summary}`,
        description: c.outcome === "up" ? undefined : reason ?? undefined,
      });
      detail.reload();
      stats.reload();
      setHistoryKey((k) => k + 1);
    } catch (e) {
      setActionError(e);
      toast({ kind: "error", title: "Couldn't run the check", description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  async function archive() {
    try {
      const r = await api(`/monitors/${monitorId}`, { method: "DELETE" });
      toast({ kind: "success", title: "Monitor archived", description: r.message });
      router.push("/app/monitors");
    } catch (e) {
      setActionError(e);
      throw e; // keeps the confirm dialog open with the error
    }
  }

  if (detail.error && !m) {
    return (
      <div>
        <PageHeader title="Monitor" back={{ href: "/app/monitors", label: "API Monitors" }} />
        <div className="surface-elevated rounded-[12px] border border-line">
          {detail.error instanceof ApiError && detail.error.status === 404 ? (
            <ErrorState error={new Error("This monitor doesn't exist, was archived, or you don't have access to it.")} />
          ) : (
            <ErrorState error={detail.error} onRetry={detail.reload} />
          )}
        </div>
      </div>
    );
  }

  if (!m) {
    return (
      <div aria-busy aria-label="Loading monitor">
        <SkeletonBlock className="mb-3 h-3.5 w-28" />
        <SkeletonBlock className="mb-2 h-7 w-72" />
        <SkeletonBlock className="mb-6 h-4 w-96 max-w-full" />
        <SkeletonBlock className="mb-6 h-[74px] w-full rounded-[10px]" />
        <div className="grid gap-5 lg:grid-cols-2">
          <ChartSkeleton />
          <ChartSkeleton />
        </div>
      </div>
    );
  }

  const s = stats.data;
  const tabs: { id: TabId; label: string }[] = [
    { id: "overview", label: "Overview" },
    { id: "analytics", label: "Analytics" },
    { id: "history", label: "Check history" },
    { id: "validation", label: "Response validation" },
    { id: "responses", label: "Response history" },
    { id: "settings", label: "Settings" },
  ];

  return (
    <div>
      <PageHeader
        back={{ href: "/app/monitors", label: "API Monitors" }}
        eyebrow={
          <div className="flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted">
            <Link href={`/app/clients/${m.client_id}`} className="hover:text-ink hover:underline">
              {m.client_name ?? "Client"}
            </Link>
            <span aria-hidden>/</span>
            <Link href={`/app/projects/${m.project_id}`} className="hover:text-ink hover:underline">
              {m.project_name ?? "Project"}
            </Link>
            {m.environment && <Tag>{envLabel(m.environment)}</Tag>}
            {m.kind === "dependency" && <Tag>Third-party</Tag>}
          </div>
        }
        title={
          <span className="flex min-w-0 items-center gap-2.5">
            <StatusDot status={m.status} live />
            <span className="truncate">{m.name}</span>
            <StatusBadge status={m.status} className="shrink-0 align-middle" />
          </span>
        }
        description={
          <span className="flex min-w-0 items-center gap-2">
            <MethodTag method={m.method} />
            <span className="truncate font-mono text-[13px] text-ink" title={m.url}>
              {m.url}
            </span>
          </span>
        }
        actions={
          <>
            {can("monitor.run") && (
              <Button variant="secondary" size="sm" onClick={runNow} loading={busy === "run"} disabled={!!busy}>
                {busy !== "run" && <Zap className="size-3.5" />} Run check now
              </Button>
            )}
            {canManage && (
              <>
                <Button variant="secondary" size="sm" onClick={() => setTab("settings")}>
                  <Pencil className="size-3.5" /> Edit
                </Button>
                {m.is_paused ? (
                  <Button variant="secondary" size="sm" onClick={() => pauseResume("resume")} loading={busy === "resume"} disabled={!!busy}>
                    {busy !== "resume" && <Play className="size-3.5" />} Resume
                  </Button>
                ) : (
                  <Button variant="secondary" size="sm" onClick={() => pauseResume("pause")} loading={busy === "pause"} disabled={!!busy}>
                    {busy !== "pause" && <Pause className="size-3.5" />} Pause
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => setArchiveOpen(true)} className="text-bad hover:bg-bad-soft hover:text-bad">
                  <Archive className="size-3.5" /> Archive
                </Button>
              </>
            )}
          </>
        }
      />

      {actionError != null && (
        <div className="mb-4">
          <FormError error={actionError} />
        </div>
      )}
      {needsWriteConfirm(m) && (
        <div className="mb-4">
          <WriteHeldCallout monitor={m} canManage={canManage} onDone={detail.reload} />
        </div>
      )}
      <WriteConfirmDialog monitor={m} open={writeOpen} onClose={() => setWriteOpen(false)} onDone={detail.reload} />

      {m.setup_state && m.setup_state !== "ready" && (
        <div className="mb-5">
          <NeedsCredentialsCallout monitor={m} />
        </div>
      )}
      {m.setup_step && (
        <div className="mb-5">
          <SetupStepNote monitor={m} />
        </div>
      )}

      {m.active_incident && (
        <div role="status" className="mb-5 flex flex-col gap-2 rounded-[10px] border border-[#f3c9c9] bg-bad-soft px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-2.5">
            <AlertOctagon className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden />
            <div className="min-w-0">
              <p className="truncate text-[13.5px] font-semibold text-ink">{m.active_incident.title}</p>
              <p className="text-[12.5px] text-muted">
                <span className="capitalize">{m.active_incident.status}</span> · started {timeAgo(m.active_incident.started_at)} ({fmtDateTime(m.active_incident.started_at)})
              </p>
            </div>
          </div>
          <ButtonLink href={`/app/incidents/${m.active_incident.id}`} variant="secondary" size="sm" className="shrink-0">
            View incident <ArrowRight className="size-3.5" />
          </ButtonLink>
        </div>
      )}

      <ReliabilityNotes monitor={m} />

      <WhyFailingPanel lastFailure={(m as MonitorDetail & MonitorFailureInfo).last_failure} onEditChecks={canManage ? () => setTab("settings") : undefined} />

      <StatRow className="mb-6">
        <Stat label="Current status" value={<StatusBadge status={m.status} className="font-sans text-[13px]" />} sub={m.consecutive_failures > 0 ? `${m.consecutive_failures} consecutive failure${m.consecutive_failures === 1 ? "" : "s"}` : m.last_error ?? undefined} />
        <Stat
          label={`Uptime (${RANGE_LABEL[range]})`}
          value={s ? fmtPct(s.uptime_pct) : stats.error ? "—" : <span className="skeleton inline-block h-6 w-20 align-middle" aria-hidden />}
          tone={s?.uptime_pct == null ? undefined : s.uptime_pct >= 99.5 ? "ok" : s.uptime_pct >= 95 ? "warn" : "bad"}
          sub={s ? `${s.total_checks.toLocaleString()} checks` : undefined}
        />
        <Stat label="Avg response" value={s ? fmtMs(s.avg_latency_ms) : stats.error ? "—" : <span className="skeleton inline-block h-6 w-16 align-middle" aria-hidden />} sub={s ? `p95 ${fmtMs(s.p95_latency_ms)}` : undefined} />
        <Stat
          label="Last check"
          value={<span className="text-[18px]">{timeAgo(m.last_checked_at)}</span>}
          sub={m.last_checked_at ? fmtDateTime(m.last_checked_at, { second: "2-digit" }) : "No checks yet"}
        />
        <Stat
          label="Next check"
          value={<span className="text-[18px]">{m.is_paused ? "Paused" : m.next_check_at ? timeAgo(m.next_check_at) : "—"}</span>}
          sub={`Every ${fmtInterval(m.interval_seconds)}`}
        />
        <Stat
          label="Check locations"
          value={<span className="text-[16px]">{locationsLabel(m.check_locations)}</span>}
          sub={`${(m.check_locations?.regions ?? []).join(", ") || "primary"} · ${m.history_days}-day history`}
        />
      </StatRow>

      <Tabs tabs={tabs} value={tab} onChange={setTab} />

      <div role="tabpanel" aria-label={tabs.find((t) => t.id === tab)?.label}>
        {tab === "overview" && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-[13px] text-muted">
                {s ? (
                  <>
                    <span className="font-mono tabular-nums text-ink">{s.up}</span> up · <span className="font-mono tabular-nums text-ink">{s.degraded}</span> degraded ·{" "}
                    <span className="font-mono tabular-nums text-ink">{s.down}</span> down · <span className="font-mono tabular-nums text-ink">{s.incidents ?? 0}</span> incidents · max{" "}
                    <span className="font-mono tabular-nums text-ink">{fmtMs(s.max_latency_ms)}</span>
                  </>
                ) : (
                  " "
                )}
              </p>
              <RangePicker value={range} onChange={setRange} options={m.history_days >= 30 ? ["24h", "7d", "30d"] : ["24h", "7d"]} />
            </div>
            {stats.error && !s ? (
              <div className="surface-elevated rounded-[12px] border border-line">
                <ErrorState error={stats.error} onRetry={stats.reload} />
              </div>
            ) : !s ? (
              <div className="grid gap-5 lg:grid-cols-2">
                <ChartSkeleton title="response time" />
                <ChartSkeleton title="check outcomes" />
              </div>
            ) : (
              <div className="grid gap-5 lg:grid-cols-2">
                <LatencyChart series={s.series} bucket={s.bucket} />
                <OutcomesChart series={s.series} bucket={s.bucket} />
              </div>
            )}
          </div>
        )}
        {tab === "analytics" && <MonitorAnalyticsTab monitorId={m.id} />}
        {tab === "history" && <HistoryTab key={historyKey} monitorId={m.id} />}
        {tab === "validation" && <ValidationTab key={m.id} monitor={m} sub={sub.data} onSaved={detail.setData} onReload={detail.reload} />}
        {tab === "responses" && <ResponsesTab key={historyKey} monitorId={m.id} />}
        {tab === "settings" && <SettingsTab key={m.id} monitor={m} sub={sub.data} canManage={canManage} onSaved={detail.setData} />}
      </div>

      <ConfirmDialog
        open={archiveOpen}
        onClose={() => setArchiveOpen(false)}
        onConfirm={archive}
        danger
        title={`Archive ${m.name}?`}
        confirmLabel="Archive monitor"
        description={
          <>
            Checks stop immediately and any open incident for this monitor is closed. Its history is kept for reports. Archived monitors no longer count towards your plan&apos;s monitor limit.
          </>
        }
      />
    </div>
  );
}

/** Simple mode (plain-English) by default; the full technical page in Detailed mode. */
export default function MonitorDetailPage() {
  return <ByViewMode simple={<SimpleMonitor />} detailed={<DetailedMonitorDetailPage />} />;
}
