"use client";
/** Shared building blocks for dashboard pages. Keep pages consistent: use these, don't re-invent. */
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { AlertTriangle, ArrowUpRight, ChevronLeft, ChevronRight, Inbox, RefreshCw } from "lucide-react";
import { useId, useState } from "react";
import { AnimatedValue } from "@/components/motion/counter";
import { ApiError, type Meta } from "@/lib/api";
import { cn } from "@/lib/cn";
import { Button, ButtonLink } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";

export function PageHeader({
  title,
  description,
  actions,
  back,
  eyebrow,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  back?: { href: string; label: string };
  eyebrow?: React.ReactNode;
}) {
  const reduce = useReducedMotion();
  const rise = (d: number) =>
    reduce
      ? {}
      : { initial: { opacity: 0, y: 6 }, animate: { opacity: 1, y: 0 }, transition: { duration: 0.32, delay: d, ease: [0.16, 1, 0.3, 1] as const } };
  return (
    <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0">
        {back && (
          <Link href={back.href} className="group mb-2 inline-flex items-center gap-1 text-[13px] text-muted transition-colors hover:text-ink">
            <ChevronLeft className="size-3.5 transition-transform group-hover:-translate-x-0.5" /> {back.label}
          </Link>
        )}
        {eyebrow && <div className="mb-1.5">{eyebrow}</div>}
        <motion.h1
          {...rise(0)}
          className="truncate bg-gradient-to-br from-ink via-ink to-[#3b4560] bg-clip-text pb-0.5 text-[26px] font-semibold leading-tight tracking-[-0.022em] text-transparent sm:text-[30px]"
        >
          {title}
        </motion.h1>
        {description && (
          <motion.div {...rise(0.05)} className="mt-1 text-[14px] text-muted">
            {description}
          </motion.div>
        )}
      </div>
      {actions && (
        <motion.div {...rise(0.08)} className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </motion.div>
      )}
    </div>
  );
}

export function Card({
  className,
  children,
  title,
  action,
  pad = true,
  lift,
  emphasis,
}: {
  className?: string;
  children: React.ReactNode;
  title?: React.ReactNode;
  action?: React.ReactNode;
  pad?: boolean;
  /** Hover lift (translateY + shadow) for key panels; not for dense tables. */
  lift?: boolean;
  /** Animated gradient border, for emphasis only (active incident, primary panel). */
  emphasis?: "accent" | "bad";
}) {
  const body = (
    <section
      className={cn(
        "surface-elevated relative rounded-[12px] border border-line/90",
        emphasis && "ring-gradient border-transparent",
        emphasis === "bad" && "ring-gradient-bad",
        lift && "surface-lift",
        className,
      )}
    >
      {(title || action) && (
        <div className="flex items-center justify-between gap-3 border-b border-line/80 px-4 py-3">
          <h2 className="text-[14px] font-semibold tracking-[-0.005em] text-ink">{title}</h2>
          {action}
        </div>
      )}
      <div className={cn(pad && "p-4")}>{children}</div>
    </section>
  );
  return body;
}

/** Compact metric: label on top, value below. Aligned in a row, separated by dividers rather than boxed cards. */
const TONE_GLOW: Record<string, string> = {
  ok: "from-ok/14",
  bad: "from-bad/16",
  warn: "from-warn/18",
};

/** Metric tile: label, animated value, sub-line. Lifts on hover. */
export function Stat({ label, value, sub, tone, icon: Icon }: { label: string; value: React.ReactNode; sub?: React.ReactNode; tone?: "ok" | "bad" | "warn"; icon?: typeof Inbox }) {
  return (
      <div className="surface-elevated surface-lift group relative h-full min-w-0 overflow-hidden rounded-[12px] border border-line/90 px-4 py-3.5">
        {tone && <span aria-hidden className={cn("pointer-events-none absolute -right-8 -top-10 size-28 rounded-full bg-radial to-transparent to-70% opacity-80", TONE_GLOW[tone])} />}
        <p className="relative flex items-center gap-1.5 text-[12px] font-medium text-muted">
          {tone && (
            <span
              aria-hidden
              className={cn("size-1.5 rounded-full", tone === "ok" && "bg-ok", tone === "bad" && "dot-ping bg-bad text-bad", tone === "warn" && "bg-warn")}
            />
          )}
          {Icon && <Icon className="size-3.5" aria-hidden />}
          {label}
        </p>
        <p
          className={cn(
            "relative mt-1.5 font-mono text-[24px] font-semibold leading-none tabular-nums tracking-[-0.03em] text-ink",
            tone === "bad" && "text-bad",
            tone === "warn" && "text-[#a86513]",
            tone === "ok" && "text-ok",
          )}
        >
          <AnimatedValue value={value} />
        </p>
        {sub && <p className="relative mt-1.5 truncate text-[12px] text-muted">{sub}</p>}
      </div>
  );
}

export function StatRow({ children, className }: { children: React.ReactNode; className?: string }) {
  const reduce = useReducedMotion();
  const items = (Array.isArray(children) ? children.flat() : [children]).filter(Boolean);
  const n = items.length;
  return (
    <motion.div
      initial="hidden"
      animate="show"
      variants={{ hidden: {}, show: { transition: { staggerChildren: reduce ? 0 : 0.04 } } }}
      // Columns follow the tile count so rows never end with a lone tile: 2 / 4 (or 3) / all.
      style={{ "--n": n, "--m": n % 4 === 0 || n > 6 ? 4 : n % 3 === 0 ? 3 : Math.min(n, 4) } as React.CSSProperties}
      className={cn(
        "grid grid-cols-2 gap-3 sm:grid-cols-[repeat(var(--m),minmax(0,1fr))] xl:grid-cols-[repeat(var(--n),minmax(0,1fr))]",
        className,
      )}
    >
      {items.map((c, i) => (
        <motion.div
          key={i}
          className="min-w-0"
          variants={{
            hidden: reduce ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.98 },
            show: { opacity: 1, y: 0, scale: 1, transition: { duration: 0.4, ease: [0.16, 1, 0.3, 1] } },
          }}
        >
          {c}
        </motion.div>
      ))}
    </motion.div>
  );
}

export function EmptyState({
  icon: Icon = Inbox,
  title,
  description,
  action,
}: {
  icon?: typeof Inbox;
  title: string;
  description?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-14 text-center">
      <span className="relative grid size-12 place-items-center">
        <span aria-hidden className="absolute inset-0 rotate-6 rounded-[12px] bg-gradient-to-br from-accent/15 to-teal/15" />
        <span className="float-slow relative grid size-11 place-items-center rounded-[11px] border border-line bg-surface shadow-[var(--shadow-card)]">
          <Icon className="size-5 text-accent" aria-hidden />
        </span>
      </span>
      <p className="mt-4 text-[14.5px] font-semibold text-ink">{title}</p>
      {description && <p className="mt-1 max-w-sm text-[13px] text-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const msg = error instanceof Error ? error.message : "Something went wrong.";
  return (
    <div role="alert" className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <AlertTriangle className="size-5 text-bad" aria-hidden />
      <p className="mt-2 text-[14px] font-medium text-ink">Couldn&apos;t load this data</p>
      <p className="mt-1 max-w-md text-[13px] text-muted">{msg}</p>
      {onRetry && (
        <Button variant="secondary" size="sm" className="mt-4" onClick={onRetry}>
          <RefreshCw className="size-3.5" /> Retry
        </Button>
      )}
    </div>
  );
}

export function SkeletonRows({ rows = 5, cols = 4 }: { rows?: number; cols?: number }) {
  return (
    <div className="divide-y divide-line" aria-busy aria-label="Loading">
      {Array.from({ length: rows }).map((_, r) => (
        <div key={r} className="flex items-center gap-6 px-4 py-3.5">
          {Array.from({ length: cols }).map((_, c) => (
            <div key={c} className="skeleton-sweep h-3.5" style={{ width: c === 0 ? "28%" : `${10 + ((r + c) % 3) * 5}%`, animationDelay: `${r * 80}ms` }} />
          ))}
        </div>
      ))}
    </div>
  );
}

export function SkeletonBlock({ className }: { className?: string }) {
  return <div className={cn("skeleton-sweep", className)} aria-hidden />;
}

/** Underlined tab bar with an animated indicator. Controlled. */
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { id: T; label: React.ReactNode }[]; value: T; onChange: (t: T) => void }) {
  const reduce = useReducedMotion();
  const uid = useId();
  return (
    <div role="tablist" className="mb-5 flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((t) => (
        <button
          key={t.id}
          role="tab"
          aria-selected={value === t.id}
          onClick={() => onChange(t.id)}
          className={cn(
            "relative whitespace-nowrap px-3 pb-2.5 pt-1 text-[13.5px] font-medium transition-colors",
            value === t.id ? "text-ink" : "text-muted hover:text-ink",
          )}
        >
          {t.label}
          {value === t.id && (
            <motion.span
              layoutId={`tab-underline-${uid}`}
              className="absolute inset-x-2 -bottom-px h-[2px] rounded bg-gradient-to-r from-accent to-[#6f8cff] shadow-[0_0_10px_rgb(56_89_214/0.55)]"
              transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 520, damping: 38 }}
            />
          )}
        </button>
      ))}
    </div>
  );
}

export type RangeValue = "24h" | "7d" | "30d" | "90d";
export function RangePicker({ value, onChange, options = ["24h", "7d", "30d"] }: { value: RangeValue; onChange: (v: RangeValue) => void; options?: RangeValue[] }) {
  const label: Record<RangeValue, string> = { "24h": "24 hours", "7d": "7 days", "30d": "30 days", "90d": "90 days" };
  const id = useId();
  const reduce = useReducedMotion();
  return (
    <div role="radiogroup" aria-label="Time range" className="surface-elevated inline-flex rounded-[9px] border border-line p-0.5">
      {options.map((o) => (
        <button
          key={o}
          role="radio"
          aria-checked={value === o}
          onClick={() => onChange(o)}
          className={cn("relative h-7 rounded-[7px] px-2.5 text-[12.5px] font-medium transition-colors", value === o ? "text-white" : "text-muted hover:text-ink")}
        >
          {value === o && (
            <motion.span
              layoutId={`range-${id}`}
              className="absolute inset-0 rounded-[7px] bg-ink shadow-[0_2px_8px_-2px_rgb(23_26_34/0.45)]"
              transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 36 }}
            />
          )}
          <span className="relative">{label[o]}</span>
        </button>
      ))}
    </div>
  );
}

export function Pagination({ meta, onPage }: { meta?: Meta; onPage: (p: number) => void }) {
  if (!meta || meta.pages <= 1) return null;
  return (
    <div className="flex items-center justify-between border-t border-line px-4 py-2.5 text-[12.5px] text-muted">
      <span>
        {(meta.page - 1) * meta.page_size + 1}–{Math.min(meta.page * meta.page_size, meta.total)} of {meta.total}
      </span>
      <div className="flex gap-1">
        <Button variant="ghost" size="sm" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)} aria-label="Previous page">
          <ChevronLeft className="size-4" />
        </Button>
        <Button variant="ghost" size="sm" disabled={meta.page >= meta.pages} onClick={() => onPage(meta.page + 1)} aria-label="Next page">
          <ChevronRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}

/** Confirmation dialog for destructive or significant actions. */
export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirm",
  danger,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void> | void;
  title: string;
  description: React.ReactNode;
  confirmLabel?: string;
  danger?: boolean;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const close = () => {
    if (busy) return;
    setError(null);
    onClose();
  };
  return (
    <Modal
      open={open}
      onClose={close}
      title={title}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onConfirm();
                setBusy(false);
                onClose();
              } catch (e) {
                // Keep the dialog open and explain what went wrong.
                setError(e);
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="text-[13.5px] text-muted">{description}</div>
        <AnimatePresence initial={false}>
          {!!error && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.18 }}>
              <FormError error={error} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </Modal>
  );
}

/** Inline notice for 402 plan-limit / feature errors from the backend. */
export function UpgradeNotice({ error, className }: { error: unknown; className?: string }) {
  if (!(error instanceof ApiError) || error.status !== 402) return null;
  return (
    <div className={cn("flex items-start justify-between gap-3 rounded-[9px] border border-[#c9d3f5] bg-accent-soft px-3.5 py-3", className)}>
      <p className="text-[13px] text-ink">{error.message}</p>
      <ButtonLink href="/app/billing" size="sm" className="shrink-0">
        View plans <ArrowUpRight className="size-3.5" />
      </ButtonLink>
    </div>
  );
}

/** Error text for forms: shows the message, and nothing for 402 (UpgradeNotice handles it). */
export function FormError({ error }: { error: unknown }) {
  if (!error) return null;
  if (error instanceof ApiError && error.status === 402) return <UpgradeNotice error={error} />;
  const msg = error instanceof Error ? error.message : String(error);
  return (
    <p role="alert" className="rounded-[8px] border border-[#f3c9c9] bg-bad-soft px-3 py-2 text-[13px] text-bad">
      {msg}
    </p>
  );
}

/** Fade/slide wrapper for list rows that change (status updates). */
export function AnimatedRow({
  children,
  k,
  className,
  index = 0,
  live,
  onClick,
}: {
  children: React.ReactNode;
  k: string;
  className?: string;
  /** Row position, for a short staggered entrance (capped). */
  index?: number;
  /** Down / failing: soft red pulse that stops when the flag clears (recovery). */
  live?: boolean;
  onClick?: React.MouseEventHandler<HTMLTableRowElement>;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.tr
      key={k}
      layout={reduce ? false : "position"}
      initial={reduce ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, delay: reduce ? 0 : Math.min(index * 0.025, 0.3), ease: [0.16, 1, 0.3, 1] }}
      className={cn("row-hover", live && "row-down", className)}
      onClick={onClick}
    >
      {children}
    </motion.tr>
  );
}

export function Th({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <th className={cn("whitespace-nowrap px-4 py-2.5 text-left text-[12px] font-medium text-muted", className)}>{children}</th>;
}
export function Td({ children, className }: { children?: React.ReactNode; className?: string }) {
  return <td className={cn("px-4 py-3 text-[13.5px] text-ink", className)}>{children}</td>;
}

export function TableWrap({ children }: { children: React.ReactNode }) {
  return (
    // `relative` makes this box the containing block for absolutely positioned cells content (sr-only labels,
    // row-link overlays), so they scroll with the table instead of widening the whole page on mobile.
    <div className="relative max-w-full overflow-x-auto">
      <table className="w-full border-collapse">{children}</table>
    </div>
  );
}

export { AnimatePresence };
