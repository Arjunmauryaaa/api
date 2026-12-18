"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Download, Link2Off } from "lucide-react";
import type { ReportData } from "@/lib/types";
import { SITE } from "@/lib/site";
import { buttonClass } from "@/components/ui/button";
import { ReportView } from "./report-view";

type State =
  | { phase: "loading" }
  | { phase: "missing" }
  | { phase: "error"; message: string }
  | { phase: "ready"; title: string; data: ReportData };

export type SharedReport = { title: string; data: ReportData };

/** `initial`: the report as loaded by the server page (an invalid link is a real 404 there, never rendered here). */
export function PublicReport({ initial }: { initial?: SharedReport }) {
  const { token } = useParams<{ token: string }>();
  const [state, setState] = useState<State>(initial ? { phase: "ready", title: initial.title, data: initial.data } : { phase: "loading" });
  const [attempt, setAttempt] = useState(0);
  const loaded = useRef<string | null>(initial ? `${token}:0` : null);

  useEffect(() => {
    // Each fetch counts as a view: avoid double counting from the dev double-invoke (and the server's load).
    const key = `${token}:${attempt}`;
    if (loaded.current === key) return;
    loaded.current = key;
    (async () => {
      try {
        const res = await fetch(`/api/v1/public/reports/${encodeURIComponent(token)}`, { headers: { Accept: "application/json" }, cache: "no-store" });
        if (res.status === 404) return setState({ phase: "missing" });
        const json = (await res.json().catch(() => null)) as { success?: boolean; data?: { title: string; data: ReportData }; error?: { message: string } } | null;
        if (!res.ok || !json?.success || !json.data?.data) {
          return setState({ phase: "error", message: json?.error?.message ?? `The report couldn't be loaded (HTTP ${res.status}).` });
        }
        setState({ phase: "ready", title: json.data.title, data: json.data.data });
      } catch {
        setState({ phase: "error", message: "Can't reach the server. Check your connection and try again." });
      }
    })();
  }, [token, attempt]);

  useEffect(() => {
    if (state.phase === "ready") document.title = `${state.title} · ${state.data.agency.name}`;
  }, [state]);

  return (
    <div className="flex min-h-screen flex-col bg-bg">
      <main className="mx-auto w-full max-w-[1000px] flex-1 px-3 py-6 sm:px-6 sm:py-10">
        {state.phase === "loading" && (
          <div aria-busy aria-label="Loading report" className="overflow-hidden surface-elevated rounded-[12px] border border-line p-8 sm:p-10">
            <div className="skeleton h-6 w-40" />
            <div className="skeleton mt-8 h-8 w-80 max-w-full" />
            <div className="skeleton mt-8 h-20" />
            <div className="skeleton mt-8 h-56" />
          </div>
        )}
        {state.phase === "missing" && (
          <div className="mx-auto mt-16 max-w-md surface-elevated rounded-[12px] border border-line px-6 py-12 text-center">
            <span className="mx-auto grid size-10 place-items-center rounded-[9px] border border-line bg-bg">
              <Link2Off className="size-5 text-muted" aria-hidden />
            </span>
            <h1 className="mt-4 text-[16px] font-semibold text-ink">Report unavailable</h1>
            <p className="mt-1.5 text-[13.5px] text-muted">This report link is invalid, expired or has been revoked.</p>
            <p className="mt-3 text-[12.5px] text-muted">Ask the sender for a new link.</p>
          </div>
        )}
        {state.phase === "error" && (
          <div role="alert" className="mx-auto mt-16 max-w-md surface-elevated rounded-[12px] border border-line px-6 py-12 text-center">
            <h1 className="text-[16px] font-semibold text-ink">Couldn&apos;t load this report</h1>
            <p className="mt-1.5 text-[13.5px] text-muted">{state.message}</p>
            <button onClick={() => setAttempt((a) => a + 1)} className={buttonClass("secondary", "sm", "mt-4")}>
              Try again
            </button>
          </div>
        )}
        {state.phase === "ready" && (
          <>
            <div className="mb-3 flex items-center justify-between gap-3">
              <p className="text-[12.5px] text-muted">Shared report · read-only</p>
              <a href={`/api/v1/public/reports/${encodeURIComponent(token)}/pdf`} className={buttonClass("primary", "sm")} download>
                <Download className="size-3.5" aria-hidden /> Download PDF
              </a>
            </div>
            <ReportView data={state.data} />
          </>
        )}
      </main>
      <footer className="pb-8 text-center text-[12px] text-muted">
        Powered by{" "}
        <Link href="/" className="font-medium text-ink hover:underline">
          {SITE.name}
        </Link>
      </footer>
    </div>
  );
}
