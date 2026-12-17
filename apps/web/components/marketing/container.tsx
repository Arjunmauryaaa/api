import { cn } from "@/lib/cn";

/** Standard marketing page width and gutters. */
export function Container({ className, children }: { className?: string; children: React.ReactNode }) {
  return <div className={cn("mx-auto w-full max-w-[1200px] px-4 sm:px-6 lg:px-8", className)}>{children}</div>;
}

/** Page header used by most marketing pages: eyebrow, H1 (28–32px), lead paragraph. */
export function PageHeader({
  eyebrow,
  title,
  lead,
  children,
  className,
}: {
  eyebrow?: string;
  title: string;
  lead?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <header className={cn("border-b border-line bg-surface", className)}>
      <Container className="py-12 sm:py-16">
        {eyebrow && <p className="text-[13px] font-medium text-accent">{eyebrow}</p>}
        <h1 className="mt-2 max-w-3xl text-[28px] font-semibold leading-tight tracking-tight text-ink sm:text-[32px]">
          {title}
        </h1>
        {lead && <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted sm:text-base">{lead}</p>}
        {children}
      </Container>
    </header>
  );
}

/** Section heading (20–24px). */
export function SectionHeading({
  eyebrow,
  title,
  lead,
  id,
  className,
}: {
  eyebrow?: string;
  title: string;
  lead?: React.ReactNode;
  id?: string;
  className?: string;
}) {
  return (
    <div className={cn("max-w-2xl", className)}>
      {eyebrow && <p className="text-[13px] font-medium text-accent">{eyebrow}</p>}
      <h2 id={id} className="mt-1.5 text-[22px] font-semibold leading-snug tracking-tight text-ink sm:text-2xl">
        {title}
      </h2>
      {lead && <p className="mt-2 text-[15px] leading-relaxed text-muted">{lead}</p>}
    </div>
  );
}
