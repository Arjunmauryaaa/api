"use client";
/** Archived monitors: restore one (it comes back paused) or delete it and its history for good. */
import Link from "next/link";
import { useState } from "react";
import { ArchiveRestore, Archive, Trash2 } from "lucide-react";
import { api, useApi } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import type { MonitorSummary } from "@/lib/types";
import { useSession } from "@/components/app/session";
import { Card, ConfirmDialog, EmptyState, ErrorState, PageHeader, Pagination, SkeletonRows } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { MethodTag } from "@/components/ui/status";
import { useToast } from "@/components/ui/toast";

export function ArchivedMonitors() {
  const toast = useToast();
  const { can } = useSession();
  const canManage = can("manage");
  const [page, setPage] = useState(1);
  const list = useApi<MonitorSummary[]>("/monitors-archived", { page, page_size: 50 });
  const [busy, setBusy] = useState<string | null>(null);
  const [purge, setPurge] = useState<MonitorSummary | null>(null);
  const rows = list.data ?? [];

  async function restore(m: MonitorSummary) {
    setBusy(m.id);
    try {
      const r = await api(`/monitors/${m.id}/restore`, { method: "POST" });
      toast({ kind: "success", title: `${m.name} restored`, description: r.message ?? undefined });
      list.reload();
    } catch (e) {
      toast({ kind: "error", title: "Couldn't restore it", description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <PageHeader
        title="Archived monitors"
        description="Archived monitors don't run, don't count toward your plan and are left out of new reports. Restore one to bring it back (paused), or delete it with its history for good."
        back={{ href: "/app/monitors", label: "API Monitors" }}
      />
      <Card pad={false}>
        {list.error && !list.data ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : !list.data ? (
          <SkeletonRows rows={4} cols={4} />
        ) : rows.length === 0 ? (
          <EmptyState icon={Archive} title="No archived monitors" description="Monitors you archive show up here." />
        ) : (
          <ul className="divide-y divide-line/80">
            {rows.map((m) => (
              <li key={m.id} className="flex min-w-0 flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-3">
                <span className="flex min-w-0 flex-1 items-center gap-3">
                  <span className="w-12 shrink-0">
                    <MethodTag method={m.method} />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[13.5px] font-medium text-ink">{m.name}</span>
                    <span className="block truncate font-mono text-[11.5px] text-muted" title={m.url}>
                      {m.url}
                    </span>
                    <span className="block text-[12px] text-muted">
                      <Link href={`/app/clients/${m.client_id}`} className="hover:text-ink hover:underline">
                        {m.client_name ?? "Client"}
                      </Link>{" "}
                      / {m.project_name ?? "Project"}
                      {m.archived_at && <> · archived {fmtDateTime(m.archived_at)}</>}
                    </span>
                  </span>
                </span>
                {canManage && (
                  <span className="flex shrink-0 gap-2">
                    <Button size="sm" variant="secondary" onClick={() => restore(m)} loading={busy === m.id} disabled={!!busy}>
                      {busy !== m.id && <ArchiveRestore className="size-3.5" />} Restore
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setPurge(m)} disabled={!!busy} className="text-bad hover:bg-bad-soft hover:text-bad">
                      <Trash2 className="size-3.5" /> Delete forever
                    </Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
        <Pagination meta={list.meta} onPage={setPage} />
      </Card>
      <ConfirmDialog
        open={!!purge}
        onClose={() => setPurge(null)}
        danger
        title="Delete this monitor for good?"
        description={
          <>
            “{purge?.name}” and all of its check history, incidents and response samples are deleted permanently. Reports you already generated keep their
            numbers. This can&apos;t be undone.
          </>
        }
        confirmLabel="Delete forever"
        onConfirm={async () => {
          if (!purge) return;
          const r = await api(`/monitors/${purge.id}/permanent`, { method: "DELETE" });
          toast({ kind: "success", title: `${purge.name} deleted`, description: r.message ?? undefined });
          list.reload();
        }}
      />
    </div>
  );
}
