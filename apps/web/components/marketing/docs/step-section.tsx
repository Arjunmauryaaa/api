import { ArrowRight } from "lucide-react";
import { cn } from "@/lib/cn";
import { Prose } from "../prose";

/**
 * A documentation section with a numbered step header and a "Next" link.
 * The H2 carries the anchor id so TOC links and active highlighting work.
 */
export function StepSection({
  id,
  step,
  kicker,
  title,
  next,
  children,
  className,
}: {
  id: string;
  step?: number;
  kicker?: string;
  title: string;
  next?: { id: string; label: string };
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section aria-labelledby={id} className={cn("border-t border-line pt-10 first:border-t-0 first:pt-0", className)}>
      <div className="flex items-start gap-3.5">
        {step !== undefined && (
          <span
            aria-hidden
            className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-[9px] border border-[#d9e0f7] bg-accent-soft font-mono text-[13px] font-semibold text-accent"
          >
            {step}
          </span>
        )}
        <div className="min-w-0">
          {kicker && <p className="text-[12px] font-medium uppercase tracking-[0.06em] text-muted">{kicker}</p>}
          <h2 id={id} className="scroll-mt-24 text-[22px] font-semibold leading-snug tracking-tight text-ink sm:text-[24px]">
            {step !== undefined && <span className="sr-only">Step {step}: </span>}
            {title}
          </h2>
        </div>
      </div>
      <Prose measure className="mt-4">
        {children}
      </Prose>
      {next && (
        <a
          href={`#${next.id}`}
          className="group mt-6 inline-flex items-center gap-1.5 rounded-[8px] border border-line bg-surface px-3 py-2 text-[13px] text-muted transition-colors hover:border-line-strong hover:text-ink"
        >
          Next: <span className="font-medium text-ink">{next.label}</span>
          <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
        </a>
      )}
    </section>
  );
}
