import Link from "next/link";
import { ArrowRight, ShieldCheck, Timer } from "lucide-react";
import { Container } from "./container";
import "./shade.css";

/** Closing call-to-action: dark "shade" card with aurora glow and grid (same look as the hero). */
export function CtaBand({
  title = "Put every client API on one screen.",
  body = "Create a free workspace, add your first monitor and see results within minutes.",
  primary = { href: "/signup", label: "Start for free" },
  secondary = { href: "/tools", label: "Explore free tools" },
  bare = false,
  id,
}: {
  title?: string;
  body?: string;
  primary?: { href: string; label: string };
  secondary?: { href: string; label: string } | null;
  /** Render without the Container/section padding (when nested in an existing container). */
  bare?: boolean;
  id?: string;
}) {
  const band = (
    <div className="shade-card relative overflow-hidden rounded-[24px] px-6 py-12 text-white sm:px-12 sm:py-14">
      <div aria-hidden className="shade-aurora pointer-events-none absolute inset-0 -z-10" />
      <div aria-hidden className="shade-grid pointer-events-none absolute inset-0 -z-10" />
      <div className="relative flex flex-col items-start justify-between gap-8 md:flex-row md:items-center">
        <div>
          <h2 id={id} className="max-w-xl text-[26px] font-semibold leading-tight tracking-[-0.02em] sm:text-[32px]">
            {title}
          </h2>
          <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-white/65">{body}</p>
          <p className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-white/55">
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="size-4 text-[#33d9a6]" aria-hidden /> Credentials encrypted at rest
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Timer className="size-4 text-[#33d9a6]" aria-hidden /> Free plan, no card required
            </span>
          </p>
        </div>
        <div className="flex w-full shrink-0 flex-col gap-3 sm:w-auto sm:flex-row">
          <Link
            href={primary.href}
            className="shade-btn-primary group inline-flex h-12 items-center justify-center gap-2 rounded-[12px] px-6 text-[15px] font-semibold text-white"
          >
            {primary.label}
            <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" aria-hidden />
          </Link>
          {secondary && (
            <Link
              href={secondary.href}
              className="shade-btn-ghost inline-flex h-12 items-center justify-center rounded-[12px] px-6 text-[15px] font-medium text-white"
            >
              {secondary.label}
            </Link>
          )}
        </div>
      </div>
    </div>
  );
  if (bare) return band;
  return (
    <section aria-label="Get started">
      <Container className="py-16 sm:py-20">{band}</Container>
    </section>
  );
}
