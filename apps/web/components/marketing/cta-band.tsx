import { ShieldCheck, Timer } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Container } from "./container";

/** Closing call-to-action band, same treatment as the homepage final CTA. */
export function CtaBand({
  title = "Put every client API on one screen.",
  body = "Create a free workspace, add your first monitor and see results within minutes.",
  primary = { href: "/signup", label: "Start for free" },
  secondary = { href: "/tools", label: "Explore free tools" },
  bare = false,
}: {
  title?: string;
  body?: string;
  primary?: { href: string; label: string };
  secondary?: { href: string; label: string } | null;
  /** Render without the Container/section padding (when nested in an existing container). */
  bare?: boolean;
}) {
  const band = (
    <div className="flex flex-col items-start justify-between gap-6 rounded-[12px] bg-side px-6 py-10 sm:px-10 md:flex-row md:items-center">
      <div>
        <h2 className="text-[22px] font-semibold tracking-tight text-side-ink sm:text-2xl">{title}</h2>
        <p className="mt-2 max-w-xl text-[15px] text-side-muted">{body}</p>
        <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-side-muted">
          <span className="inline-flex items-center gap-1.5">
            <ShieldCheck className="size-4 text-teal" aria-hidden /> Credentials encrypted at rest
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Timer className="size-4 text-teal" aria-hidden /> Free plan, no card required
          </span>
        </p>
      </div>
      <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
        <ButtonLink href={primary.href} size="lg">
          {primary.label}
        </ButtonLink>
        {secondary && (
          <ButtonLink href={secondary.href} size="lg" variant="secondary" className="border-transparent">
            {secondary.label}
          </ButtonLink>
        )}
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
