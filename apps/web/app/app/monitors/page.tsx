"use client";
import { ByViewMode } from "@/components/app/view-mode";
import { SimpleApis } from "@/components/app/simple/apis";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Activity, Archive, FolderInput, Pause, Play, Plus, SearchX, Upload, Waypoints, X } from "lucide-react";
import { api, buildQuery, useApi } from "@/lib/api";
import { ENVIRONMENTS } from "@/lib/format";
import type { MonitorSummary, Project } from "@/lib/types";
import { useSession } from "@/components/app/session";
import { Card, ConfirmDialog, EmptyState, ErrorState, FormError, PageHeader, Pagination, SkeletonRows } from "@/components/app/ui";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { MONITOR_STATUSES, envLabel } from "@/components/app/monitoring/common";
import { FilterBar, FilterSelect, SearchInput } from "@/components/app/monitoring/controls";
import { useClientOptions } from "@/components/app/monitoring/project-form";
import { MonitorsTable } from "@/components/app/monitoring/tables";

const FILTER_KEYS = ["client_id", "project_id", "environment", "status", "kind", "q"] as const;
type Filters = Record<(typeof FILTER_KEYS)[number], string>;

function DetailedMonitorsPage() {
  return (
    <Suspense fallback={<SkeletonRows rows={6} cols={6} />}>
      <MonitorsView />
    </Suspense>
  );
}

function MonitorsView() {
  const { can } = useSession();
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const reduce = useReducedMotion();

  const [filters, setFilters] = useState<Filters>(() => {
    const f = {} as Filters;
    for (const k of FILTER_KEYS) f[k] = params.get(k) ?? "";
    return f;
  });
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [bulkError, setBulkError] = useState<unknown>(null);

  const query = useMemo(() => ({ ...filters, page, page_size: 50 }), [filters, page]);
  const { data, meta, error, loading, reload } = useApi<MonitorSummary[]>("/monitors", query, { refreshMs: 15000 });
  const clients = useClientOptions();
  const projects = useApi<Project[]>("/projects", { client_id: filters.client_id, page_size: 200 });

  const applyFilters = useCallback(
    (next: Filters) => {
      setFilters(next);
      setPage(1);
      setSelected(new Set());
      const qs: Record<string, string> = {};
      for (const key of FILTER_KEYS) if (next[key]) qs[key] = next[key];
      router.replace(`${pathname}${buildQuery(qs)}`, { scroll: false });
    },
    [router, pathname],
  );
  const setFilter = (k: keyof Filters, v: string) => applyFilters({ ...filters, [k]: v, ...(k === "client_id" ? { project_id: "" } : {}) });
  const clearFilters = () => applyFilters({ client_id: "", project_id: "", environment: "", status: "", kind: "", q: "" });
  const onSearch = useCallback((v: string) => applyFilters({ ...filters, q: v }), [applyFilters, filters]);
  const active = FILTER_KEYS.some((k) => filters[k]);
  const canManage = can("manage");

  async function bulk(action: "pause" | "resume" | "archive" | "move", project_id?: string) {
    setBusy(action);
    setBulkError(null);
    try {
      const r = await api<{ updated: number }>("/monitors/bulk", { body: { ids: Array.from(selected), action, project_id } });
      toast({ kind: "success", title: r.message ?? `${r.data.updated} monitor(s) updated` });
      setSelected(new Set());
      reload();
    } catch (e) {
      setBulkError(e);
      toast({ kind: "error", title: "Bulk action failed", description: (e as Error).message });
      throw e;
    } finally {
      setBusy(null);
    }
  }

  const rows = data ?? [];
  return (
    <div>
      <PageHeader
        title="API Monitors"
        description="Every endpoint you check for your clients, worst status first."
        actions={
          canManage ? (
            <>
              <ButtonLink variant="ghost" href="/app/monitors/archived">
                <Archive className="size-4" /> Archived
              </ButtonLink>
              <ButtonLink variant="secondary" href="/app/monitors/dependencies">
                <Waypoints className="size-4" /> Third-party services
              </ButtonLink>
              <ButtonLink variant="secondary" href={filters.project_id ? `/app/monitors/import?project_id=${filters.project_id}` : "/app/monitors/import"}>
                <Upload className="size-4" /> Import APIs
              </ButtonLink>
              <ButtonLink href={filters.project_id ? `/app/monitors/new?project_id=${filters.project_id}` : "/app/monitors/new"}>
                <Plus className="size-4" /> Add monitor
              </ButtonLink>
            </>
          ) : (
            <ButtonLink variant="ghost" href="/app/monitors/archived">
              <Archive className="size-4" /> Archived
            </ButtonLink>
          )
        }
      />
      <Card pad={false}>
        <FilterBar>
          <SearchInput value={filters.q} onChange={onSearch} placeholder="Search name or URL" label="Search monitors" />
          <FilterSelect label="Client" value={filters.client_id} onChange={(v) => setFilter("client_id", v)} allLabel="All clients" options={(clients.data ?? []).map((c) => ({ value: c.id, label: c.name }))} />
          <FilterSelect label="Project" value={filters.project_id} onChange={(v) => setFilter("project_id", v)} allLabel="All projects" options={(projects.data ?? []).map((p) => ({ value: p.id, label: filters.client_id ? p.name : `${p.client_name ?? ""} / ${p.name}` }))} />
          <FilterSelect label="Environment" value={filters.environment} onChange={(v) => setFilter("environment", v)} allLabel="All environments" options={ENVIRONMENTS.map((e) => ({ value: e, label: envLabel(e) }))} />
          <FilterSelect label="Status" value={filters.status} onChange={(v) => setFilter("status", v)} allLabel="Any status" options={MONITOR_STATUSES.map((s) => ({ value: s, label: envLabel(s) }))} />
          <FilterSelect
            label="Kind"
            value={filters.kind}
            onChange={(v) => setFilter("kind", v)}
            allLabel="All kinds"
            options={[
              { value: "api", label: "Your APIs" },
              { value: "dependency", label: "Third-party dependencies" },
            ]}
          />
          {active && (
            <Button variant="ghost" size="sm" onClick={clearFilters}>
              <X className="size-3.5" /> Clear
            </Button>
          )}
        </FilterBar>

        <AnimatePresence initial={false}>
          {canManage && selected.size > 0 && (
            <motion.div
              initial={reduce ? false : { height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="overflow-hidden border-b border-line bg-accent-soft/60"
            >
              <div className="flex flex-wrap items-center gap-2 px-4 py-2" role="toolbar" aria-label="Bulk actions">
                <span className="mr-2 text-[13px] font-medium text-ink">{selected.size} selected</span>
                <Button size="sm" variant="secondary" loading={busy === "pause"} onClick={() => bulk("pause").catch(() => {})}>
                  <Pause className="size-3.5" /> Pause
                </Button>
                <Button size="sm" variant="secondary" loading={busy === "resume"} onClick={() => bulk("resume").catch(() => {})}>
                  <Play className="size-3.5" /> Resume
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setMoveOpen(true)}>
                  <FolderInput className="size-3.5" /> Move to project
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setConfirmArchive(true)} className="text-bad">
                  <Archive className="size-3.5" /> Archive
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSelected(new Set())} className="ml-auto">
                  Clear selection
                </Button>
              </div>
              {bulkError != null && (
                <div className="px-4 pb-2">
                  <FormError error={bulkError} />
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {error && !data ? (
          <ErrorState error={error} onRetry={reload} />
        ) : loading && !data ? (
          <SkeletonRows rows={6} cols={7} />
        ) : rows.length === 0 ? (
          active ? (
            <EmptyState icon={SearchX} title="No monitors match these filters" action={<Button variant="secondary" size="sm" onClick={clearFilters}>Clear filters</Button>} />
          ) : (
            <EmptyState
              icon={Activity}
              title="No monitors yet"
              description="Monitors check an endpoint on a schedule and validate its response. Already have a Postman collection, API docs or a list of links? Import them all at once."
              action={
                canManage && (
                  <div className="flex flex-wrap justify-center gap-2">
                    <ButtonLink href="/app/monitors/import">
                      <Upload className="size-4" /> Import APIs
                    </ButtonLink>
                    <ButtonLink variant="secondary" href="/app/monitors/new">
                      <Plus className="size-4" /> Add one by hand
                    </ButtonLink>
                  </div>
                )
              }
            />
          )
        ) : (
          <>
            <MonitorsTable
              rows={rows}
              selectable={canManage}
              selected={selected}
              onToggle={(id) =>
                setSelected((s) => {
                  const n = new Set(s);
                  if (n.has(id)) n.delete(id);
                  else n.add(id);
                  return n;
                })
              }
              onToggleAll={(all) => setSelected(all ? new Set(rows.map((r) => r.id)) : new Set())}
            />
            <Pagination meta={meta} onPage={(p) => { setPage(p); setSelected(new Set()); }} />
          </>
        )}
      </Card>
      <p className="mt-2 text-right text-[12px] text-muted">Refreshes every 15 seconds</p>

      <ConfirmDialog
        open={confirmArchive}
        onClose={() => setConfirmArchive(false)}
        onConfirm={() => bulk("archive")}
        danger
        title={`Archive ${selected.size} monitor${selected.size === 1 ? "" : "s"}?`}
        description="Archived monitors stop running and disappear from lists. Their check history is kept for reports."
        confirmLabel="Archive"
      />
      <MoveModal open={moveOpen} onClose={() => setMoveOpen(false)} count={selected.size} onMove={(pid) => bulk("move", pid)} />
    </div>
  );
}

function MoveModal({ open, onClose, count, onMove }: { open: boolean; onClose: () => void; count: number; onMove: (projectId: string) => Promise<void> }) {
  return (
    <Modal open={open} onClose={onClose} title={`Move ${count} monitor${count === 1 ? "" : "s"}`} description="Monitors take the client of the project you move them to.">
      {open && <MoveForm onClose={onClose} onMove={onMove} />}
    </Modal>
  );
}

function MoveForm({ onClose, onMove }: { onClose: () => void; onMove: (projectId: string) => Promise<void> }) {
  const projects = useApi<Project[]>("/projects", { page_size: 200 });
  const [pid, setPid] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!pid) {
          setErr(new Error("Choose a project."));
          return;
        }
        setBusy(true);
        setErr(null);
        try {
          await onMove(pid);
          onClose();
        } catch (x) {
          setErr(x);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Field label="Destination project" required error={projects.error?.message}>
        {(p) => (
          <Select {...p} value={pid} onChange={(e) => setPid(e.target.value)} disabled={projects.loading}>
            <option value="">{projects.loading ? "Loading projects…" : "Select a project"}</option>
            {(projects.data ?? []).map((pr) => (
              <option key={pr.id} value={pr.id}>
                {pr.client_name} / {pr.name} ({envLabel(pr.environment)})
              </option>
            ))}
          </Select>
        )}
      </Field>
      <FormError error={err} />
      <div className="flex justify-end gap-2">
        <Button variant="secondary" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
        <Button type="submit" loading={busy}>
          Move monitors
        </Button>
      </div>
    </form>
  );
}

/** Simple mode (plain-English) by default; the full technical page in Detailed mode. */
export default function MonitorsPage() {
  return <ByViewMode simple={<SimpleApis />} detailed={<DetailedMonitorsPage />} />;
}
