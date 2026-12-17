import { cn } from "@/lib/cn";
import { Container } from "./container";

/** Full-width page band with consistent vertical rhythm. tone="surface" gives the white band. */
export function Band({
  tone = "bg",
  className,
  containerClassName,
  children,
  labelledBy,
  id,
}: {
  tone?: "bg" | "surface";
  className?: string;
  containerClassName?: string;
  children: React.ReactNode;
  labelledBy?: string;
  id?: string;
}) {
  return (
    <section
      id={id}
      aria-labelledby={labelledBy}
      className={cn("border-b border-line", tone === "surface" ? "bg-surface" : "bg-bg", className)}
    >
      <Container className={cn("py-14 sm:py-20", containerClassName)}>{children}</Container>
    </section>
  );
}

/** Icon tile used in feature/principle grids. */
export function IconTile({ children, tone = "accent" }: { children: React.ReactNode; tone?: "accent" | "teal" | "muted" }) {
  return (
    <span
      className={cn(
        "grid size-9 shrink-0 place-items-center rounded-[9px] border",
        tone === "accent" && "border-[#d9e0f7] bg-accent-soft text-accent",
        tone === "teal" && "border-[#c9ebe2] bg-[#e9f7f3] text-teal",
        tone === "muted" && "border-line bg-bg text-muted",
      )}
    >
      {children}
    </span>
  );
}

/** Small "Sample data" label for product previews. */
export function SampleLabel({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "rounded-[5px] border border-[#f0d6b2] bg-warn-soft px-1.5 py-px text-[11px] font-semibold uppercase tracking-wide text-[#a86513]",
        className,
      )}
    >
      Sample data
    </span>
  );
}

/** Browser-window style frame for HTML product previews. */
export function PreviewFrame({
  title,
  children,
  className,
  sample = true,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
  sample?: boolean;
}) {
  return (
    <figure
      className={cn(
        "overflow-hidden rounded-[12px] border border-line-strong bg-surface shadow-[0_1px_2px_rgb(23_26_34/0.04),0_24px_48px_-28px_rgb(23_26_34/0.25)]",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3 border-b border-line bg-[#fbfbfc] px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex gap-1.5" aria-hidden>
            <span className="size-2.5 rounded-full bg-line-strong" />
            <span className="size-2.5 rounded-full bg-line-strong" />
            <span className="size-2.5 rounded-full bg-line-strong" />
          </span>
          <figcaption className="ml-2 truncate text-[12.5px] font-medium text-ink">{title}</figcaption>
        </div>
        {sample && <SampleLabel />}
      </div>
      <div className="p-4">{children}</div>
    </figure>
  );
}
