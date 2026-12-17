"use client";
import { resultRevealClass } from "@/components/marketing/motion/result-reveal";
import { FileJson } from "lucide-react";
import type { ParseResult } from "@/lib/tools/json-parse";
import { cn } from "@/lib/cn";
import { EmptyState, Segmented, StatusItem, ToolButton } from "./tool-ui";

/** Line + byte counts for a text buffer. */
export function textStats(s: string): { lines: number; bytes: number } {
  if (!s) return { lines: 0, bytes: 0 };
  return { lines: s.split("\n").length, bytes: new TextEncoder().encode(s).length };
}

export function fmtBytes(b: number): string {
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(2)} MB`;
}

/** Status-bar items for one JSON buffer: validity (icon + label), lines, size. */
export function BufferStatus({ label, text, parsed }: { label?: string; text: string; parsed: ParseResult | null }) {
  const st = textStats(text);
  return (
    <>
      {label && <span className="text-ink">{label}</span>}
      {!parsed ? (
        <StatusItem tone="muted">Empty</StatusItem>
      ) : parsed.ok ? (
        <StatusItem tone="ok">Valid JSON</StatusItem>
      ) : (
        <StatusItem tone="bad">
          Invalid at {parsed.error.line}:{parsed.error.column}
        </StatusItem>
      )}
      <span>
        {st.lines} {st.lines === 1 ? "line" : "lines"}
      </span>
      <span>{fmtBytes(st.bytes)}</span>
    </>
  );
}

/** Pane inside a ToolFrame: a compact header (label + actions) above the editor/output. */
export function Pane({
  title,
  actions,
  footer,
  children,
  className,
  dark,
}: {
  title: React.ReactNode;
  actions?: React.ReactNode;
  footer?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  dark?: boolean;
}) {
  return (
    <div className={cn("flex min-w-0 flex-1 flex-col", dark ? "bg-[#141821]" : "bg-surface", className)}>
      <div
        className={cn(
          "flex min-h-10 flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5",
          dark ? "border-[#262c38] bg-[#1a1f2a] text-[#e3e7ef]" : "border-line bg-surface text-ink",
        )}
      >
        <h3 className="text-[12.5px] font-semibold">{title}</h3>
        {actions && <div className="flex flex-wrap items-center gap-1.5">{actions}</div>}
      </div>
      <div className="flex min-w-0 flex-1 flex-col [&>pre]:flex-1 [&>textarea]:flex-1">{children}</div>
      {footer && (
        <div
          className={cn(
            "flex flex-wrap items-center gap-x-3 gap-y-1 border-t px-3 py-1 font-mono text-[11.5px]",
            dark ? "border-[#262c38] text-[#8f98ab]" : "border-line text-muted",
          )}
        >
          {footer}
        </div>
      )}
    </div>
  );
}

/**
 * Two panes inside a ToolFrame: side by side with a divider on lg screens, tabs on smaller screens.
 */
export function FramePanes({
  tab,
  onTab,
  labels,
  left,
  right,
}: {
  tab: "left" | "right";
  onTab: (t: "left" | "right") => void;
  labels: [string, string];
  left: React.ReactNode;
  right: React.ReactNode;
}) {
  return (
    <div>
      <div className="border-b border-line px-3 py-2 lg:hidden">
        <Segmented
          label="Panel"
          value={tab}
          onChange={onTab}
          options={[
            { value: "left", label: labels[0] },
            { value: "right", label: labels[1] },
          ]}
        />
      </div>
      <div className="grid lg:grid-cols-2 lg:divide-x lg:divide-line">
        <div className={cn("min-w-0 flex-col", tab === "left" ? "flex" : "hidden lg:flex")}>{left}</div>
        <div className={cn("min-w-0 flex-col", tab === "right" ? "flex" : "hidden lg:flex")}>{right}</div>
      </div>
    </div>
  );
}

/** Group of toolbar controls with a small visible label. */
export function ToolbarGroup({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2">
      <span className="hidden text-[11.5px] font-medium uppercase tracking-wide text-muted sm:inline">{label}</span>
      {children}
    </div>
  );
}

export function ToolbarDivider() {
  return <span aria-hidden className="mx-1 hidden h-5 w-px bg-line sm:block" />;
}

/** Empty result area with a "Load sample" call to action. */
export function SampleEmpty({
  title,
  children,
  onSample,
  className,
}: {
  title: string;
  children?: React.ReactNode;
  onSample: () => void;
  className?: string;
}) {
  return (
    <EmptyState
      className={className}
      icon={<FileJson className="size-5" aria-hidden />}
      title={title}
      action={
        <ToolButton onClick={onSample}>
          <FileJson className="size-3.5" aria-hidden />
          Load sample
        </ToolButton>
      }
    >
      {children}
    </EmptyState>
  );
}

/** Large result banner (pass / fail / warn) with counts and actions. Icon + text, never colour alone. */
export function ResultBanner({
  tone,
  icon,
  title,
  subtitle,
  chips,
  actions,
}: {
  tone: "ok" | "bad" | "warn";
  icon: React.ReactNode;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  chips?: React.ReactNode;
  actions?: React.ReactNode;
}) {
  return (
    <div
      role={tone === "bad" ? "alert" : "status"}
      className={cn(
        resultRevealClass,
        "flex flex-col gap-3 rounded-[12px] border px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between",
        tone === "ok" && "border-[#cde8dc] bg-ok-soft",
        tone === "bad" && "border-[#f1cccc] bg-bad-soft",
        tone === "warn" && "border-[#f0d6b2] bg-warn-soft",
      )}
    >
      <div className="flex min-w-0 items-start gap-3">
        <span
          className={cn(
            "grid size-9 shrink-0 place-items-center rounded-[9px] bg-surface",
            tone === "ok" && "text-ok",
            tone === "bad" && "text-bad",
            tone === "warn" && "text-[#a86513]",
          )}
        >
          {icon}
        </span>
        <div className="min-w-0">
          <p
            className={cn(
              "text-[15px] font-semibold",
              tone === "ok" && "text-ok",
              tone === "bad" && "text-bad",
              tone === "warn" && "text-[#a86513]",
            )}
          >
            {title}
          </p>
          {subtitle && <div className="mt-0.5 text-[13px] text-ink">{subtitle}</div>}
          {chips && <div className="mt-2 flex flex-wrap items-center gap-1.5">{chips}</div>}
        </div>
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
