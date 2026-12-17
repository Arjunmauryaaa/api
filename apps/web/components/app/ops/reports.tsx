"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { FileBarChart, Plus } from "lucide-react";
import { api, ApiError, useApi } from "@/lib/api";
import { fmtDate, fmtDateTime, fmtPct } from "@/lib/format";
import type { Project, Report } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { StatusBadge } from "@/components/ui/status";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { Card, EmptyState, ErrorState, FormError, PageHeader, Pagination, SkeletonRows, TableWrap, Td, Th, UpgradeNotice } from "@/components/app/ui";
import { useClientOptions, useSubscription } from "./hooks";
import { FilterBar, FilterSelect, REPORT_KINDS } from "./shared";

export function ReportStatusBadge({ status }: { status: Report["status"] }) {
  if (status === "ready") return <StatusBadge status="operational" label="Ready" />;
  if (status === "failed") return <StatusBadge status="down" label="Failed" />;
  return <StatusBadge status="pending" label="Draft" />;
}

export function ReportsList() {
  const { can } = useSession();
  const [clientId, setClientId] = useState("");
  const [kind, setKind] = useState("");
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(false);
  const clients = useClientOptions(true);
  const sub = useSubscription();
  const list = useApi<Report[]>("/reports", { client_id: clientId || undefined, kind: kind || undefined, page, page_size: 50 });
  const rows = list.data ?? [];
  const featureMissing = sub.data && !sub.data.features.client_reports;

  return (
    <div>
      <PageHeader
        title="Reports"
        description="Client-ready reliability reports: uptime, incidents and response times for any period."
        actions={
          can("manage") ? (
            <Button onClick={() => setOpen(true)}>
              <Plus className="size-4" aria-hidden /> New report
            </Button>
          ) : undefined
        }
      />
      {featureMissing && (
        <UpgradeNotice
          className="mb-4"
          error={new ApiError(402, "FEATURE_NOT_IN_PLAN", `Client reports are not included in your ${sub.data?.plan_name} plan. Upgrade to generate and share them.`)}
        />
      )}
      <Card pad={false}>
        <FilterBar>
          <FilterSelect label="Client" value={clientId} onChange={(v) => { setClientId(v); setPage(1); }} className="min-w-[180px]">
            <option value="">All clients</option>
            {(clients.data ?? []).map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </FilterSelect>
          <FilterSelect label="Type" value={kind} onChange={(v) => { setKind(v); setPage(1); }}>
            <option value="">All types</option>
            {Object.entries(REPORT_KINDS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </FilterSelect>
        </FilterBar>
        {list.loading && !list.data ? (
          <SkeletonRows rows={5} cols={6} />
        ) : list.error ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : !rows.length ? (
          <EmptyState
            icon={FileBarChart}
            title={clientId || kind ? "No reports match these filters" : "No reports yet"}
            description={
              clientId || kind
                ? "Try another client or type."
                : "Generate a monthly reliability report for a client: uptime, incidents and response times, ready to send as a PDF or a link."
            }
            action={
              !clientId && !kind && can("manage") ? (
                <Button size="sm" onClick={() => setOpen(true)}>
                  <Plus className="size-3.5" aria-hidden /> New report
                </Button>
              ) : undefined
            }
          />
        ) : (
          <>
            <TableWrap>
              <thead className="border-b border-line bg-[#fbfbfc]">
                <tr>
                  <Th>Report</Th>
                  <Th>Client / Project</Th>
                  <Th>Period</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Uptime</Th>
                  <Th>Generated</Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map((r) => (
                  <tr key={r.id} className="group relative row-hover">
                    <Td className="min-w-[220px]">
                      <Link href={`/app/reports/${r.id}`} className="font-medium text-ink after:absolute after:inset-0 after:content-[''] group-focus-within:underline focus-visible:outline-none">
                        {r.title}
                      </Link>
                      <p className="text-[12.5px] text-muted">{REPORT_KINDS[r.kind] ?? r.kind}</p>
                    </Td>
                    <Td className="text-muted">
                      {r.client_name ?? "All clients"}
                      {r.project_name && <span className="block text-[12.5px]">{r.project_name}</span>}
                    </Td>
                    <Td className="whitespace-nowrap font-mono text-[12.5px] tabular-nums text-muted">
                      {fmtDate(r.period_start)} – {fmtDate(r.period_end)}
                    </Td>
                    <Td>
                      <ReportStatusBadge status={r.status} />
                    </Td>
                    <Td className="text-right font-mono text-[12.5px] tabular-nums">{fmtPct(r.summary?.uptime_pct ?? null, 2)}</Td>
                    <Td className="whitespace-nowrap font-mono text-[12.5px] tabular-nums text-muted">{fmtDateTime(r.generated_at)}</Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
            <Pagination meta={list.meta} onPage={setPage} />
          </>
        )}
      </Card>
      <NewReportModal open={open} onClose={() => setOpen(false)} />
    </div>
  );
}

/* ------------------------------------------------------------------ new report */
type Preset = "last7" | "last30" | "this_month" | "last_month" | "custom";
const PRESETS: { id: Preset; label: string }[] = [
  { id: "last7", label: "Last 7 days" },
  { id: "last30", label: "Last 30 days" },
  { id: "this_month", label: "This month" },
  { id: "last_month", label: "Last month" },
  { id: "custom", label: "Custom" },
];

function periodFor(p: Preset, from: string, to: string): { start: Date; end: Date } | null {
  const now = new Date();
  const day = 86400000;
  switch (p) {
    case "last7":
      return { start: new Date(now.getTime() - 7 * day), end: now };
    case "last30":
      return { start: new Date(now.getTime() - 30 * day), end: now };
    case "this_month":
      return { start: new Date(now.getFullYear(), now.getMonth(), 1), end: now };
    case "last_month":
      return { start: new Date(now.getFullYear(), now.getMonth() - 1, 1), end: new Date(now.getFullYear(), now.getMonth(), 1) };
    case "custom": {
      if (!from || !to) return null;
      const [fy, fm, fd] = from.split("-").map(Number);
      const [ty, tm, td] = to.split("-").map(Number);
      return { start: new Date(fy, fm - 1, fd), end: new Date(ty, tm - 1, td + 1) };
    }
  }
}

function NewReportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const clients = useClientOptions();
  const [kind, setKind] = useState("monthly");
  const [title, setTitle] = useState("");
  const [clientId, setClientId] = useState("");
  const [projectId, setProjectId] = useState("");
  const [preset, setPreset] = useState<Preset>("last_month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [fieldErr, setFieldErr] = useState<Record<string, string>>({});
  const projects = useApi<Project[]>(clientId ? "/projects" : null, { client_id: clientId, page_size: 200 });

  const period = useMemo(() => periodFor(preset, from, to), [preset, from, to]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const fe: Record<string, string> = {};
    if ((kind === "client" || kind === "project") && !clientId) fe.client_id = "Choose a client for this report type.";
    if (kind === "project" && !projectId) fe.project_id = "Choose a project.";
    if (!period) fe.period = "Choose a start and end date.";
    else if (period.end <= period.start) fe.period = "The end date must be after the start date.";
    setFieldErr(fe);
    if (Object.keys(fe).length || !period) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<Report>("/reports", {
        body: {
          kind,
          title: title.trim() || null,
          client_id: clientId || null,
          project_id: projectId || null,
          period_start: period.start.toISOString(),
          period_end: period.end.toISOString(),
          generate: true,
        },
      });
      toast({ kind: "success", title: "Report generated", description: r.data.title });
      onClose();
      router.push(`/app/reports/${r.data.id}`);
    } catch (err) {
      if (err instanceof ApiError) {
        const f = err.fieldErrors;
        if (Object.keys(f).length) {
          setFieldErr({ client_id: f.client_id, project_id: f.project_id, title: f.title, period: f[""] ?? f.period_start ?? f.period_end });
        }
        if (err.code === "CLIENT_REQUIRED") setFieldErr({ client_id: err.message });
        else if (err.code === "PROJECT_REQUIRED") setFieldErr({ project_id: err.message });
        else setError(err);
      } else setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="New report"
      description="We take a snapshot of the period now. Regenerate later to refresh it."
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="new-report" loading={busy}>
            Generate report
          </Button>
        </>
      }
    >
      <form id="new-report" onSubmit={submit} noValidate className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Report type">
            {(p) => (
              <Select
                {...p}
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value);
                  if (e.target.value === "weekly") setPreset("last7");
                  if (e.target.value === "monthly") setPreset("last_month");
                }}
              >
                {Object.entries(REPORT_KINDS).map(([k, l]) => (
                  <option key={k} value={k}>
                    {l}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Title" hint="Optional. Defaults to the report type." error={fieldErr.title}>
            {(p) => <Input {...p} value={title} maxLength={200} onChange={(e) => setTitle(e.target.value)} placeholder="March reliability report" />}
          </Field>
          <Field label="Client" error={fieldErr.client_id} required={kind === "client" || kind === "project"}>
            {(p) => (
              <Select
                {...p}
                value={clientId}
                onChange={(e) => {
                  setClientId(e.target.value);
                  setProjectId("");
                }}
              >
                <option value="">{kind === "client" || kind === "project" ? "Choose a client…" : "All clients"}</option>
                {(clients.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label="Project" error={fieldErr.project_id} required={kind === "project"} hint={!clientId ? "Choose a client first." : undefined}>
            {(p) => (
              <Select {...p} value={projectId} onChange={(e) => setProjectId(e.target.value)} disabled={!clientId || projects.loading}>
                <option value="">{projects.loading ? "Loading…" : "All projects"}</option>
                {(projects.data ?? []).map((pr) => (
                  <option key={pr.id} value={pr.id}>
                    {pr.name} · {pr.environment}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>

        <fieldset>
          <legend className="text-[13px] font-medium text-ink">Period</legend>
          <div role="radiogroup" aria-label="Period" className="mt-1.5 flex flex-wrap gap-1.5">
            {PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={preset === p.id}
                onClick={() => setPreset(p.id)}
                className={
                  preset === p.id
                    ? "h-8 rounded-[7px] border border-ink bg-ink px-3 text-[13px] font-medium text-white"
                    : "h-8 rounded-[7px] border border-line bg-surface px-3 text-[13px] font-medium text-muted hover:border-line-strong hover:text-ink"
                }
              >
                {p.label}
              </button>
            ))}
          </div>
          {preset === "custom" && (
            <div className="mt-3 grid gap-3 sm:grid-cols-2">
              <Field label="From">{(p) => <Input {...p} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}</Field>
              <Field label="To (inclusive)">{(p) => <Input {...p} type="date" value={to} onChange={(e) => setTo(e.target.value)} />}</Field>
            </div>
          )}
          {period && period.end > period.start && (
            <p className="mt-2 font-mono text-[12px] tabular-nums text-muted">
              {fmtDateTime(period.start.toISOString(), { year: "numeric" })} → {fmtDateTime(period.end.toISOString(), { year: "numeric" })}
            </p>
          )}
          {fieldErr.period && (
            <p role="alert" className="mt-1.5 text-[12px] text-bad">
              {fieldErr.period}
            </p>
          )}
          <p className="mt-2 text-[12px] text-muted">Periods older than your plan&apos;s history window start at the earliest data you have.</p>
        </fieldset>
        <FormError error={error} />
      </form>
    </Modal>
  );
}
