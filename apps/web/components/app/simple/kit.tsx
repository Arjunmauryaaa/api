"use client";
/** Building blocks for Simple mode: calm, large, always icon + text. Uses lib/plain.ts for every word. */
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  CheckCircle2,
  ChevronDown,
  CircleDashed,
  CircleHelp,
  Info,
  KeyRound,
  Lightbulb,
  PauseCircle,
  Timer,
  X,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useId, useState } from "react";
import { cn } from "@/lib/cn";
import { STATUS_WORDS, whoLabel, type CheckVerdict, type PlainStatusKey, type PlainTone, type ProblemReason } from "@/lib/plain";
import type { Diagnosis } from "@/lib/types";

/* ------------------------------------------------------------------ tones */

export const TONE: Record<PlainTone, { text: string; soft: string; dot: string; ring: string }> = {
  ok: { text: "text-ok", soft: "bg-ok-soft", dot: "bg-ok", ring: "border-ok/25" },
  warn: { text: "text-[#a86513]", soft: "bg-warn-soft", dot: "bg-warn", ring: "border-warn/30" },
  bad: { text: "text-bad", soft: "bg-bad-soft", dot: "bg-bad", ring: "border-bad/25" },
  muted: { text: "text-muted", soft: "bg-[#eef0f4]", dot: "bg-[#b6bcc8]", ring: "border-line" },
  info: { text: "text-info", soft: "bg-info-soft", dot: "bg-info", ring: "border-info/25" },
};

export const STATUS_ICON: Record<PlainStatusKey, LucideIcon> = {
  working: CheckCircle2,
  slow: Timer,
  down: XCircle,
  paused: PauseCircle,
  setup: KeyRound,
  pending: CircleDashed,
};

/** Status pill: icon + word, never colour alone. */
export function PlainStatus({ k, size = "md", label, className }: { k: PlainStatusKey; size?: "sm" | "md" | "lg"; label?: string; className?: string }) {
  const s = STATUS_WORDS[k];
  const t = TONE[s.tone];
  const Icon = STATUS_ICON[k];
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 whitespace-nowrap rounded-full font-semibold",
        t.soft,
        t.text,
        size === "sm" && "px-2 py-0.5 text-[12.5px]",
        size === "md" && "px-2.5 py-1 text-[13.5px]",
        size === "lg" && "px-3.5 py-1.5 text-[16px]",
        className,
      )}
    >
      <Icon className={cn(size === "lg" ? "size-5" : "size-4")} aria-hidden />
      {label ?? s.word}
    </span>
  );
}

/** Inline code-ish rendering for `field` names inside plain sentences. */
export function Rich({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`)/g);
  return (
    <>
      {parts.map((p, i) =>
        p.startsWith("`") && p.endsWith("`") && p.length > 2 ? (
          <code key={i} className="rounded-[5px] bg-[#eef0f4] px-1.5 py-px font-mono text-[0.88em] text-ink">
            {p.slice(1, -1)}
          </code>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </>
  );
}

/* ------------------------------------------------------------------ tooltips */

/** Small ⓘ that explains one term. Works with hover, focus and tap. */
export function Term({ tip, children, className }: { tip: string; children?: React.ReactNode; className?: string }) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className={cn("relative inline-flex items-center gap-1 align-baseline", className)}>
      {children}
      <button
        type="button"
        aria-label={`What does this mean? ${tip}`}
        aria-describedby={open ? id : undefined}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        onMouseEnter={() => setOpen(true)}
        onMouseLeave={() => setOpen(false)}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        className="grid size-4 place-items-center rounded-full text-muted hover:text-accent focus-visible:text-accent"
      >
        <Info className="size-3.5" aria-hidden />
      </button>
      {open && (
        <span id={id} role="tooltip" className="absolute left-1/2 top-6 z-50 w-60 -translate-x-1/2 rounded-[8px] bg-ink px-3 py-2 text-left text-[12.5px] font-normal leading-snug text-white shadow-lg">
          {tip}
        </span>
      )}
    </span>
  );
}

/* ------------------------------------------------------------------ page structure */

export type QA = { q: string; a: string };

/** Simple page header: title, one-line plain explanation, optional actions and a "?" help drawer. */
export function SimplePage({
  title,
  intro,
  help,
  actions,
  back,
  children,
}: {
  title: React.ReactNode;
  intro: React.ReactNode;
  help?: QA[];
  actions?: React.ReactNode;
  back?: { href: string; label: string };
  children: React.ReactNode;
}) {
  const [helpOpen, setHelpOpen] = useState(false);
  return (
    <div className="mx-auto max-w-[1120px]">
      <div className="mb-7 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          {back && (
            <Link href={back.href} className="mb-2 inline-flex items-center gap-1 text-[14px] text-muted hover:text-ink">
              ← {back.label}
            </Link>
          )}
          <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.02em] text-ink sm:text-[32px]">{title}</h1>
          <p className="mt-1.5 max-w-[68ch] text-[15.5px] leading-relaxed text-muted">{intro}</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
          {help && help.length > 0 && (
            <button
              type="button"
              onClick={() => setHelpOpen(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-line bg-surface px-3 text-[13.5px] font-medium text-ink hover:border-line-strong"
              aria-haspopup="dialog"
            >
              <CircleHelp className="size-4 text-accent" aria-hidden /> Help
            </button>
          )}
        </div>
      </div>
      {children}
      {help && <HelpDrawer open={helpOpen} onClose={() => setHelpOpen(false)} items={help} />}
    </div>
  );
}

export function HelpDrawer({ open, onClose, items }: { open: boolean; onClose: () => void; items: QA[] }) {
  const reduce = useReducedMotion();
  const titleId = useId();
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[90]">
          <motion.div className="absolute inset-0 bg-[#0d1220]/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose} />
          <motion.aside
            role="dialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="absolute inset-y-0 right-0 flex w-full max-w-[420px] flex-col bg-surface shadow-[-24px_0_60px_-20px_rgb(0_0_0/0.35)]"
            initial={reduce ? { opacity: 0 } : { x: 40, opacity: 0 }}
            animate={reduce ? { opacity: 1 } : { x: 0, opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { x: 40, opacity: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          >
            <div className="flex items-center justify-between border-b border-line px-5 py-4">
              <h2 id={titleId} className="flex items-center gap-2 text-[17px] font-semibold text-ink">
                <CircleHelp className="size-5 text-accent" aria-hidden /> Questions about this page
              </h2>
              <button onClick={onClose} autoFocus className="rounded-md p-1.5 text-muted hover:bg-bg hover:text-ink" aria-label="Close help">
                <X className="size-5" />
              </button>
            </div>
            <dl className="flex-1 overflow-y-auto px-5 py-4">
              {items.map((it) => (
                <div key={it.q} className="border-b border-line py-4 last:border-b-0">
                  <dt className="text-[15px] font-semibold text-ink">{it.q}</dt>
                  <dd className="mt-1 text-[14.5px] leading-relaxed text-muted">{it.a}</dd>
                </div>
              ))}
            </dl>
          </motion.aside>
        </div>
      )}
    </AnimatePresence>
  );
}

export function Section({ title, sub, action, children, className, ...rest }: { title: React.ReactNode; sub?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string } & React.HTMLAttributes<HTMLElement>) {
  return (
    <section className={cn("mt-9", className)} {...rest}>
      <div className="mb-3.5 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-[19px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>
          {sub && <p className="mt-0.5 text-[14px] text-muted">{sub}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

export function SoftCard({ className, children, tone, ...rest }: { className?: string; children: React.ReactNode; tone?: PlainTone } & React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div className={cn("surface-elevated rounded-[14px] border", !/(^|\s)p-/.test(className ?? "") && "p-5", tone && tone !== "muted" ? TONE[tone].ring : "border-line/90", className)} {...rest}>
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ hero */

export function StatusHero({ tone, title, sub, icon: Icon, children, ...rest }: { tone: PlainTone; title: React.ReactNode; sub?: React.ReactNode; icon: LucideIcon; children?: React.ReactNode } & React.HTMLAttributes<HTMLDivElement>) {
  const reduce = useReducedMotion();
  const t = TONE[tone];
  return (
    <motion.div
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
      role="status"
      className={cn("relative overflow-hidden rounded-[18px] border px-6 py-7 sm:px-8 sm:py-9", t.soft, t.ring)}
      {...(rest as object)}
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:gap-5">
        <span className={cn("grid size-14 shrink-0 place-items-center rounded-full bg-surface shadow-[0_6px_20px_-8px_rgb(23_26_34/0.25)]", t.text)}>
          <Icon className="size-8" aria-hidden />
        </span>
        <div className="min-w-0">
          <p className="text-[24px] font-semibold leading-tight tracking-[-0.02em] text-ink sm:text-[30px]">{title}</p>
          {sub && <p className="mt-1.5 text-[15px] text-muted">{sub}</p>}
        </div>
      </div>
      {children && <div className="mt-5">{children}</div>}
    </motion.div>
  );
}

/* ------------------------------------------------------------------ history strip */

export type StripCell = { key: PlainStatusKey | "none"; label: string };

const CELL_BG: Record<StripCell["key"], string> = {
  working: "bg-ok/80",
  slow: "bg-warn",
  down: "bg-bad",
  paused: "bg-[#cfd4dd]",
  setup: "bg-info/60",
  pending: "bg-[#e3e6ec]",
  none: "bg-[#e9ecf1]",
};

/** Row of small blocks: green working, amber slow, red not working, grey no data. Hover/focus shows the text. */
export function Strip({ cells, height = "h-6", className, label }: { cells: StripCell[]; height?: string; className?: string; label: string }) {
  const [hover, setHover] = useState<number | null>(null);
  return (
    <div className={cn("relative", className)}>
      <div role="img" aria-label={label} className={cn("flex w-full gap-[2px]", height)}>
        {cells.map((c, i) => (
          <span
            key={i}
            title={c.label}
            onMouseEnter={() => setHover(i)}
            onMouseLeave={() => setHover(null)}
            className={cn("min-w-[2px] flex-1 rounded-[2px] transition-opacity", CELL_BG[c.key], hover != null && hover !== i && "opacity-60")}
          />
        ))}
      </div>
      {hover != null && cells[hover] && (
        <p className="pointer-events-none absolute -top-8 left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-[6px] bg-ink px-2 py-1 text-[12px] text-white shadow">{cells[hover].label}</p>
      )}
    </div>
  );
}

export function StripLegend() {
  const items: [string, string][] = [
    ["bg-ok/80", "Working"],
    ["bg-warn", "Slow or a few failures"],
    ["bg-bad", "Not working"],
    ["bg-[#e9ecf1]", "No checks"],
  ];
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted">
      {items.map(([c, l]) => (
        <li key={l} className="flex items-center gap-1.5">
          <span className={cn("size-2.5 rounded-[2px]", c)} aria-hidden /> {l}
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------ check sentences */

export function CheckLine({ verdict, text }: { verdict: CheckVerdict; text: string }) {
  return (
    <li className="flex items-start gap-2.5 py-2 text-[15px] leading-snug">
      {verdict === "pass" ? (
        <CheckCircle2 className="mt-0.5 size-[18px] shrink-0 text-ok" aria-label="Passed" />
      ) : verdict === "fail" ? (
        <XCircle className="mt-0.5 size-[18px] shrink-0 text-bad" aria-label="Failed" />
      ) : (
        <CircleDashed className="mt-0.5 size-[18px] shrink-0 text-muted" aria-label="Not checked" />
      )}
      <span className={cn(verdict === "fail" ? "text-ink" : "text-ink/90")}>
        <Rich text={text} />
      </span>
    </li>
  );
}

/* ------------------------------------------------------------------ reason (diagnosis) */

const SENSITIVE = /(authorization|cookie|token|secret|password|api[-_]?key|x-api-key|session|signature)/i;

export function maskHeaders(h: Record<string, string> | null | undefined): [string, string][] {
  if (!h) return [];
  return Object.entries(h).map(([k, v]) => [k, SENSITIVE.test(k) ? "•••••• (hidden)" : String(v)]);
}

export function maskBody(body: string | null | undefined): string {
  if (!body) return "";
  return body.replace(/("([^"]*(token|secret|password|api[_-]?key|authorization)[^"]*)"\s*:\s*)"[^"]*"/gi, '$1"••••••"').slice(0, 4000);
}

/**
 * The exact reason for a problem: headline, explanation, whose side, two suggestions, and the
 * raw response behind a disclosure. Accepts the backend diagnosis or our plain.ts fallback.
 */
export function ReasonBlock({ reason, evidence, compact, className }: { reason: ProblemReason; evidence?: Diagnosis["evidence"]; compact?: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  const who = whoLabel(reason.who);
  const tips = reason.suggestions.slice(0, 2);
  const headers = maskHeaders(evidence?.response_headers);
  const hasEvidence = !!evidence && (evidence.status_code != null || headers.length > 0 || !!evidence.body_excerpt);
  return (
    <div className={cn("min-w-0", className)}>
      <p className={cn("font-semibold text-ink", compact ? "text-[15.5px]" : "text-[17px]")}>
        <Rich text={reason.headline} />
      </p>
      {reason.explanation && <p className={cn("mt-1 leading-relaxed text-muted", compact ? "text-[14px]" : "text-[15px]")}>{reason.explanation}</p>}
      {who && (
        <p className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-0.5 text-[12.5px] font-medium text-ink">
          Whose side: {who}
        </p>
      )}
      {tips.length > 0 && !compact && (
        <div className="mt-3 rounded-[10px] bg-bg px-3.5 py-2.5">
          <p className="flex items-center gap-1.5 text-[13px] font-semibold text-ink">
            <Lightbulb className="size-4 text-[#a86513]" aria-hidden /> What you can do
          </p>
          <ul className="mt-1 list-disc pl-5 text-[14px] leading-relaxed text-muted">
            {tips.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
        </div>
      )}
      {tips.length > 0 && compact && <p className="mt-1.5 text-[13.5px] text-muted"><b className="font-semibold text-ink">What you can do:</b> {tips[0]}</p>}
      {hasEvidence && (
        <div className="mt-3">
          <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="inline-flex items-center gap-1 text-[13.5px] font-medium text-accent hover:underline">
            <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden /> Show the exact response
          </button>
          {open && (
            <div className="mt-2 overflow-hidden rounded-[10px] border border-line bg-[#fbfbfc] text-[12.5px]">
              {evidence?.status_code != null && <p className="border-b border-line px-3 py-2">Status code: <b className="font-mono">{evidence.status_code}</b></p>}
              {headers.length > 0 && (
                <dl className="max-h-40 overflow-auto border-b border-line px-3 py-2 font-mono">
                  {headers.map(([k, v]) => (
                    <div key={k} className="flex gap-2 break-all">
                      <dt className="text-muted">{k}:</dt>
                      <dd className="text-ink">{v}</dd>
                    </div>
                  ))}
                </dl>
              )}
              {evidence?.body_excerpt && <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all px-3 py-2 font-mono text-ink">{maskBody(evidence.body_excerpt)}</pre>}
              <p className="px-3 py-1.5 text-[11.5px] text-muted">Passwords, keys and tokens are hidden.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Skeleton lines for Simple pages. */
export function SimpleSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div aria-busy aria-label="Loading" className="flex flex-col gap-4">
      <div className="skeleton h-[120px] rounded-[18px]" />
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="skeleton h-[84px] rounded-[14px]" />
      ))}
    </div>
  );
}
