"use client";
import { ByViewMode } from "@/components/app/view-mode";
import { SimpleClient } from "@/components/app/simple/client";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { Archive, ExternalLink, FolderKanban, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { ApiError, api, useApi } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import type { Client, Incident, MonitorSummary, Project } from "@/lib/types";
import { Button, ButtonLink } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { ConfirmDialog, EmptyState, ErrorState, PageHeader, SkeletonBlock, Tabs, UpgradeNotice } from "@/components/app/ui";
import { ClientForm, ClientFormModal } from "@/components/app/monitoring/client-form";
import { HealthBadge, InfoItem } from "@/components/app/monitoring/controls";
import { ProjectFormModal } from "@/components/app/monitoring/project-form";
import { IncidentsPanel, MonitorsPanel, NoMonitorsEmpty } from "@/components/app/monitoring/tables";
import { ArchivedNotice, DeleteDialog, EntityOverview, ReportsPanel } from "@/components/app/monitoring/entities/shared";
import { ProjectsTable } from "@/components/app/monitoring/entities/projects-table";
import { ClientAnalyticsTab } from "@/components/app/analytics/client-analytics";
import { StatusPageSettingsPanel } from "@/components/agency/status-page-settings";
import { ReportScheduleSettings } from "@/components/agency/report-schedule-settings";

type Tab = "analytics" | "overview" | "projects" | "monitors" | "incidents" | "reports" | "status" | "auto" | "settings";

function DetailedClientDetailPage() {
  const { clientId } = useParams<{ clientId: string }>();
  const router = useRouter();
  const toast = useToast();
  const { can } = useSession();
  const canManage = can("manage");
  const [tab, setTab] = useState<Tab>("analytics");
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [addingProject, setAddingProject] = useState(false);
  const [statusError, setStatusError] = useState<unknown>(null);

  const client = useApi<Client>(`/clients/${clientId}`);
  const monitors = useApi<MonitorSummary[]>("/monitors", { client_id: clientId, page_size: 200 }, { refreshMs: 30000 });
  const projects = useApi<Project[]>(tab === "projects" ? "/projects" : null, { client_id: clientId, status: "all", page_size: 200 });
  const incidents = useApi<Incident[]>(tab === "incidents" ? "/incidents" : null, { client_id: clientId, page_size: 50 });

  async function setStatus(status: "active" | "archived"): Promise<unknown> {
    setStatusError(null);
    try {
      const r = await api<Client>(`/clients/${clientId}`, { method: "PATCH", body: { status } });
      client.setData(r.data);
      monitors.reload();
      toast({ kind: "success", title: status === "archived" ? "Client archived" : "Client restored", description: status === "archived" ? "Its monitors were paused." : undefined });
    } catch (e) {
      setStatusError(e);
      if (!(e instanceof ApiError && e.status === 402)) toast({ kind: "error", title: "Couldn't update the client", description: (e as Error).message });
      return e;
    }
  }

  if (client.error) {
    return (
      <>
        <PageHeader title="Client" back={{ href: "/app/clients", label: "Clients" }} />
        <div className="surface-elevated rounded-[12px] border border-line">
          <ErrorState error={client.error} onRetry={client.reload} />
        </div>
      </>
    );
  }
  if (!client.data) {
    return (
      <div aria-busy aria-label="Loading client">
        <SkeletonBlock className="mb-3 h-4 w-24" />
        <SkeletonBlock className="mb-8 h-8 w-64" />
        <SkeletonBlock className="h-24 w-full rounded-[10px]" />
      </div>
    );
  }
  const c = client.data;
  const archived = c.status === "archived";

  return (
    <>
      <PageHeader
        back={{ href: "/app/clients", label: "Clients" }}
        title={c.name}
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <HealthBadge health={c.health} />
            {c.website && (
              <a href={c.website} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 font-mono text-[12.5px] hover:text-ink">
                {c.website.replace(/^https?:\/\//, "")} <ExternalLink className="size-3" aria-hidden />
              </a>
            )}
            <span className="text-[12.5px]">Added {fmtDate(c.created_at)}</span>
          </span>
        }
        actions={
          canManage && (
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
          )
        }
      />
      <UpgradeNotice error={statusError} className="mb-5" />
      {archived && (
        <ArchivedNotice canManage={canManage} onRestore={() => setStatus("active")}>
          This client is archived. Its monitors are paused and it is hidden from active lists.
        </ArchivedNotice>
      )}

      <Tabs<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { id: "analytics", label: "Analytics" },
          { id: "overview", label: "Overview" },
          { id: "projects", label: `Projects · ${c.projects_count}` },
          { id: "monitors", label: `Monitors · ${c.monitors_count}` },
          { id: "incidents", label: c.active_incidents ? `Incidents · ${c.active_incidents} active` : "Incidents" },
          { id: "reports", label: "Reports" },
          { id: "status", label: "Status page" },
          { id: "auto", label: "Auto reports" },
          { id: "settings", label: "Settings" },
        ]}
      />

      <div role="tabpanel" aria-label={tab}>
        {tab === "analytics" && <ClientAnalyticsTab clientId={c.id} canShare={canManage} />}
        {tab === "overview" && (
          <div className="flex flex-col gap-5">
            <EntityOverview
              filter={{ client_id: c.id }}
              counts={[
                { label: "Projects", value: c.projects_count },
                { label: "Monitors", value: c.monitors_count },
                { label: "Active incidents", value: c.active_incidents, tone: c.active_incidents ? "bad" : undefined },
              ]}
              monitors={monitors.data}
              loading={monitors.loading}
              error={monitors.error}
              reload={monitors.reload}
              empty={
                <NoMonitorsEmpty
                  action={
                    canManage ? (
                      <ButtonLink href="/app/monitors/new" size="sm">
                        <Plus className="size-3.5" /> Add monitor
                      </ButtonLink>
                    ) : undefined
                  }
                />
              }
            />
            {(c.contact_name || c.contact_email || c.notes) && (
              <section className="surface-elevated rounded-[12px] border border-line p-4">
                <h2 className="mb-3 text-[14px] font-semibold text-ink">Contact</h2>
                <dl className="grid gap-4 sm:grid-cols-3">
                  <InfoItem label="Contact name">{c.contact_name ?? "—"}</InfoItem>
                  <InfoItem label="Email">{c.contact_email ? <a href={`mailto:${c.contact_email}`} className="hover:underline">{c.contact_email}</a> : "—"}</InfoItem>
                  <InfoItem label="Time zone">{c.timezone}</InfoItem>
                </dl>
                {c.notes && <p className="mt-4 whitespace-pre-wrap border-t border-line pt-3 text-[13px] text-muted">{c.notes}</p>}
              </section>
            )}
          </div>
        )}

        {tab === "projects" && (
          <section className="surface-elevated rounded-[12px] border border-line">
            <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
              <h2 className="text-[14px] font-semibold text-ink">Projects</h2>
              {canManage && (
                <Button size="sm" onClick={() => setAddingProject(true)}>
                  <Plus className="size-3.5" /> Add project
                </Button>
              )}
            </div>
            {projects.error ? (
              <ErrorState error={projects.error} onRetry={projects.reload} />
            ) : projects.loading && !projects.data ? (
              <EmptySkeleton />
            ) : !projects.data?.length ? (
              <EmptyState
                icon={FolderKanban}
                title="No projects yet"
                description="Add a project for each application or environment you monitor for this client."
                action={
                  canManage ? (
                    <Button size="sm" onClick={() => setAddingProject(true)}>
                      <Plus className="size-3.5" /> Add project
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <ProjectsTable rows={projects.data} hideClient />
            )}
          </section>
        )}

        {tab === "monitors" && (
          <section className="surface-elevated rounded-[12px] border border-line">
            <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
              <h2 className="text-[14px] font-semibold text-ink">Monitors</h2>
              <Link href={`/app/monitors?client_id=${c.id}`} className="text-[13px] font-medium text-accent hover:underline">
                Open in API Monitors
              </Link>
            </div>
            <MonitorsPanel
              data={monitors.data}
              loading={monitors.loading}
              error={monitors.error}
              reload={monitors.reload}
              hideClient
              empty={
                <NoMonitorsEmpty
                  action={
                    canManage ? (
                      <ButtonLink href="/app/monitors/new" size="sm">
                        <Plus className="size-3.5" /> Add monitor
                      </ButtonLink>
                    ) : undefined
                  }
                />
              }
            />
          </section>
        )}

        {tab === "incidents" && (
          <section className="surface-elevated rounded-[12px] border border-line">
            <IncidentsPanel data={incidents.data} loading={incidents.loading} error={incidents.error} reload={incidents.reload} />
          </section>
        )}

        {tab === "reports" && (
          <section className="surface-elevated rounded-[12px] border border-line">
            <ReportsPanel clientId={c.id} />
          </section>
        )}

        {tab === "status" && <StatusPageSettingsPanel clientId={c.id} />}
        {tab === "auto" && <ReportScheduleSettings clientId={c.id} />}

        {tab === "settings" && (
          <section className="max-w-2xl surface-elevated rounded-[12px] border border-line p-5">
            <h2 className="mb-4 text-[14px] font-semibold text-ink">Client details</h2>
            {!canManage && <p className="mb-4 text-[13px] text-muted">Only admins and owners can edit clients.</p>}
            <ClientForm key={c.id} client={c} disabled={!canManage} onSaved={(n) => client.setData(n)} />
          </section>
        )}
      </div>

      <ClientFormModal open={editing} onClose={() => setEditing(false)} client={c} onSaved={(n) => client.setData(n)} />
      <ProjectFormModal
        open={addingProject}
        onClose={() => setAddingProject(false)}
        defaultClientId={c.id}
        lockClient
        onSaved={() => {
          projects.reload();
          client.reload();
        }}
      />
      <ConfirmDialog
        open={archiving}
        onClose={() => setArchiving(false)}
        onConfirm={async () => {
          const err = await setStatus("archived");
          if (err) throw err;
        }}
        title={`Archive ${c.name}?`}
        description="All of this client's monitors will be paused and stop running checks. History is kept, and you can restore the client later."
        confirmLabel="Archive client"
      />
      <DeleteDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        path={`/clients/${c.id}`}
        title={`Delete ${c.name}?`}
        description="This removes the client and its projects. Clients that still have monitors can't be deleted: archive or delete their monitors first."
        onDeleted={() => router.push("/app/clients")}
      />
    </>
  );
}

function EmptySkeleton() {
  return (
    <div className="flex flex-col gap-3 p-4" aria-busy aria-label="Loading">
      {[0, 1, 2].map((i) => (
        <SkeletonBlock key={i} className="h-4 w-full" />
      ))}
    </div>
  );
}

/** Simple mode (plain-English) by default; the full technical page in Detailed mode. */
export default function ClientDetailPage() {
  return <ByViewMode simple={<SimpleClient />} detailed={<DetailedClientDetailPage />} />;
}
