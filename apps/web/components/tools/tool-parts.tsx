import { resultRevealClass } from "@/components/marketing/motion/result-reveal";
import { cn } from "@/lib/cn";

/** Header strip for a pane inside a ToolFrame (e.g. "Input · cURL"). */
export function PaneHeader({
  label,
  meta,
  actions,
  className,
  id,
}: {
  label: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  className?: string;
  id?: string;
}) {
  return (
    <div className={cn("flex min-h-10 flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-1.5", className)}>
      <div className="flex min-w-0 items-baseline gap-2">
        <h3 id={id} className="text-[12px] font-semibold uppercase tracking-wide text-muted">
          {label}
        </h3>
        {meta && <span className="truncate text-[12px] text-muted">{meta}</span>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
    </div>
  );
}

/** Row of metric cards (label + big value + optional hint). Put the most important number first. */
export function MetricStrip({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <dl className={cn(resultRevealClass, "grid grid-cols-2 gap-px overflow-hidden rounded-[10px] border border-line bg-line sm:grid-cols-4", className)}>
      {children}
    </dl>
  );
}

export function Metric({
  label,
  value,
  hint,
  icon,
  tone,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  tone?: "ok" | "bad" | "warn";
}) {
  return (
    <div className="min-w-0 bg-surface px-3.5 py-3">
      <dt className="flex items-center gap-1.5 text-[12px] text-muted">
        {icon}
        {label}
      </dt>
      <dd
        className={cn(
          "mt-0.5 truncate text-[20px] font-semibold tracking-tight",
          tone === "ok" ? "text-ok" : tone === "bad" ? "text-bad" : tone === "warn" ? "text-[#a86513]" : "text-ink",
        )}
      >
        {value}
      </dd>
      {hint && <dd className="truncate text-[12px] text-muted">{hint}</dd>}
    </div>
  );
}

/** Small toolbar label chip, e.g. "cURL → Python requests". */
export function ToolbarChip({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex h-7 items-center gap-1.5 rounded-[7px] border border-line bg-surface px-2 text-[12.5px] font-medium text-ink",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Thin vertical divider for toolbars. */
export function ToolbarDivider() {
  return <span aria-hidden className="mx-0.5 hidden h-5 w-px bg-line sm:inline-block" />;
}
