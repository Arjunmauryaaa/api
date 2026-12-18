"use client";
import Link from "next/link";
import { useState } from "react";
import { KeyRound, Play, Plus, Search, Upload, Waypoints } from "lucide-react";
import { api, useApi } from "@/lib/api";
import { countStatuses, relTime, speedSentence, statusKeyOf, workingOf, type PlainStatusKey } from "@/lib/plain";
import type { MonitorSummary } from "@/lib/types";
import { Button, ButtonLink } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { useNow } from "@/components/app/ops/hooks";
import { ErrorState } from "@/components/app/ui";
import { PlainStatus, Rich, SimplePage, SimpleSkeleton, SoftCard } from "./kit";
import { byWorst, monitorReason } from "./data";

type Filter = "all" | "down" | "slow" | "paused" | "setup";
const FILTERS: [Filter, string][] = [
  ["all", "All"],
  ["down", "Not working"],
  ["slow", "Slow"],
  ["paused", "Paused"],
  ["setup", "Waiting for details"],
];

const HELP = [
  { q: "What is on this list?", a: "Every API we check, grouped by client. Each row says whether it works, how fast it answers and when we last checked." },
  { q: "What does “answers in 0.3 s” mean?", a: "How long the API took to reply on the last check, in seconds. Under 1 second is usually fine." },
  { q: "What is “Waiting for details”?", a: "We need something before we can check it, usually a login key or a value such as an ID. Click “Add missing details”." },
  { q: "How do I add more?", a: "Use “Add an API” to paste one link, or “Import APIs” to bring many at once from Postman, Swagger or a spreadsheet." },
];

function initialFilter(): Filter {
  if (typeof window === "undefined") return "all";
  const f = new URLSearchParams(window.location.search).get("filter");
  return FILTERS.some(([id]) => id === f) ? (f as Filter) : "all";
}

export function SimpleApis() {
  const { can } = useSession();
  const [filter, setFilter] = useState<Filter>(initialFilter);
  const [q, setQ] = useState("");
  const monitors = useApi<MonitorSummary[]>("/monitors", { page_size: 200 }, { refreshMs: 30000 });
  const now = useNow(30000);

  const all = monitors.data ?? [];
  const counts = countStatuses(all);
  const shown = all
    .filter((m) => filter === "all" || statusKeyOf(m) === filter)
    .filter((m) => !q.trim() || `${m.name} ${m.client_name ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()))
    .sort(byWorst);
  const groups = new Map<string, MonitorSummary[]>();
  for (const m of shown) groups.set(m.client_name ?? "Other", [...(groups.get(m.client_name ?? "Other") ?? []), m]);
  const countFor = (f: Filter) => (f === "all" ? all.length : counts[f as PlainStatusKey]);

  return (
    <SimplePage
      title="APIs"
      intro="Here you see every API we check for your clients and whether it's working."
      help={HELP}
      actions={
        can("manage") && (
          <>
            <ButtonLink href="/app/monitors/dependencies" variant="secondary">
              <Waypoints className="size-4" /> Add a service your app depends on
            </ButtonLink>
            <ButtonLink href="/app/monitors/import" variant="secondary">
              <Upload className="size-4" /> Import APIs
            </ButtonLink>
            <ButtonLink href="/app/monitors/new">
              <Plus className="size-4" /> Add an API
            </ButtonLink>
          </>
        )
      }
    >
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div role="tablist" aria-label="Filter" className="flex flex-wrap gap-1.5">
          {FILTERS.map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={filter === id}
              onClick={() => setFilter(id)}
              className={`rounded-full border px-3.5 py-1.5 text-[14px] font-medium transition-colors ${filter === id ? "border-accent bg-accent text-white" : "border-line bg-surface text-muted hover:text-ink"}`}
            >
              {label}
              {monitors.data && <span className={`ml-1.5 ${filter === id ? "text-white/80" : "text-muted"}`}>{countFor(id)}</span>}
            </button>
          ))}
        </div>
        <label className="relative block lg:w-72">
          <span className="sr-only">Search APIs</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or client" className="h-10 w-full rounded-[9px] border border-line bg-surface pl-9 pr-3 text-[14.5px] outline-none focus:border-accent" />
        </label>
      </div>

      {monitors.error && !monitors.data ? (
        <SoftCard>
          <ErrorState error={monitors.error} onRetry={monitors.reload} />
        </SoftCard>
      ) : !monitors.data ? (
        <SimpleSkeleton rows={4} />
      ) : shown.length === 0 ? (
        <SoftCard className="text-[15.5px] text-ink">
          {all.length === 0 ? (
            <>
              No APIs yet.{" "}
              <Link href="/app/monitors/new" className="font-medium text-accent hover:underline">
                Add your first one
              </Link>
              .
            </>
          ) : (
            "Nothing matches this filter."
          )}
        </SoftCard>
      ) : (
        <div className="flex flex-col gap-7">
          {Array.from(groups.entries()).map(([client, ms]) => (
            <section key={client}>
              <h2 className="mb-2.5 flex flex-wrap items-baseline gap-x-3 text-[17px] font-semibold text-ink">
                {client}
                <span className="text-[13.5px] font-normal text-muted">{workingOf(countStatuses(ms))}</span>
              </h2>
              <ul className="surface-elevated divide-y divide-line overflow-hidden rounded-[14px] border border-line/90">
                {ms.map((m) => (
                  <ApiListRow key={m.id} m={m} now={now} onChange={monitors.reload} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </SimplePage>
  );
}

function ApiListRow({ m, now, onChange }: { m: MonitorSummary; now: number; onChange: () => void }) {
  const { can } = useSession();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const k = statusKeyOf(m);
  const speed = k === "working" || k === "slow" ? speedSentence(m.last_latency_ms) : null;
  const line = k === "down" || k === "slow" || k === "setup" ? monitorReason(m).headline : speed ? speed.charAt(0).toUpperCase() + speed.slice(1) : k === "paused" ? "Not being checked" : "Waiting for the first check";

  async function resume() {
    setBusy(true);
    try {
      await api(`/monitors/${m.id}/resume`, { method: "POST" });
      toast({ kind: "success", title: `${m.name} resumed`, description: "Checks are running again." });
      onChange();
    } catch (e) {
      toast({ kind: "error", title: "Couldn't resume it", description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
      <Link href={`/app/monitors/${m.id}`} className="group min-w-0 flex-1">
        <span className="block truncate text-[16px] font-semibold text-ink group-hover:text-accent group-hover:underline">{m.name}</span>
        <span className="block truncate text-[14px] text-muted">
          <Rich text={line} />
        </span>
      </Link>
      <div className="flex flex-wrap items-center gap-3 sm:shrink-0">
        <PlainStatus k={k} size="sm" />
        <span className="w-[130px] text-[13.5px] text-muted">{m.last_checked_at ? `Checked ${relTime(m.last_checked_at, now)}` : "Not checked yet"}</span>
        {k === "setup" && can("manage") ? (
          <ButtonLink href={`/app/monitors/credentials?ids=${m.id}`} size="sm">
            <KeyRound className="size-3.5" /> Add missing details
          </ButtonLink>
        ) : k === "paused" && can("manage") ? (
          <Button size="sm" variant="secondary" onClick={resume} loading={busy}>
            {!busy && <Play className="size-3.5" />} Resume
          </Button>
        ) : (
          <ButtonLink href={`/app/monitors/${m.id}`} size="sm" variant={k === "down" || k === "slow" ? "primary" : "secondary"}>
            {k === "down" || k === "slow" ? "See why" : "Open"}
          </ButtonLink>
        )}
      </div>
    </li>
  );
}
