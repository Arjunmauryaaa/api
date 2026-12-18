"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, Plus, SearchX, Upload } from "lucide-react";
import { useState } from "react";
import { useApi } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import type { Client } from "@/lib/types";
import { Button, ButtonLink } from "@/components/ui/button";
import { Tag } from "@/components/ui/status";
import { useSession } from "@/components/app/session";
import { EmptyState, ErrorState, PageHeader, Pagination, SkeletonRows, TableWrap, Td, Th } from "@/components/app/ui";
import { ClientFormModal } from "@/components/app/monitoring/client-form";
import { FilterBar, FilterSelect, HealthBadge, SearchInput } from "@/components/app/monitoring/controls";
import { SortTh } from "@/components/app/monitoring/entities/shared";
import { ByViewMode } from "@/components/app/view-mode";
import { SimpleClients } from "@/components/app/simple/clients";

function DetailedClientsPage() {
  const { can } = useSession();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("active");
  const [sort, setSort] = useState("name");
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const list = useApi<Client[]>("/clients", { q, status, sort, page, page_size: 25 });
  const filtered = q !== "" || status !== "active";
  const canManage = can("manage");

  const addButton = canManage ? (
    <Button onClick={() => setAdding(true)}>
      <Plus className="size-4" /> Add client
    </Button>
  ) : null;

  return (
    <>
      <PageHeader title="Clients" description="The customers you run API monitoring for." actions={addButton} />
      <section className="surface-elevated rounded-[12px] border border-line">
        <FilterBar>
          <SearchInput
            value={q}
            onChange={(v) => {
              setQ(v);
              setPage(1);
            }}
            placeholder="Search clients, contacts, websites"
            label="Search clients"
          />
          <FilterSelect
            label="Status"
            value={status}
            onChange={(v) => {
              setStatus(v);
              setPage(1);
            }}
            options={[
              { value: "active", label: "Active" },
              { value: "archived", label: "Archived" },
              { value: "all", label: "All statuses" },
            ]}
          />
          {list.meta && <span className="ml-auto text-[12.5px] text-muted">{list.meta.total} client{list.meta.total === 1 ? "" : "s"}</span>}
        </FilterBar>

        {list.error ? (
          <ErrorState error={list.error} onRetry={list.reload} />
        ) : list.loading && !list.data ? (
          <SkeletonRows rows={6} cols={6} />
        ) : !list.data?.length ? (
          filtered ? (
            <EmptyState
              icon={SearchX}
              title="No clients match these filters"
              description="Try a different search or status."
              action={
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setQ("");
                    setStatus("active");
                    setPage(1);
                  }}
                >
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={Building2}
              title="You haven't added any clients yet."
              description="Clients group the projects and API monitors you run for each customer."
              action={
                canManage ? (
                  <div className="flex flex-wrap justify-center gap-2">
                    <Button onClick={() => setAdding(true)}>
                      <Plus className="size-4" /> Add your first client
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
            <TableWrap>
              <thead className="border-b border-line bg-[#fbfbfc]">
                <tr>
                  <SortTh label="Client" field="name" sort={sort} onSort={setSort} />
                  <Th className="text-right">Projects</Th>
                  <Th className="text-right">Monitors</Th>
                  <Th>Status</Th>
                  <Th className="text-right">Active incidents</Th>
                  <SortTh label="Created" field="created_at" sort={sort} onSort={setSort} />
                </tr>
              </thead>
              <tbody className={`divide-y divide-line ${list.loading ? "opacity-60" : ""}`}>
                {list.data.map((c) => (
                  <tr key={c.id} className="cursor-pointer row-hover" onClick={() => router.push(`/app/clients/${c.id}`)}>
                    <Td className="max-w-[320px]">
                      <Link href={`/app/clients/${c.id}`} onClick={(e) => e.stopPropagation()} className="block truncate font-medium text-ink hover:text-accent hover:underline">
                        {c.name}
                      </Link>
                      {(c.website || c.contact_name) && (
                        <p className="mt-0.5 truncate text-[12px] text-muted">
                          {c.website ? <span className="font-mono">{c.website.replace(/^https?:\/\//, "")}</span> : c.contact_name}
                        </p>
                      )}
                    </Td>
                    <Td className="text-right font-mono tabular-nums">{c.projects_count}</Td>
                    <Td className="text-right font-mono tabular-nums">{c.monitors_count}</Td>
                    <Td>
                      <span className="flex items-center gap-2">
                        <HealthBadge health={c.health} />
                        {c.status === "archived" && <Tag>Archived</Tag>}
                      </span>
                    </Td>
                    <Td className={`text-right font-mono tabular-nums ${c.active_incidents ? "font-semibold text-bad" : "text-muted"}`}>{c.active_incidents}</Td>
                    <Td className="whitespace-nowrap text-muted">{fmtDate(c.created_at)}</Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
            <Pagination meta={list.meta} onPage={setPage} />
          </>
        )}
      </section>
      <ClientFormModal open={adding} onClose={() => setAdding(false)} onSaved={(c) => router.push(`/app/clients/${c.id}`)} />
    </>
  );
}

/** Simple mode (plain-English cards) by default; the full table in Detailed mode. */
export default function ClientsPage() {
  return <ByViewMode simple={<SimpleClients />} detailed={<DetailedClientsPage />} />;
}
