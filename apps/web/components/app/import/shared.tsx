"use client";
/** Small building blocks shared by the import flow and the credentials page. */
import { motion, useReducedMotion } from "motion/react";
import { AlertTriangle, Check, KeyRound, UserRoundSearch } from "lucide-react";
import { cn } from "@/lib/cn";
import type { AuthScheme, Preset, SampleResult } from "@/lib/imports";
import type { RuleRow } from "@/components/app/monitoring/assertion-builder";

export type CredChoice = { mode: "have" | "ask"; token: string; username: string; password: string; api_key: string };
export type RowEdit = { enabled: string[]; latency: number | null; advanced: RuleRow[] };

export type FlowState = {
  selected: string[];
  clientId: string;
  projectMode: "existing" | "new";
  projectId: string;
  newProjectName: string;
  baseUrl: string;
  variables: Record<string, string>;
  creds: Record<string, CredChoice>;
  askTo: string[];
  askNote: string;
  preset: Preset;
  interval: number;
  channels: string[];
  samples: Record<string, SampleResult>;
  edits: Record<string, RowEdit>;
  /** Write requests the user explicitly chose to run on a schedule (off by default; DELETE needs confirmDelete too). */
  writes?: Record<string, { allow: boolean; confirmDelete: boolean }>;
};

export const emptyCred = (): CredChoice => ({ mode: "have", token: "", username: "", password: "", api_key: "" });

export function credFilled(c: CredChoice | undefined, type: string) {
  if (!c || c.mode !== "have") return false;
  if (type === "bearer") return !!c.token.trim();
  if (type === "basic") return !!c.username.trim() && !!c.password;
  return !!c.api_key.trim();
}

/** "Response includes `id` (number)" → code-styled field name. */
export function Readable({ text, className }: { text: string; className?: string }) {
  const parts = text.split("`");
  return (
    <span className={className}>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <code key={i} className="rounded-[4px] bg-accent-soft px-1 py-px font-mono text-[12px] text-accent">
            {p}
          </code>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </span>
  );
}

export function Chip({ children, tone = "warn", title }: { children: React.ReactNode; tone?: "warn" | "info" | "ok" | "bad" | "muted"; title?: string }) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex max-w-full items-center gap-1 rounded-full px-2 py-0.5 text-[11.5px] font-medium leading-5",
        tone === "warn" && "bg-warn-soft text-[#a86513]",
        tone === "info" && "bg-info-soft text-info",
        tone === "ok" && "bg-ok-soft text-ok",
        tone === "bad" && "bg-bad-soft text-bad",
        tone === "muted" && "bg-[#eef0f4] text-muted",
      )}
    >
      {children}
    </span>
  );
}

export function authSentence(s: Pick<AuthScheme, "type" | "header_name" | "count">) {
  const n = s.count === 1 ? "This API needs" : `These ${s.count} APIs need`;
  if (s.type === "bearer") return `${n} an access token (sometimes called a bearer token).`;
  if (s.type === "basic") return `${n} a username and password.`;
  return `${n} an API key sent in the ${s.header_name ?? "X-API-Key"} header.`;
}

export function AuthIcon({ type, className }: { type: string; className?: string }) {
  return type === "basic" ? <UserRoundSearch className={className} aria-hidden /> : <KeyRound className={className} aria-hidden />;
}

/** Capacity meter: selected vs remaining plan room. */
export function CapacityMeter({ selected, remaining, limit, planName }: { selected: number; remaining: number; limit: number; planName: string }) {
  const reduce = useReducedMotion();
  const over = selected > remaining;
  const pct = remaining > 0 ? Math.min(1, selected / remaining) : 1;
  return (
    <div className="min-w-0 sm:min-w-[260px]" aria-live="polite">
      <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
        <span className={cn("font-semibold tabular-nums", over ? "text-bad" : "text-ink")}>{selected} selected</span>
        <span className="text-muted">
          room for {remaining} of {limit} · {planName}
        </span>
      </div>
      <div
        className="mt-1.5 h-2 overflow-hidden rounded-full bg-line/70"
        role="meter"
        aria-label="Selected APIs compared with how many more your plan allows"
        aria-valuemin={0}
        aria-valuemax={Math.max(remaining, 1)}
        aria-valuenow={Math.min(selected, Math.max(remaining, 1))}
      >
        <motion.div
          className={cn("h-full rounded-full", over ? "bg-gradient-to-r from-warn to-bad" : "bg-gradient-to-r from-accent to-teal")}
          initial={false}
          animate={{ width: `${Math.max(pct * 100, selected ? 4 : 0)}%` }}
          transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 180, damping: 26 }}
        />
      </div>
      {over && (
        <p className="mt-1.5 flex items-center gap-1 text-[12px] text-bad">
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden /> {selected - remaining} more than your plan has room for. You can create the first {remaining}, or upgrade.
        </p>
      )}
    </div>
  );
}

export const STEPS = [
  { id: "bring", title: "Bring your APIs", description: "Upload a file, paste text or use a link. We work out the format for you." },
  { id: "choose", title: "Choose APIs", description: "Tick the APIs you want us to watch. Each one is a single address we call, like “list orders”." },
  { id: "connect", title: "Connect", description: "Which client they belong to, which website address to call, and how they log in." },
  { id: "checks", title: "Try & choose checks", description: "We call each API once so you see it working, then you pick what “working” means." },
  { id: "review", title: "Review & start", description: "One last look before we start watching them." },
] as const;

export function StepRail({ step, reachable, onJump, disabled }: { step: number; reachable: number; onJump: (i: number) => void; disabled?: boolean }) {
  const reduce = useReducedMotion();
  return (
    <nav aria-label="Import steps">
      <ol className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:gap-0.5 lg:overflow-visible">
        {STEPS.map((s, i) => {
          const done = i < step;
          const can = i <= reachable && !disabled;
          return (
            <li key={s.id} className="shrink-0">
              <button
                type="button"
                onClick={() => can && onJump(i)}
                disabled={!can}
                aria-current={i === step ? "step" : undefined}
                className={cn(
                  "relative flex w-full items-center gap-2.5 rounded-[9px] px-2.5 py-2 text-left text-[13px] transition-colors disabled:cursor-default",
                  i === step ? "font-medium text-ink" : can ? "text-ink hover:bg-surface/70" : "text-muted",
                )}
              >
                {i === step && (
                  <motion.span
                    layoutId="import-step"
                    className="surface-elevated absolute inset-0 rounded-[9px] ring-1 ring-line"
                    transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 38 }}
                  />
                )}
                <span
                  aria-hidden
                  className={cn(
                    "relative grid size-5 shrink-0 place-items-center rounded-full border text-[11px] font-semibold tabular-nums transition-all duration-300",
                    done ? "border-accent bg-accent text-white shadow-[0_2px_6px_-1px_rgb(56_89_214/0.6)]" : i === step ? "border-accent bg-accent-soft text-accent" : "border-line text-muted",
                  )}
                >
                  {done ? <Check className="size-3" /> : i + 1}
                </span>
                <span className={cn("relative whitespace-nowrap", i !== step && "max-lg:sr-only")}>
                  {s.title}
                  {done && <span className="sr-only"> (completed)</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

/** Small radio-card used for presets and credential choices. */
export function ChoiceCard({
  checked,
  onSelect,
  title,
  children,
  icon,
  name,
  value,
}: {
  checked: boolean;
  onSelect: () => void;
  title: React.ReactNode;
  children?: React.ReactNode;
  icon?: React.ReactNode;
  name: string;
  value: string;
}) {
  return (
    <label
      className={cn(
        "relative flex cursor-pointer gap-3 rounded-[10px] border bg-surface p-3.5 transition-[border-color,box-shadow,transform] duration-200 hover:-translate-y-px",
        checked ? "border-accent shadow-[0_0_0_3px_rgb(56_89_214/0.12),0_8px_20px_-12px_rgb(56_89_214/0.5)]" : "border-line hover:border-line-strong",
      )}
    >
      <input type="radio" name={name} value={value} checked={checked} onChange={onSelect} className="peer sr-only" />
      <span
        aria-hidden
        className={cn(
          "mt-0.5 grid size-4 shrink-0 place-items-center rounded-full border transition-colors peer-focus-visible:ring-3 peer-focus-visible:ring-accent/30",
          checked ? "border-accent bg-accent" : "border-line-strong",
        )}
      >
        {checked && <span className="size-1.5 rounded-full bg-white" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5 text-[13.5px] font-semibold text-ink">
          {icon}
          {title}
        </span>
        {children && <span className="mt-1 block text-[12.5px] leading-relaxed text-muted">{children}</span>}
      </span>
    </label>
  );
}
