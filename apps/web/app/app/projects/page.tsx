"use client";
import { useRouter } from "next/navigation";
import { FolderKanban, Plus, SearchX, Upload } from "lucide-react";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { ENVIRONMENTS } from "@/lib/format";
import type { Project } from "@/lib/types";
import { Button, ButtonLink } from "@/components/ui/button";
import { useSession } from "@/components/app/session";
import { EmptyState, ErrorState, PageHeader, Pagination, SkeletonRows } from "@/components/app/ui";
import { envLabel } from "@/components/app/monitoring/common";
import { FilterBar, FilterSelect, SearchInput } from "@/components/app/monitoring/controls";
import { ProjectFormModal, useClientOptions } from "@/components/app/monitoring/project-form";
import { ProjectsTable } from "@/components/app/monitoring/entities/projects-table";

export default function ProjectsPage() {
  const { can } = useSession();
  const router = useRouter();
  const canManage = can("manage");
  const [q, setQ] = useState("");
  const [clientId, setClientId] = useState("");
  const [env, setEnv] = useState("");
  const [status, setStatus] = useState("active");
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const clients = useClientOptions();
  const list = useApi<Project[]>("/projects", { q, client_id: clientId, environment: env, status, page, page_size: 25 });
  const filtered = q !== "" || clientId !== "" || env !== "" || status !== "active";
  const noClients = clients.data && clients.data.length === 0;

  const reset = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v);
    setPage(1);
  };

  return (
    <>
      <PageHeader
        title="Projects"
        description="Applications and environments you monitor for each client."
        actions={
          canManage && (
            <Button onClick={() => setAdding(true)} disabled={noClients}>
              <Plus className="size-4" /> Add project
            </Button>
          )
        }
      />
      <section className="surface-elevated rounded-[12px] border border-line">
        <FilterBar>
          <SearchInput value={q} onChange={reset(setQ)} placeholder="Search projects" label="Search projects" />
          <FilterSelect
            label="Client"
            value={clientId}
            onChange={reset(setClientId)}
            allLabel="All clients"
            disabled={clients.loading}
            options={(clients.data ?? []).map((c) => ({ value: c.id, label: c.name }))}
          />
          <FilterSelect label="Environment" value={env} onChange={reset(setEnv)} allLabel="All environments" options={ENVIRONMENTS.map((e) => ({ value: e, label: envLabel(e) }))} />
          <FilterSelect
            label="Status"
            value={status}
            onChange={reset(setStatus)}
            options={[
              { value: "active", label: "Active" },
              { value: "archived", label: "Archived" },
              { value: "all", label: "All statuses" },
            ]}
          />
          {list.meta && <span className="ml-auto text-[12.5px] text-muted">{list.meta.total} project{list.meta.total === 1 ? "" : "s"}</span>}
        </FilterBar>

        {list.error ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : list.loading && !list.data ? (
          <SkeletonRows rows={6} cols={6} />
        ) : !list.data?.length ? (
          filtered ? (
            <EmptyState
              icon={SearchX}
              title="No projects match these filters"
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setQ("");
                    setClientId("");
                    setEnv("");
                    setStatus("active");
                    setPage(1);
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          ) : noClients ? (
            <EmptyState
              icon={FolderKanban}
              title="Add a client first"
              description="Every project belongs to a client. Create your first client, then add its projects."
              action={canManage ? <ButtonLink href="/app/clients">Go to clients</ButtonLink> : undefined}
            />
          ) : (
            <EmptyState
              icon={FolderKanban}
              title="No projects yet"
              description="A project is one application or environment, like “Checkout API · Production”."
              action={
                canManage ? (
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button onClick={() => setAdding(true)}>
                      <Plus className="size-4" /> Add your first project
                    </Button>
                    <ButtonLink variant="secondary" href="/app/monitors/import">
                      <Upload className="size-4" /> Import APIs
                    </ButtonLink>
                  </div>
                ) : undefined
              }
            />
          )
        ) : (
          <>
            <div className={list.loading ? "opacity-60" : undefined}>
              <ProjectsTable rows={list.data} />
            </div>
            <Pagination meta={list.meta} onPage={setPage} />
          </>
        )}
      </section>
      <ProjectFormModal open={adding} onClose={() => setAdding(false)} defaultClientId={clientId || undefined} onSaved={(p) => router.push(`/app/projects/${p.id}`)} />
    </>
  );
}
