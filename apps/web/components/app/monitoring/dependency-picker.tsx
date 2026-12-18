"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Check, ExternalLink, Lock, Search, Waypoints } from "lucide-react";
import { api, useApi } from "@/lib/api";
import type { DependencyEntry } from "@/lib/reliability";
import type { Client, MonitorDetail } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { Card, EmptyState, ErrorState, FormError, PageHeader, SkeletonBlock } from "@/components/app/ui";

/** "Add a service your app depends on": pick a third-party service and a client; we watch its own status page. */
export function DependencyPicker() {
  const { can } = useSession();
  const toast = useToast();
  const catalog = useApi<DependencyEntry[]>("/dependencies/catalog");
  const clients = useApi<Client[]>("/clients", { page_size: 200 });
  const [q, setQ] = useState("");
  const [clientId, setClientId] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [added, setAdded] = useState<Record<string, string>>({}); // client:key -> monitor id (this session)

  const client = clientId || clients.data?.[0]?.id || "";
  const groups = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const items = (catalog.data ?? []).filter((e) => !needle || e.name.toLowerCase().includes(needle) || e.category.toLowerCase().includes(needle));
    const by = new Map<string, DependencyEntry[]>();
    for (const e of items) by.set(e.category, [...(by.get(e.category) ?? []), e]);
    return [...by.entries()];
  }, [catalog.data, q]);

  async function watch(e: DependencyEntry) {
    setBusyKey(e.key);
    setError(null);
    try {
      const r = await api<MonitorDetail>("/dependencies", { method: "POST", body: { key: e.key, client_id: client } });
      setAdded((a) => ({ ...a, [`${client}:${e.key}`]: r.data.id }));
      toast({ kind: "success", title: `Watching ${e.name}`, description: r.message });
      catalog.reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusyKey(null);
    }
  }

  if (!can("manage")) {
    return (
      <>
        <PageHeader title="Add a service your app depends on" back={{ href: "/app/monitors", label: "APIs" }} />
        <Card>
          <EmptyState icon={Lock} title="Only admins can add services" description="Ask a workspace admin or owner to add it." />
        </Card>
      </>
    );
  }

  return (
    <div>
      <PageHeader
        title="Add a service your app depends on"
        back={{ href: "/app/monitors", label: "APIs" }}
        description="Your clients' apps rely on payment, email, hosting and AI providers. Watch their official status pages, so when one has problems you know straight away that it's on their side, not yours."
      />

      <Card className="mb-5">
        <div className="grid gap-3 sm:grid-cols-[1fr_280px]">
          <Field label="Find a service">
            {(p) => (
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
                <Input {...p} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search, e.g. Twilio, Vercel, OpenAI" className="pl-9" />
              </div>
            )}
          </Field>
          <Field label="For which client" hint={clients.data && !clients.data.length ? "Add a client first." : undefined}>
            {(p) => (
              <Select {...p} value={client} onChange={(e) => setClientId(e.target.value)} disabled={!clients.data?.length}>
                {(clients.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        {error != null && (
          <div className="mt-3">
            <FormError error={error} />
          </div>
        )}
      </Card>

      {catalog.error ? (
        <Card>
          <ErrorState error={catalog.error} onRetry={catalog.reload} />
        </Card>
      ) : !catalog.data ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Array.from({ length: 6 }, (_, i) => (
            <SkeletonBlock key={i} className="h-28" />
          ))}
        </div>
      ) : !groups.length ? (
        <Card>
          <EmptyState icon={Search} title="No service matches" description="We only list services whose official status page we've checked ourselves." />
        </Card>
      ) : (
        <div className="flex flex-col gap-6">
          {groups.map(([cat, items]) => (
            <section key={cat} aria-label={cat}>
              <h2 className="mb-2 text-[13px] font-semibold uppercase tracking-wide text-muted">{cat}</h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {items.map((e) => {
                  const mid = added[`${client}:${e.key}`] ?? e.watched_by.find((w) => w.client_id === client)?.monitor_id;
                  return (
                    <div key={e.key} className="surface-elevated flex flex-col gap-2 rounded-[12px] border border-line p-4">
                      <div className="flex items-start gap-2.5">
                        <span className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-accent-soft text-accent">
                          <Waypoints className="size-4" aria-hidden />
                        </span>
                        <div className="min-w-0">
                          <p className="text-[14.5px] font-semibold text-ink">{e.name}</p>
                          {e.status_page && (
                            <a href={e.status_page} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-[12px] text-muted hover:text-accent">
                              Official status page <ExternalLink className="size-3" aria-hidden />
                            </a>
                          )}
                        </div>
                      </div>
                      <p className="text-[12.5px] leading-relaxed text-muted">{e.note ?? `Tells you when ${e.name} reports problems, and whether it's slow or down.`}</p>
                      <div className="mt-auto pt-1">
                        {mid ? (
                          <Link href={`/app/monitors/${mid}`} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-ok hover:underline">
                            <Check className="size-4" /> Watching. Open
                          </Link>
                        ) : (
                          <Button size="sm" variant="secondary" onClick={() => watch(e)} loading={busyKey === e.key} disabled={!client || !!busyKey}>
                            Watch {e.name}
                          </Button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
          <p className="text-[12px] text-muted">
            Each service is checked through its public status endpoint, which we verified ourselves. Working means the provider reports no problems; slow means it reports minor issues or maintenance; down means a major outage. Missing a service? Add it as a normal API check.
          </p>
        </div>
      )}
    </div>
  );
}
