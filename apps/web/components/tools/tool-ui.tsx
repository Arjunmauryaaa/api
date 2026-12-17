"use client";
import { AlertCircle, CheckCircle2, Info, XCircle } from "lucide-react";
import { useId } from "react";
import { cn } from "@/lib/cn";

/** Bordered panel with a header row (title + actions). */
export function Panel({
  title,
  actions,
  children,
  className,
  bodyClassName,
  titleId,
}: {
  title: React.ReactNode;
  actions?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
  titleId?: string;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col overflow-hidden rounded-[10px] border border-line bg-surface", className)}>
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 border-b border-line px-3 py-1.5">
        <h3 id={titleId} className="text-[13px] font-semibold text-ink">
          {title}
        </h3>
        {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
      </div>
      <div className={cn("min-w-0 flex-1", bodyClassName)}>{children}</div>
    </div>
  );
}

/** Monospace textarea used for JSON/YAML/cURL input. `theme="dark"` gives a dark editor surface. */
export function CodeInput({
  value,
  onChange,
  label,
  placeholder,
  rows = 16,
  theme = "light",
  invalid,
  describedBy,
  className,
  readOnly,
  id,
}: {
  value: string;
  onChange?: (v: string) => void;
  label: string;
  placeholder?: string;
  rows?: number;
  theme?: "light" | "dark";
  invalid?: boolean;
  describedBy?: string;
  className?: string;
  readOnly?: boolean;
  id?: string;
}) {
  const autoId = useId();
  return (
    <textarea
      id={id ?? autoId}
      aria-label={label}
      aria-invalid={invalid || undefined}
      aria-describedby={describedBy}
      value={value}
      readOnly={readOnly}
      onChange={(e) => onChange?.(e.target.value)}
      placeholder={placeholder}
      rows={rows}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      autoComplete="off"
      className={cn(
        "code-area block w-full resize-y border-0 px-3 py-2.5 outline-none focus-visible:outline-none focus:ring-2 focus:ring-inset focus:ring-accent/40",
        theme === "dark"
          ? "bg-[#141821] text-[#e3e7ef] placeholder:text-[#6b7386] caret-[#e3e7ef]"
          : "bg-surface text-ink placeholder:text-[#a0a6b3]",
        className,
      )}
    />
  );
}

/** Read-only code output (pre). */
export function CodeOutput({
  value,
  label,
  theme = "light",
  className,
  empty = "Output will appear here.",
}: {
  value: string;
  label: string;
  theme?: "light" | "dark";
  className?: string;
  empty?: string;
}) {
  return (
    <pre
      aria-label={label}
      tabIndex={0}
      className={cn(
        "code-area m-0 h-full min-h-40 overflow-auto whitespace-pre px-3 py-2.5",
        theme === "dark" ? "bg-[#141821] text-[#e3e7ef]" : "bg-[#fbfbfc] text-ink",
        className,
      )}
    >
      {value ? <code>{value}</code> : <span className={theme === "dark" ? "text-[#6b7386]" : "text-muted"}>{empty}</span>}
    </pre>
  );
}

type Tone = "ok" | "bad" | "warn" | "info";
const toneMap: Record<Tone, { cls: string; Icon: typeof Info }> = {
  ok: { cls: "border-[#cde8dc] bg-ok-soft text-ok", Icon: CheckCircle2 },
  bad: { cls: "border-[#f1cccc] bg-bad-soft text-bad", Icon: XCircle },
  warn: { cls: "border-[#f0d6b2] bg-warn-soft text-[#a86513]", Icon: AlertCircle },
  info: { cls: "border-[#cfdcf1] bg-info-soft text-info", Icon: Info },
};

/** Result / error banner with icon + title (never colour alone). */
export function Notice({
  tone,
  title,
  children,
  className,
  live = true,
}: {
  tone: Tone;
  title: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  live?: boolean;
}) {
  const { cls, Icon } = toneMap[tone];
  return (
    <div
      role={live ? (tone === "bad" ? "alert" : "status") : undefined}
      className={cn("flex items-start gap-2.5 rounded-[8px] border px-3 py-2.5 text-[13.5px]", cls, className)}
    >
      <Icon className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="min-w-0">
        <p className="font-semibold">{title}</p>
        {children && <div className="mt-0.5 text-ink [overflow-wrap:anywhere]">{children}</div>}
      </div>
    </div>
  );
}

/** Small segmented control (radio group semantics). */
export function Segmented<T extends string>({
  label,
  value,
  onChange,
  options,
  className,
}: {
  label: string;
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  className?: string;
}) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("inline-flex rounded-[8px] border border-line bg-bg p-0.5", className)}>
      {options.map((o) => {
        const active = o.value === value;
        return (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={active}
            onClick={() => onChange(o.value)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
              e.preventDefault();
              const i = options.findIndex((x) => x.value === value);
              const next = options[(i + (e.key === "ArrowRight" ? 1 : options.length - 1)) % options.length];
              onChange(next.value);
              const group = e.currentTarget.parentElement;
              requestAnimationFrame(() =>
                group?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus(),
              );
            }}
            tabIndex={active ? 0 : -1}
            className={cn(
              "h-7 rounded-[6px] px-2.5 text-[12.5px] font-medium transition-colors duration-150",
              active ? "bg-surface text-ink shadow-[0_1px_2px_rgb(23_26_34/0.08)]" : "text-muted hover:text-ink",
            )}
          >
            {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** Checkbox with label. */
export function Toggle({
  checked,
  onChange,
  label,
  hint,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: string;
  hint?: string;
}) {
  const id = useId();
  return (
    <div className="flex items-start gap-2">
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 size-4 rounded border-line-strong accent-[var(--color-accent)]"
      />
      <label htmlFor={id} className="text-[13px] leading-snug text-ink">
        {label}
        {hint && <span className="block text-[12px] text-muted">{hint}</span>}
      </label>
    </div>
  );
}

/** Small toolbar button (secondary look, compact). */
export function ToolButton({
  children,
  className,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      className={cn(
        "inline-flex h-8 items-center gap-1.5 rounded-[7px] border border-line bg-surface px-2.5 text-[13px] font-medium text-ink hover:border-line-strong hover:bg-[#fbfbfc] disabled:pointer-events-none disabled:opacity-50",
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

/**
 * Polished workspace frame for a tool: a toolbar row (title/controls left, actions right), the body,
 * and an optional status bar (validity, size, line counts…). Use around the main interactive area.
 */
export function ToolFrame({
  toolbar,
  actions,
  status,
  children,
  className,
  label,
}: {
  toolbar?: React.ReactNode;
  actions?: React.ReactNode;
  status?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  /** Accessible name for the workspace region. */
  label?: string;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "overflow-hidden rounded-[12px] border border-line-strong bg-surface shadow-[0_1px_2px_rgb(23_26_34/0.04),0_16px_40px_-28px_rgb(23_26_34/0.28)]",
        className,
      )}
    >
      {(toolbar || actions) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-[#fbfbfc] px-3 py-2">
          <div className="flex min-w-0 flex-wrap items-center gap-2">{toolbar}</div>
          {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
        </div>
      )}
      <div className="min-w-0">{children}</div>
      {status && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-line bg-[#fbfbfc] px-3 py-1.5 font-mono text-[11.5px] text-muted">
          {status}
        </div>
      )}
    </div>
  );
}

/** One item in a ToolFrame status bar. tone adds an icon so state is never colour-only. */
export function StatusItem({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone?: "ok" | "bad" | "warn" | "muted";
}) {
  const Icon = tone === "ok" ? CheckCircle2 : tone === "bad" ? XCircle : tone === "warn" ? AlertCircle : null;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1",
        tone === "ok" && "text-ok",
        tone === "bad" && "text-bad",
        tone === "warn" && "text-[#a86513]",
      )}
    >
      {Icon && <Icon className="size-3.5" aria-hidden />}
      {children}
    </span>
  );
}

/** Friendly empty state for result areas. */
export function EmptyState({
  icon,
  title,
  children,
  action,
  className,
}: {
  icon?: React.ReactNode;
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-2 px-6 py-10 text-center", className)}>
      {icon && (
        <span className="grid size-10 place-items-center rounded-[10px] border border-line bg-bg text-muted">{icon}</span>
      )}
      <p className="text-[14px] font-medium text-ink">{title}</p>
      {children && <div className="max-w-sm text-[13px] leading-relaxed text-muted">{children}</div>}
      {action && <div className="mt-1">{action}</div>}
    </div>
  );
}
