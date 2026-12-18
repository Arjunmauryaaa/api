import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { PublicReport, type SharedReport } from "@/components/app/ops/public-report";

export const dynamic = "force-dynamic";

export const metadata: Metadata = { title: "Shared report", robots: { index: false, follow: false } };

type Loaded = { kind: "ok"; report: SharedReport } | { kind: "missing" } | { kind: "unknown" };

/** Loads the shared report on the server (counts one view) so an invalid or revoked link is a real 404. */
async function load(token: string): Promise<Loaded> {
  const origin = process.env.API_ORIGIN ?? "http://127.0.0.1:8000";
  const h = await headers();
  const fwd = h.get("x-forwarded-for");
  try {
    const res = await fetch(`${origin}/api/v1/public/reports/${encodeURIComponent(token)}`, {
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
      headers: { Accept: "application/json", ...(fwd ? { "X-Forwarded-For": fwd } : {}) },
    });
    if (res.status === 404) return { kind: "missing" };
    if (!res.ok) return { kind: "unknown" };
    const json = (await res.json().catch(() => null)) as { success?: boolean; data?: SharedReport } | null;
    return json?.success && json.data?.data ? { kind: "ok", report: json.data } : { kind: "unknown" };
  } catch {
    return { kind: "unknown" };
  }
}

export default async function SharedReportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const r = await load(token);
  if (r.kind === "missing") notFound();
  // On a transient error the client view retries (with its own error state and "Try again").
  return <PublicReport initial={r.kind === "ok" ? r.report : undefined} />;
}
