"use client";
import { AlertTriangle, CheckCircle2, RefreshCw, XCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import m from "./motion/motion.module.css";

type Health = "operational" | "down";
type StatusData = {
  api: "operational";
  database: Health;
  workers: { scheduler: Health; monitor_worker: Health; notifications?: Health; last_heartbeat_at: string | null };
  region: string;
  checked_at: string;
};

type Load =
  | { kind: "loading" }
  | { kind: "ok"; data: StatusData; fetchedAt: number }
  | { kind: "error"; message: string; last?: { data: StatusData; fetchedAt: number } };

const REFRESH_MS = 30_000;

function StatusPill({ s }: { s: Health }) {
  const ok = s === "operational";
  const Icon = ok ? CheckCircle2 : XCircle;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12.5px] font-medium",
        ok ? "bg-ok-soft text-ok" : "bg-bad-soft text-bad",
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {ok ? "Operational" : "Down"}
    </span>
  );
}

function fmt(iso: string | null) {
  if (!iso) return "No heartbeat recorded";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" });
}

function ago(iso: string | null, now: number) {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return `${s} s ago`;
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  return `${Math.floor(s / 3600)} h ago`;
}

export function SystemStatus() {
  const [state, setState] = useState<Load>({ kind: "loading" });
  const [busy, setBusy] = useState(false);
  const ctrl = useRef<AbortController | null>(null);

  const load = useCallback(async () => {
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setBusy(true);
    try {
      const res = await fetch("/api/v1/public/status", {
        headers: { Accept: "application/json" },
        cache: "no-store",
        signal: c.signal,
      });
      let body: { success?: boolean; data?: StatusData; error?: { message?: string } } | null = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      if (!res.ok || !body?.success || !body.data) {
        throw new Error(body?.error?.message ?? `The status endpoint returned HTTP ${res.status}.`);
      }
      setState({ kind: "ok", data: body.data, fetchedAt: Date.now() });
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      setState((prev) => ({
        kind: "error",
        message: (e as Error).message || "Could not reach the status endpoint.",
        last: prev.kind === "ok" ? { data: prev.data, fetchedAt: prev.fetchedAt } : prev.kind === "error" ? prev.last : undefined,
      }));
    } finally {
      if (ctrl.current === c) setBusy(false);
    }
  }, []);

  useEffect(() => {
    // Initial load + 30 s refresh, paused while the tab is hidden.
    const first = setTimeout(load, 0);
    const id = setInterval(() => {
      if (document.visibilityState === "visible") load();
    }, REFRESH_MS);
    const onVis = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearTimeout(first);
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVis);
      ctrl.current?.abort();
    };
  }, [load]);

  const shown = state.kind === "ok" ? state : state.kind === "error" ? state.last : undefined;
  const d = shown?.data;
  const components: { name: string; desc: string; s: Health }[] = d
    ? [
        { name: "API", desc: "Dashboard and public API requests", s: d.api === "operational" ? "operational" : "down" },
        { name: "Database", desc: "Stores workspaces, monitors and check history", s: d.database },
        { name: "Scheduler", desc: "Queues checks at each monitor's interval", s: d.workers.scheduler },
        { name: "Monitor worker", desc: "Runs the HTTP checks and assertions", s: d.workers.monitor_worker },
        ...(d.workers.notifications
          ? [{ name: "Notifications", desc: "Sends incident emails and webhooks", s: d.workers.notifications }]
          : []),
      ]
    : [];
  const allOk = components.length > 0 && components.every((c) => c.s === "operational");
  const now = shown?.fetchedAt ?? 0;

  return (
    <div className="flex flex-col gap-4">
      {state.kind === "loading" ? (
        <div aria-busy="true" aria-label="Loading system status" className="flex flex-col gap-3">
          <div className="skeleton h-16 w-full" />
          <div className="rounded-[12px] border border-line bg-surface p-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="flex items-center justify-between py-3">
                <div className="skeleton h-4 w-40" />
                <div className="skeleton h-5 w-24" />
              </div>
            ))}
          </div>
        </div>
      ) : (
        <>
          {state.kind === "error" && (
            <div role="alert" className="flex items-start gap-2.5 rounded-[10px] border border-[#f0d6b2] bg-warn-soft px-4 py-3 text-[14px]">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[#a86513]" aria-hidden />
              <div>
                <p className="font-semibold text-[#a86513]">Status could not be loaded</p>
                <p className="mt-0.5 text-ink">
                  {state.message} {state.last ? "Showing the last successful result below." : "We will retry automatically every 30 seconds."}
                </p>
              </div>
            </div>
          )}
          {d && (
            <>
              <div
                role="status"
                className={cn(
                  "relative overflow-hidden rounded-[14px] border px-5 py-6 sm:px-7 sm:py-8",
                  allOk ? "border-[#cde8dc] bg-ok-soft" : "border-[#f1cccc] bg-bad-soft",
                )}
              >
                <div className="flex flex-wrap items-center gap-4">
                  <span
                    className={cn(
                      "grid size-12 place-items-center rounded-full bg-surface",
                      allOk ? "text-ok" : "text-bad",
                    )}
                  >
                    {allOk ? <CheckCircle2 className="size-6" aria-hidden /> : <XCircle className="size-6" aria-hidden />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className={cn("text-[20px] font-semibold tracking-tight sm:text-[24px]", allOk ? "text-ok" : "text-bad")}>
                      {allOk ? "All systems operational" : "Some systems are not operational"}
                    </p>
                    <p className="mt-0.5 flex items-center gap-2 text-[13px] text-muted">
                      <span aria-hidden className={cn("inline-block size-2 rounded-full", allOk ? "bg-ok" : "bg-bad", allOk && m.liveDot)} />
                      Live · {components.filter((c) => c.s === "operational").length} of {components.length} components operational
                    </p>
                  </div>
                </div>
                {state.kind === "ok" && (
                  <span
                    key={state.fetchedAt}
                    aria-hidden
                    className={cn("absolute inset-x-0 bottom-0 h-[3px]", allOk ? "bg-ok/40" : "bg-bad/40", m.refreshBar)}
                    style={{ ["--dur" as string]: `${REFRESH_MS / 1000}s` }}
                  />
                )}
              </div>
              <ul className="divide-y divide-line rounded-[12px] border border-line bg-surface">
                {components.map((c) => (
                  <li key={c.name} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5">
                    <div>
                      <p className="text-[14.5px] font-medium text-ink">{c.name}</p>
                      <p className="text-[12.5px] text-muted">{c.desc}</p>
                    </div>
                    <StatusPill s={c.s} />
                  </li>
                ))}
              </ul>
              <p className="text-[12.5px] text-muted">
                Uptime history is not shown here yet: this page reports the live state of each component only.
              </p>
              <dl className="grid gap-3 rounded-[12px] border border-line bg-surface p-5 text-[13.5px] sm:grid-cols-3">
                <div>
                  <dt className="text-muted">Monitoring region</dt>
                  <dd className="mt-0.5 font-mono text-ink">{d.region}</dd>
                </div>
                <div>
                  <dt className="text-muted">Last worker heartbeat</dt>
                  <dd className="mt-0.5 text-ink">
                    {fmt(d.workers.last_heartbeat_at)}
                    {ago(d.workers.last_heartbeat_at, now) && (
                      <span className="text-muted"> ({ago(d.workers.last_heartbeat_at, now)})</span>
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted">Checked at</dt>
                  <dd className="mt-0.5 text-ink">{fmt(d.checked_at)}</dd>
                </div>
              </dl>
            </>
          )}
        </>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-muted">
        <p>Refreshes automatically every 30 seconds.</p>
        <button
          type="button"
          onClick={load}
          disabled={busy}
          className="inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-line bg-surface px-2.5 text-[13px] font-medium text-ink hover:border-line-strong disabled:opacity-60"
        >
          <RefreshCw className={cn("size-3.5", busy && "animate-spin")} aria-hidden />
          {busy ? "Refreshing…" : "Refresh now"}
        </button>
      </div>
    </div>
  );
}
