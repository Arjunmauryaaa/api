"use client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Archive, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { ApiError, api, useApi } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import type { Incident, MonitorSummary, Project } from "@/lib/types";
import { Button, ButtonLink } from "@/components/ui/button";
import { Tag } from "@/components/ui/status";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { ConfirmDialog, ErrorState, PageHeader, SkeletonBlock, Tabs, UpgradeNotice } from "@/components/app/ui";
import { envLabel } from "@/components/app/monitoring/common";
import { HealthBadge, InfoItem } from "@/components/app/monitoring/controls";
import { ProjectForm, ProjectFormModal } from "@/components/app/monitoring/project-form";
import { IncidentsPanel, MonitorsPanel, NoMonitorsEmpty } from "@/components/app/monitoring/tables";
import { ArchivedNotice, DeleteDialog, EntityOverview } from "@/components/app/monitoring/entities/shared";

type Tab = "overview" | "monitors" | "incidents" | "settings";

export default function ProjectDetailPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const router = useRouter();
  const toast = useToast();
  const { can } = useSession();
  const canManage = can("manage");
  const [tab, setTab] = useState<Tab>("overview");
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [statusError, setStatusError] = useState<unknown>(null);

  const project = useApi<Project>(`/projects/${projectId}`);
  const monitors = useApi<MonitorSummary[]>("/monitors", { project_id: projectId, page_size: 200 }, { refreshMs: 30000 });
  const incidents = useApi<Incident[]>(tab === "incidents" ? "/incidents" : null, { project_id: projectId, page_size: 50 });

  async function setStatus(status: "active" | "archived"): Promise<unknown> {
    setStatusError(null);
    try {
      const r = await api<Project>(`/projects/${projectId}`, { method: "PATCH", body: { status } });
      project.setData(r.data);
      toast({ kind: "success", title: status === "archived" ? "Project archived" : "Project restored", description: status === "archived" ? "Its monitors were paused." : undefined });
      monitors.reload();
    } catch (e) {
      setStatusError(e);
      if (!(e instanceof ApiError && e.status === 402)) toast({ kind: "error", title: "Couldn't update the project", description: (e as Error).message });
      return e;
    }
  }

  if (project.error) {
    return (
      <>
        <PageHeader title="Project" back={{ href: "/app/projects", label: "Projects" }} />
        <div className="surface-elevated rounded-[12px] border border-line">
          <ErrorState error={project.error} onRetry={project.reload} />
        </div>
      </>
    );
  }
  if (!project.data) {
    return (
      <div aria-busy aria-label="Loading project">
        <SkeletonBlock className="mb-3 h-4 w-24" />
        <SkeletonBlock className="mb-8 h-8 w-64" />
        <SkeletonBlock className="h-24 w-full rounded-[10px]" />
      </div>
    );
  }
  const p = project.data;
  const archived = p.status === "archived";
  const addMonitor = canManage ? (
    <ButtonLink href={`/app/monitors/new?project_id=${p.id}`} size="sm">
      <Plus className="size-3.5" /> Add monitor
    </ButtonLink>
  ) : undefined;

  return (
    <>
      <PageHeader
        back={{ href: "/app/projects", label: "Projects" }}
        eyebrow={
          <Link href={`/app/clients/${p.client_id}`} className="text-[12.5px] font-medium text-muted hover:text-ink hover:underline">
            {p.client_name ?? "Client"}
          </Link>
        }
        title={p.name}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <HealthBadge health={p.health} />
            <Tag>{envLabel(p.environment)}</Tag>
            {p.base_url && <span className="font-mono text-[12.5px]">{p.base_url}</span>}
          </span>
        }
        actions={
          <>
            {addMonitor}
            {canManage && (
              <>
                <Button variant="secondary" size="sm" onClick={() => setEditing(true)}>
                  <Pencil className="size-3.5" /> Edit
                </Button>
                {archived ? (
                  <Button variant="secondary" size="sm" onClick={() => setStatus("active")}>
                    Restore
                  </Button>
                ) : (
                  <Button variant="secondary" size="sm" onClick={() => setArchiving(true)}>
                    <Archive className="size-3.5" /> Archive
                  </Button>
                )}
                <Button variant="ghost" size="sm" onClick={() => setDeleting(true)} className="text-bad hover:text-bad">
                  <Trash2 className="size-3.5" /> Delete
                </Button>
              </>
            )}
          </>
        }
      />
      <UpgradeNotice error={statusError} className="mb-5" />
      {archived && (
        <ArchivedNotice canManage={canManage} onRestore={() => setStatus("active")}>
          This project is archived and hidden from active lists. Its monitors were paused when it was archived.
        </ArchivedNotice>
      )}

      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "monitors", label: `Monitors · ${p.monitors_count}` },
          { id: "incidents", label: p.active_incidents ? `Incidents · ${p.active_incidents} active` : "Incidents" },
          { id: "settings", label: "Settings" },
        ]}
      />

      <div role="tabpanel" aria-label={tab}>
        {tab === "overview" && (
          <div className="flex flex-col gap-5">
            <EntityOverview
              filter={{ project_id: p.id }}
              counts={[
                { label: "Monitors", value: p.monitors_count },
                { label: "Active incidents", value: p.active_incidents, tone: p.active_incidents ? "bad" : undefined },
              ]}
              monitors={monitors.data}
              loading={monitors.loading}
              error={monitors.error}
              reload={monitors.reload}
              empty={<NoMonitorsEmpty action={addMonitor} />}
            />
            <section className="surface-elevated rounded-[12px] border border-line p-4">
              <h2 className="mb-3 text-[14px] font-semibold text-ink">Details</h2>
              <dl className="grid gap-4 sm:grid-cols-4">
                <InfoItem label="Client">
                  <Link href={`/app/clients/${p.client_id}`} className="hover:underline">
                    {p.client_name ?? "—"}
                  </Link>
                </InfoItem>
                <InfoItem label="Environment">{envLabel(p.environment)}</InfoItem>
                <InfoItem label="Time zone">{p.timezone}</InfoItem>
                <InfoItem label="Created">{fmtDate(p.created_at)}</InfoItem>
              </dl>
              {p.description && <p className="mt-4 whitespace-pre-wrap border-t border-line pt-3 text-[13px] text-muted">{p.description}</p>}
            </section>
          </div>
        )}

        {tab === "monitors" && (
          <section className="surface-elevated rounded-[12px] border border-line">
            <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
              <h2 className="text-[14px] font-semibold text-ink">Monitors</h2>
              {addMonitor}
            </div>
            <MonitorsPanel
              data={monitors.data}
              loading={monitors.loading}
              error={monitors.error}
              reload={monitors.reload}
              hideClient
              hideProject
              empty={<NoMonitorsEmpty action={addMonitor} />}
            />
          </section>
        )}

        {tab === "incidents" && (
          <section className="surface-elevated rounded-[12px] border border-line">
            <IncidentsPanel data={incidents.data} loading={incidents.loading} error={incidents.error} reload={incidents.reload} />
          </section>
        )}

        {tab === "settings" && (
          <section className="max-w-2xl surface-elevated rounded-[12px] border border-line p-5">
            <h2 className="mb-4 text-[14px] font-semibold text-ink">Project details</h2>
            {!canManage && <p className="mb-4 text-[13px] text-muted">Only admins and owners can edit projects.</p>}
            <ProjectForm key={p.id} project={p} disabled={!canManage} onSaved={(n) => project.setData(n)} />
          </section>
        )}
      </div>

      <ProjectFormModal open={editing} onClose={() => setEditing(false)} project={p} onSaved={(n) => project.setData(n)} />
      <ConfirmDialog
        open={archiving}
        onClose={() => setArchiving(false)}
        onConfirm={async () => {
          const err = await setStatus("archived");
          if (err) throw err;
        }}
        title={`Archive ${p.name}?`}
        description="The project will be hidden from active lists and all of its monitors will be paused, so they stop running checks. You can restore it later and resume the monitors."
        confirmLabel="Archive project"
      />
      <DeleteDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        path={`/projects/${p.id}`}
        title={`Delete ${p.name}?`}
        description="This removes the project. Projects that still have monitors can't be deleted: archive or move their monitors first."
        onDeleted={() => router.push(p.client_id ? `/app/clients/${p.client_id}` : "/app/projects")}
      />
    </>
  );
}
