import { CalendarCheck, Info } from "lucide-react";
import { reviewedLabel } from "@/lib/compare";
import { cn } from "@/lib/cn";

/** "Last reviewed" note shown on every comparison page. */
export function ReviewedNote({ className }: { className?: string }) {
  return (
    <aside className={cn("flex items-start gap-3 rounded-[12px] border border-line bg-surface px-4 py-3.5 text-[13.5px] leading-relaxed text-muted", className)}>
      <CalendarCheck className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
      <p>
        <span className="font-medium text-ink">Last reviewed {reviewedLabel()}.</span> Products change quickly. This page describes each
        product&apos;s focus in our own words, not a feature-by-feature audit, and we do not quote other companies&apos; prices. Please check
        each vendor&apos;s own website for current features and pricing. If something here is out of date, tell us and we will fix it.
        Product names are trademarks of their owners; we are not affiliated with them.
      </p>
    </aside>
  );
}

export function FocusCard({ name, focus, bestFor, highlight }: { name: string; focus: string; bestFor: string; highlight?: boolean }) {
  return (
    <div className={cn("flex h-full flex-col rounded-[12px] border bg-surface p-5", highlight ? "border-accent shadow-[0_0_0_1px_var(--color-accent)]" : "border-line")}>
      <p className="text-[16px] font-semibold text-ink">{name}</p>
      <dl className="mt-3 grid gap-3 text-[14px] leading-relaxed">
        <div>
          <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">Focus</dt>
          <dd className="mt-0.5 text-ink">{focus}</dd>
        </div>
        <div>
          <dt className="text-[12px] font-medium uppercase tracking-wide text-muted">Best for</dt>
          <dd className="mt-0.5 text-ink">{bestFor}</dd>
        </div>
      </dl>
    </div>
  );
}

export function HonestyNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-[13.5px] leading-relaxed text-muted">
      <Info className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
      <span>{children}</span>
    </p>
  );
}
