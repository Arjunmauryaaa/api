"use client";
/** Simple mode: /app/clients. One card per client: "4 of 8 APIs working · worked 99.1% this week". */
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Building2, Plus, Search, Upload } from "lucide-react";
import { useApi } from "@/lib/api";
import { countStatuses, pctText, plural, workingOf, type PlainStatusKey, type PlainTone } from "@/lib/plain";
import type { Client, MonitorSummary, PortfolioAnalytics } from "@/lib/types";
import { Button, ButtonLink } from "@/components/ui/button";
import { useSession } from "@/components/app/session";
import { ErrorState } from "@/components/app/ui";
import { ClientFormModal } from "@/components/app/monitoring/client-form";
import { PlainStatus, SimplePage, SimpleSkeleton, SoftCard, Strip, StripLegend, TONE, type QA } from "./kit";
import { dailyCellsFromSpark } from "./data";
import { groupKey } from "./home";

const HELP: QA[] = [
  { q: "What is a client?", a: "A customer you look after. Each client has one or more apps, and each app has the APIs we check." },
  { q: "What does “4 of 8 APIs working” mean?", a: "Right now, 4 of that client's 8 APIs answered correctly the last time we checked. The others are slow, not working, or waiting for details." },
  { q: "What does “worked 99.1% this week” mean?", a: "Out of every check we ran for that client in the last 7 days, 99.1% found the API working. 99.9% is about 10 minutes of trouble in a week." },
  { q: "Can my client see this?", a: "Not this page. You can send them a report from Reports, or share a status page, so they see a clean summary with your branding." },
];

const TONE_OF: Record<PlainStatusKey, PlainTone> = { working: "ok", slow: "warn", down: "bad", paused: "muted", setup: "info", pending: "muted" };
const RANK: Record<PlainStatusKey, number> = { down: 5, setup: 4, slow: 3, pending: 1, paused: 0, working: -1 };

export function SimpleClients() {
  const { can } = useSession();
  const router = useRouter();
  const reduce = useReducedMotion();
  const [q, setQ] = useState("");
  const [adding, setAdding] = useState(false);
  const clients = useApi<Client[]>("/clients", { status: "active", page_size: 200 });
  const monitors = useApi<MonitorSummary[]>("/monitors", { page_size: 200 }, { refreshMs: 60000 });
  const portfolio = useApi<PortfolioAnalytics>("/analytics/portfolio", { range: "7d" }, { refreshMs: 120000 });
  const { user } = useSession();
  const canManage = can("manage");

  const rows = useMemo(() => {
    const rollups = new Map((portfolio.data?.clients ?? []).map((r) => [r.id, r]));
    return (clients.data ?? [])
      .map((cl) => {
        const ms = (monitors.data ?? []).filter((m) => m.client_id === cl.id);
        const c = countStatuses(ms);
        const k: PlainStatusKey | "empty" = ms.length ? groupKey(c) : "empty";
        return { cl, c, k, total: ms.length, roll: rollups.get(cl.id) };
      })
      .sort((a, b) => (b.k === "empty" ? -2 : RANK[b.k]) - (a.k === "empty" ? -2 : RANK[a.k]) || a.cl.name.localeCompare(b.cl.name));
  }, [clients.data, monitors.data, portfolio.data]);

  const shown = q.trim() ? rows.filter((r) => r.cl.name.toLowerCase().includes(q.trim().toLowerCase())) : rows;
  const attention = rows.filter((r) => r.k === "down" || r.k === "slow" || r.k === "setup").length;

  const actions = canManage ? (
    <>
      <ButtonLink href="/app/monitors/import" variant="secondary">
        <Upload className="size-4" /> Import APIs
      </ButtonLink>
      <Button onClick={() => setAdding(true)}>
        <Plus className="size-4" /> Add a client
      </Button>
    </>
  ) : null;

  const intro = "Everyone you look after, and how their APIs are doing. Click a client to see their apps and APIs.";
  const err = clients.error ?? monitors.error;
  if (err && !clients.data) {
    return (
      <SimplePage title="Clients" intro={intro} help={HELP}>
        <SoftCard>
          <ErrorState error={err} onRetry={() => { clients.reload(); monitors.reload(); }} />
        </SoftCard>
      </SimplePage>
    );
  }

  return (
    <SimplePage title="Clients" intro={intro} help={HELP} actions={actions}>
      {!clients.data || !monitors.data ? (
        <SimpleSkeleton rows={2} />
      ) : rows.length === 0 ? (
        <SoftCard className="flex flex-col items-start gap-4 p-7 sm:flex-row sm:items-center">
          <span className="grid size-12 shrink-0 place-items-center rounded-[12px] bg-accent-soft text-accent">
            <Building2 className="size-6" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-[18px] font-semibold text-ink">No clients yet</p>
            <p className="mt-1 text-[15px] text-muted">Add the first customer you look after. You can also import a Postman or OpenAPI file and we&apos;ll set everything up.</p>
          </div>
          {canManage && (
            <Button onClick={() => setAdding(true)}>
              <Plus className="size-4" /> Add your first client
            </Button>
          )}
        </SoftCard>
      ) : (
        <>
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-[15px] text-ink">
              {plural(rows.length, "client")}
              {attention ? (
                <span className="text-muted"> · {attention === 1 ? "1 needs" : `${attention} need`} attention</span>
              ) : (
                <span className="text-muted"> · all fine right now</span>
              )}
            </p>
            {rows.length > 6 && (
              <label className="relative block w-full sm:w-72">
                <span className="sr-only">Find a client</span>
                <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
                <input
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  placeholder="Find a client"
                  className="h-10 w-full rounded-[10px] border border-line bg-surface pl-9 pr-3 text-[14.5px] text-ink outline-none placeholder:text-muted focus:border-accent"
                />
              </label>
            )}
          </div>
          {shown.length === 0 ? (
            <SoftCard>
              <p className="text-[15px] text-muted">No client called “{q}”.</p>
            </SoftCard>
          ) : (
            <motion.ul
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
              initial="hidden"
              animate="show"
              variants={{ hidden: {}, show: { transition: { staggerChildren: reduce ? 0 : 0.04 } } }}
            >
              {shown.map(({ cl, c, k, total, roll }) => (
                <motion.li key={cl.id} variants={{ hidden: reduce ? { opacity: 0 } : { opacity: 0, y: 8 }, show: { opacity: 1, y: 0 } }}>
                  <Link
                    href={`/app/clients/${cl.id}`}
                    className="surface-elevated surface-lift flex h-full flex-col rounded-[14px] border border-line/90 p-5 transition-colors hover:border-[#c9d3f5]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="flex min-w-0 items-center gap-3">
                        <span className="grid size-10 shrink-0 place-items-center rounded-[10px] bg-accent-soft text-[15px] font-semibold text-accent">{cl.name.slice(0, 1).toUpperCase()}</span>
                        <span className="min-w-0">
                          <span className="block truncate text-[17px] font-semibold text-ink">{cl.name}</span>
                          <span className="block text-[13px] text-muted">{plural(cl.projects_count, "app")}</span>
                        </span>
                      </span>
                      {k !== "empty" && <span className={`mt-1.5 size-3 shrink-0 rounded-full ${TONE[TONE_OF[k]].dot}`} aria-hidden />}
                    </div>
                    {k === "empty" ? (
                      <p className="mt-4 flex-1 text-[14.5px] text-muted">No APIs yet. Open this client to add or import some.</p>
                    ) : (
                      <>
                        <p className="mt-4">
                          <PlainStatus k={k} size="sm" />
                        </p>
                        <p className="mt-2 text-[14.5px] text-ink">
                          {workingOf(c)}
                          <span className="text-muted">
                            {" · "}
                            {roll?.uptime_pct != null ? `worked ${pctText(roll.uptime_pct)} this week` : portfolio.data ? "no checks this week" : "…"}
                          </span>
                        </p>
                        {c.paused > 0 && <p className="mt-1 text-[13px] text-muted">{plural(c.paused, "API")} paused</p>}
                        <Strip className="mt-auto pt-4" height="h-3" cells={dailyCellsFromSpark(roll?.sparkline, user.timezone)} label={`Last 7 days for ${cl.name}`} />
                        <p className="mt-1 flex justify-between text-[11.5px] text-muted">
                          <span>7 days ago</span>
                          <span>Today</span>
                        </p>
                      </>
                    )}
                    <span className="sr-only">{total ? `, ${plural(total, "API")}` : ""}</span>
                  </Link>
                </motion.li>
              ))}
            </motion.ul>
          )}
          <div className="mt-5">
            <StripLegend />
          </div>
        </>
      )}
      <ClientFormModal open={adding} onClose={() => setAdding(false)} onSaved={(c) => router.push(`/app/clients/${c.id}`)} />
    </SimplePage>
  );
}
