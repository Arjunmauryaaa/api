import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import type { PublicStatusPage } from "@/lib/agency";
import { StatusPageView } from "@/components/agency/status-page-view";

const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:8000";

async function load(slug: string): Promise<PublicStatusPage | null> {
  if (!/^[a-z0-9-]{3,60}$/.test(slug)) return null;
  const h = await headers();
  const fwd = h.get("x-forwarded-for") ?? h.get("x-real-ip") ?? "";
  const res = await fetch(`${API_ORIGIN}/api/v1/public/status-pages/${slug}`, {
    cache: "no-store",
    headers: { Accept: "application/json", ...(fwd ? { "X-Forwarded-For": fwd.split(",")[0].trim() } : {}) },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Status page unavailable (HTTP ${res.status})`);
  return ((await res.json()) as { data: PublicStatusPage }).data;
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const page = await load(slug).catch(() => null);
  if (!page) return { title: { absolute: "Status page" } };
  return {
    title: { absolute: `${page.name} status` },
    description: page.overall.text,
    openGraph: { title: `${page.name} status`, description: page.overall.text },
  };
}

export default async function StatusPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const page = await load(slug);
  if (!page) notFound();
  return <StatusPageView page={page} slug={slug} />;
}
