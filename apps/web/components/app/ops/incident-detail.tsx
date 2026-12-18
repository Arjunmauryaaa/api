"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  AlertOctagon,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  Eye,
  MessageSquare,
  RefreshCw,
  Search,
  Archive,
  CircleDot,
  Shuffle,
} from "lucide-react";
import { api, ApiError, useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtDateTime } from "@/lib/format";
import type { DiagnosisWho, Incident, IncidentCauseInfo } from "@/lib/types";
import { DiagnosisBody, WhoChip } from "@/components/app/monitoring/diagnosis";
import { Button } from "@/components/ui/button";
import { Field, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Tag } from "@/components/ui/status";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { Card, ErrorState, FormError, PageHeader, SkeletonBlock } from "@/components/app/ui";
import { SuccessBurst } from "@/components/motion/celebrate";
import { AnimatePresence, motion } from "motion/react";
import { useNow } from "./hooks";
import { IncidentDuration } from "./incidents";
import { ActivePulse, IncidentStatusBadge, InfoList, isActive } from "./shared";

type Action = "acknowledge" | "investigating" | "resolve" | "close";
const ACTION_LABEL: Record<Action, string> = {
  acknowledge: "Acknowledge",
  investigating: "Mark investigating",
  resolve: "Resolve",
  close: "Close",
};

export function IncidentDetail() {
  const { incidentId } = useParams<{ incidentId: string }>();
  const { can } = useSession();
  const toast = useToast();
  const res = useApi<Incident>(`/incidents/${incidentId}`, undefined, { refreshMs: 15000 });
  const now = useNow(1000);
  const [busy, setBusy] = useState<Action | null>(null);
  const [resolveOpen, setResolveOpen] = useState(false);
  const [actionError, setActionError] = useState<unknown>(null);
  // Celebrate (subtly) when this incident goes from active to resolved while the page is open.
  const [celebrate, setCelebrate] = useState(false);
  const prevStatus = useRef<string | null>(null);
  const status = res.data?.status ?? null;
  useEffect(() => {
    const was = prevStatus.current;
    prevStatus.current = status;
    if (was && isActive(was as Incident["status"]) && status === "resolved") {
      setCelebrate(true);
      const t = setTimeout(() => setCelebrate(false), 6000);
      return () => clearTimeout(t);
    }
  }, [status]);

  if (res.loading && !res.data) {
    return (
      <div aria-busy>
        <SkeletonBlock className="mb-3 h-4 w-24" />
        <SkeletonBlock className="mb-8 h-8 w-80 max-w-full" />
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
          <SkeletonBlock className="h-80" />
          <SkeletonBlock className="h-80" />
        </div>
      </div>
    );
  }
  if (res.error || !res.data) {
    const notFound = res.error instanceof ApiError && res.error.status === 404;
    return (
      <div>
        <PageHeader title="Incident" back={{ href: "/app/incidents", label: "Incidents" }} />
        <Card>
          {notFound ? (
            <div className="py-10 text-center">
              <p className="text-[14px] font-medium text-ink">Incident not found</p>
              <p className="mt-1 text-[13px] text-muted">It may belong to another workspace or a client you can&apos;t access.</p>
            </div>
          ) : (
            <ErrorState error={res.error} onRetry={res.reload} />
          )}
        </Card>
      </div>
    );
  }

  const i = res.data;
  const active = isActive(i.status);
  const canUpdate = can("incident.update");

  const run = async (a: Action, note?: string) => {
    setBusy(a);
    setActionError(null);
    try {
      const r = await api<Incident>(`/incidents/${i.id}/${a}`, { method: "POST", body: note ? { note } : {} });
      res.setData(r.data);
      toast({ kind: "success", title: `Incident ${r.data.status}` });
      return true;
    } catch (e) {
      setActionError(e);
      toast({ kind: "error", title: `Couldn't ${ACTION_LABEL[a].toLowerCase()}`, description: e instanceof Error ? e.message : undefined });
      return false;
    } finally {
      setBusy(null);
    }
  };

  const actions: React.ReactNode[] = [];
  if (canUpdate) {
    if (i.status === "open")
      actions.push(
        <Button key="ack" variant="secondary" size="sm" loading={busy === "acknowledge"} onClick={() => run("acknowledge")}>
          <Eye className="size-3.5" aria-hidden /> Acknowledge
        </Button>,
      );
    if (i.status === "open" || i.status === "acknowledged")
      actions.push(
        <Button key="inv" variant="secondary" size="sm" loading={busy === "investigating"} onClick={() => run("investigating")}>
          <Search className="size-3.5" aria-hidden /> Mark investigating
        </Button>,
      );
    if (active)
      actions.push(
        <Button key="res" size="sm" onClick={() => setResolveOpen(true)}>
          <CheckCircle2 className="size-3.5" aria-hidden /> Resolve
        </Button>,
      );
    if (i.status === "resolved")
      actions.push(
        <Button key="close" variant="secondary" size="sm" loading={busy === "close"} onClick={() => run("close")}>
          <Archive className="size-3.5" aria-hidden /> Close
        </Button>,
      );
  }

  return (
    <div>
      <PageHeader
        back={{ href: "/app/incidents", label: "Incidents" }}
        eyebrow={
          <div className="flex flex-wrap items-center gap-2">
            <IncidentStatusBadge status={i.status} />
            <Tag className={i.severity === "major" ? "text-bad" : undefined}>{i.severity === "major" ? "Major" : "Minor"}</Tag>
            <Tag>{i.cause.replace(/_/g, " ")}</Tag>
          </div>
        }
        title={
          <span className="flex items-center gap-3">
            <ActivePulse active={active} className="size-2.5" />
            <span className="truncate">{i.title}</span>
          </span>
        }
        description={
          <span>
            {i.client_name ?? "—"} · {i.project_name ?? "—"} ·{" "}
            <span className="font-mono text-[13px] tabular-nums">
              {active ? "ongoing for " : "lasted "}
              <IncidentDuration incident={i} now={now} />
            </span>
          </span>
        }
        actions={actions.length ? actions : undefined}
      />
      <AnimatePresence>
        {celebrate && (
          <motion.div
            initial={{ opacity: 0, y: -8, height: 0 }}
            animate={{ opacity: 1, y: 0, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            className="mb-4 overflow-hidden"
          >
            <div className="flex items-center gap-3 rounded-[12px] border border-ok/25 bg-ok-soft px-4 py-3">
              <SuccessBurst show size={36} />
              <div>
                <p className="text-[14px] font-semibold text-ok">Incident resolved</p>
                <p className="text-[12.5px] text-[#0f6b49]">The monitor is healthy again. Notifications for the recovery are on their way.</p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
      {actionError ? (
        <div className="mb-4">
          <FormError error={actionError} />
        </div>
      ) : null}

      <RootCausePanel incident={i as Incident & IncidentCauseInfo} active={active} />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="order-2 flex min-w-0 flex-col gap-5 lg:order-1">
          <Card
            title="Timeline"
            action={
              <button onClick={res.reload} className="inline-flex items-center gap-1 text-[12.5px] text-muted hover:text-ink" aria-label="Refresh timeline">
                <RefreshCw className={cn("size-3.5", res.loading && "animate-spin")} aria-hidden /> Refresh
              </button>
            }
          >
            <Timeline items={i.timeline ?? []} />
            {canUpdate && <CommentBox incidentId={i.id} onDone={(d) => res.setData(d)} />}
          </Card>
        </div>

        <div className="order-1 flex min-w-0 flex-col gap-5 lg:order-2">
          <Card title="Details" pad={false} emphasis={active ? "bad" : undefined}>
            <div className="px-4 py-1">
              <InfoList
                items={[
                  { label: "Client", value: i.client_name ?? "—" },
                  { label: "Project", value: i.project_name ?? "—" },
                  {
                    label: "Monitor",
                    value: (
                      <Link href={`/app/monitors/${i.monitor_id}`} className="inline-flex items-center gap-1 font-medium text-accent hover:underline">
                        {i.monitor_name ?? "View monitor"} <ArrowUpRight className="size-3.5" aria-hidden />
                      </Link>
                    ),
                  },
                  { label: "Started", value: fmtDateTime(i.started_at, { year: "numeric", second: "2-digit" }), mono: true },
                  { label: "Acknowledged", value: i.acknowledged_at ? `${fmtDateTime(i.acknowledged_at, { year: "numeric", second: "2-digit" })}${i.acknowledged_by_name ? ` by ${i.acknowledged_by_name}` : ""}` : "—", mono: true },
                  { label: "Ended", value: i.resolved_at ? fmtDateTime(i.resolved_at, { year: "numeric", second: "2-digit" }) : "Ongoing", mono: true },
                  { label: "Duration", value: <IncidentDuration incident={i} now={now} />, mono: true },
                  { label: "Failed checks", value: i.failure_count, mono: true },
                ]}
              />
            </div>
          </Card>
          <Card title="Failure reason">
            <p className="font-mono text-[12.5px] leading-relaxed text-ink">{i.last_failure_reason ?? "No reason recorded."}</p>
            {i.failed_rules.length > 0 && (
              <>
                <p className="mt-4 text-[12px] font-medium text-muted">Failed validation rules</p>
                <ul className="mt-2 divide-y divide-line rounded-[8px] border border-line">
                  {i.failed_rules.map((f, idx) => (
                    <li key={idx} className="px-3 py-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <Tag>{f.rule}</Tag>
                        {f.path && <code className="font-mono text-[12px] text-muted">{f.path}</code>}
                      </div>
                      <p className="mt-1 text-[13px] text-ink">{f.message}</p>
                    </li>
                  ))}
                </ul>
              </>
            )}
            {i.resolution_note && (
              <>
                <p className="mt-4 text-[12px] font-medium text-muted">Resolution note</p>
                <p className="mt-1 whitespace-pre-wrap text-[13.5px] text-ink">{i.resolution_note}</p>
              </>
            )}
          </Card>
        </div>
      </div>

      <ResolveModal
        open={resolveOpen}
        onClose={() => setResolveOpen(false)}
        onResolve={async (note) => {
          if (await run("resolve", note)) setResolveOpen(false);
        }}
        busy={busy === "resolve"}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ timeline */
type TItem = NonNullable<Incident["timeline"]>[number];

function iconFor(t: TItem) {
  if (t.type === "comment") return { Icon: MessageSquare, cls: "text-info bg-info-soft" };
  if (t.type === "notification") {
    const failed = /failed|pending/.test(t.message);
    return { Icon: Bell, cls: failed ? "text-[#a86513] bg-warn-soft" : "text-muted bg-[#eef0f4]" };
  }
  switch (t.kind) {
    case "cause_changed":
      return { Icon: Shuffle, cls: "text-[#a86513] bg-warn-soft" };
    case "opened":
      return { Icon: AlertOctagon, cls: "text-bad bg-bad-soft" };
    case "resolved":
      return { Icon: CheckCircle2, cls: "text-ok bg-ok-soft" };
    case "acknowledged":
      return { Icon: Eye, cls: "text-[#a86513] bg-warn-soft" };
    case "investigating":
      return { Icon: Search, cls: "text-info bg-info-soft" };
    case "closed":
      return { Icon: Archive, cls: "text-muted bg-[#eef0f4]" };
    default:
      return { Icon: CircleDot, cls: "text-muted bg-[#eef0f4]" };
  }
}

function label(t: TItem) {
  if (t.type === "comment") return "Comment";
  if (t.type === "notification") return `Notification · ${t.kind}`;
  return t.kind.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
}

function Timeline({ items }: { items: TItem[] }) {
  if (!items.length) return <p className="py-6 text-center text-[13px] text-muted">No timeline entries yet.</p>;
  return (
    <ol className="relative">
      {items.map((t, idx) => {
        const { Icon, cls } = iconFor(t);
        const last = idx === items.length - 1;
        return (
          <li key={idx} className="relative flex gap-3.5 pb-5 last:pb-1">
            {!last && <span className="absolute left-[13px] top-8 bottom-0 w-px bg-line" aria-hidden />}
            <span className={cn("relative grid size-[27px] shrink-0 place-items-center rounded-full", cls)} aria-hidden>
              <Icon className="size-3.5" />
            </span>
            <div className="min-w-0 flex-1 pt-0.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <p className="text-[13px] font-medium text-ink">
                  {label(t)}
                  {t.actor && <span className="font-normal text-muted"> · {t.actor}</span>}
                </p>
                <time dateTime={t.at} className="font-mono text-[11.5px] tabular-nums text-muted">
                  {fmtDateTime(t.at, { second: "2-digit" })}
                </time>
              </div>
              <p
                className={cn(
                  "mt-1 whitespace-pre-wrap break-words text-[13px] leading-relaxed",
                  t.type === "comment" ? "rounded-[8px] border border-line bg-bg px-3 py-2 text-ink" : "text-muted",
                )}
              >
                {t.message}
              </p>
              {t.cause?.who && (
                <div className="mt-1.5">
                  <WhoChip who={t.cause.who as DiagnosisWho} />
                </div>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function CommentBox({ incidentId, onDone }: { incidentId: string; onDone: (i: Incident) => void }) {
  const toast = useToast();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<Incident>(`/incidents/${incidentId}/comments`, { body: { body: body.trim() } });
      onDone(r.data);
      setBody("");
      toast({ kind: "success", title: "Comment added" });
    } catch (err) {
      setError(err instanceof ApiError && err.fieldErrors.body ? new Error(err.fieldErrors.body) : err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form onSubmit={submit} className="mt-4 border-t border-line pt-4">
      <Field label="Add a comment" hint="Visible to everyone in this workspace.">
        {(p) => <Textarea {...p} rows={3} maxLength={5000} value={body} onChange={(e) => setBody(e.target.value)} placeholder="What did you find?" />}
      </Field>
      {error ? (
        <div className="mt-2">
          <FormError error={error} />
        </div>
      ) : null}
      <div className="mt-3 flex justify-end">
        <Button type="submit" size="sm" variant="secondary" loading={busy} disabled={!body.trim()}>
          Comment
        </Button>
      </div>
    </form>
  );
}

function ResolveModal({ open, onClose, onResolve, busy }: { open: boolean; onClose: () => void; onResolve: (note?: string) => void; busy: boolean }) {
  const [note, setNote] = useState("");
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Resolve incident"
      description="Resolving resets the failure streak. If the API is still failing, a fresh incident opens after the threshold."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button loading={busy} onClick={() => onResolve(note.trim() || undefined)}>
            Resolve incident
          </Button>
        </>
      }
    >
      <Field label="Resolution note" hint="Optional. Saved on the incident and its timeline.">
        {(p) => <Textarea {...p} rows={4} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Root cause and fix…" />}
      </Field>
    </Modal>
  );
}

/* ------------------------------------------------------------------ root cause */
function RootCausePanel({ incident, active }: { incident: Incident & IncidentCauseInfo; active: boolean }) {
  const root = incident.root_cause;
  const latest = incident.latest_cause;
  if (!root) return null;
  return (
    <section aria-labelledby="root-cause-title" className={cn("mb-5 rounded-[12px] border px-4 py-4 sm:px-5", active ? "border-[#f3c9c9] bg-[#fffafa]" : "border-line bg-surface")}>
      <p className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-bad">
        <AlertOctagon className="size-3.5" aria-hidden /> <span id="root-cause-title">Root cause</span>
      </p>
      <h2 className="mt-1 mb-3 text-[16px] font-semibold leading-snug text-ink">{root.headline}</h2>
      <DiagnosisBody d={root} compact={!!latest} />
      {latest && (
        <div className="mt-4 border-t border-line pt-4">
          <p className="flex items-center gap-1.5 text-[12px] font-semibold uppercase tracking-wide text-[#a86513]">
            <Shuffle className="size-3.5" aria-hidden /> {active ? "Cause changed, now" : "Latest cause before recovery"}
          </p>
          <h3 className="mt-1 mb-3 text-[15px] font-semibold leading-snug text-ink">{latest.headline}</h3>
          <DiagnosisBody d={latest} />
        </div>
      )}
    </section>
  );
}
