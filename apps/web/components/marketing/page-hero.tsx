import { cn } from "@/lib/cn";
import { Breadcrumb, type Crumb } from "./breadcrumb";
import { Container } from "./container";

/**
 * Faint dot grid used behind page heroes. Pure CSS (radial-gradient dots + a fade mask), decorative only.
 */
export function DotPattern({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn("pointer-events-none absolute inset-0", className)}
      style={{
        backgroundImage: "radial-gradient(circle at 1px 1px, rgb(23 26 34 / 0.09) 1px, transparent 0)",
        backgroundSize: "20px 20px",
        maskImage: "linear-gradient(to bottom, black 0%, black 40%, transparent 100%)",
        WebkitMaskImage: "linear-gradient(to bottom, black 0%, black 40%, transparent 100%)",
      }}
    />
  );
}

/**
 * Standard page hero for every non-home public page: optional breadcrumb, eyebrow, H1 (28–40px),
 * supporting line, actions, meta row, and an optional visual on the right.
 */
export function PageHero({
  eyebrow,
  title,
  lead,
  actions,
  meta,
  breadcrumb,
  visual,
  align = "left",
  size = "md",
  className,
  children,
}: {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  lead?: React.ReactNode;
  actions?: React.ReactNode;
  meta?: React.ReactNode;
  breadcrumb?: Crumb[];
  visual?: React.ReactNode;
  align?: "left" | "center";
  size?: "sm" | "md" | "lg";
  className?: string;
  children?: React.ReactNode;
}) {
  const center = align === "center" && !visual;
  return (
    <header className={cn("relative overflow-hidden border-b border-line bg-bg", className)}>
      <DotPattern />
      <Container
        className={cn(
          "relative",
          size === "sm" ? "py-8 sm:py-10" : size === "lg" ? "py-14 sm:py-20" : "py-10 sm:py-14",
        )}
      >
        {breadcrumb && (
          <div className={cn("mb-6", center && "flex justify-center")}>
            <Breadcrumb items={breadcrumb} />
          </div>
        )}
        <div className={cn(visual ? "grid items-center gap-10 lg:grid-cols-[1.05fr_1fr]" : "", center && "text-center")}>
          <div className={cn(center && "mx-auto max-w-3xl")}>
            {eyebrow && (
              <p
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[12.5px] font-medium text-accent",
                )}
              >
                {eyebrow}
              </p>
            )}
            <h1
              className={cn(
                "mt-4 font-semibold leading-[1.1] tracking-[-0.02em] text-ink",
                size === "lg" ? "text-[32px] sm:text-[40px] lg:text-[44px]" : "text-[28px] sm:text-[34px] lg:text-[38px]",
                !center && "max-w-3xl",
              )}
            >
              {title}
            </h1>
            {lead && (
              <p
                className={cn(
                  "mt-4 max-w-2xl text-[15.5px] leading-relaxed text-muted sm:text-[17px]",
                  center && "mx-auto",
                )}
              >
                {lead}
              </p>
            )}
            {actions && (
              <div className={cn("mt-7 flex flex-col gap-3 sm:flex-row", center && "justify-center")}>{actions}</div>
            )}
            {meta && (
              <div className={cn("mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-muted", center && "justify-center")}>
                {meta}
              </div>
            )}
            {children}
          </div>
          {visual && <div className="min-w-0">{visual}</div>}
        </div>
      </Container>
    </header>
  );
}
