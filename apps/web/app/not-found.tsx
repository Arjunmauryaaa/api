import type { Metadata } from "next";
import { SITE } from "@/lib/site";
import { ButtonLink } from "@/components/ui/button";

export const metadata: Metadata = { title: "Page not found", robots: { index: false, follow: true } };

export default function NotFound() {
  return (
    <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-6 text-center">
      <div aria-hidden className="app-backdrop pointer-events-none absolute inset-0" />
      <div aria-hidden className="bg-dots pointer-events-none absolute inset-0 [mask-image:radial-gradient(ellipse_at_center,#000_20%,transparent_70%)]" />
      <div className="relative">
        <div className="surface-elevated mx-auto inline-flex items-center gap-2 rounded-[10px] border border-line px-3 py-1.5 font-mono text-[12.5px] shadow-[var(--shadow-lift)]">
          <span className="font-semibold text-info">GET</span>
          <span className="text-ink">/this-page</span>
          <span className="text-muted">→</span>
          <span className="rounded-full bg-bad-soft px-2 py-0.5 font-semibold text-bad">404 Not Found</span>
        </div>
        <h1 className="mt-6 text-[30px] font-semibold tracking-[-0.022em] text-ink">This page doesn&apos;t exist</h1>
        <p className="mx-auto mt-2 max-w-sm text-[14px] text-muted">The link may be broken or the page may have moved. Every other endpoint is fine.</p>
        <div className="mt-7 flex flex-wrap justify-center gap-2.5">
          <ButtonLink href="/">{SITE.name} home</ButtonLink>
          <ButtonLink href="/tools" variant="secondary">
            Free developer tools
          </ButtonLink>
        </div>
      </div>
    </main>
  );
}
