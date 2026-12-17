"use client";
import { ArrowLeftRight, AlertCircle, ListChecks, MinusCircle, PlusCircle, Type } from "lucide-react";
import { errorExcerpt, formatJsonError, parseJson, type JsonError, type ParseResult } from "@/lib/tools/json-parse";
import { KIND_LABEL, type Finding, type FindingKind } from "@/lib/tools/json-validate";
import { Notice, Segmented, ToolButton } from "./tool-ui";
import { cn } from "@/lib/cn";
import { useDeferredValue, useMemo } from "react";

/** Parse JSON text, deferred so typing stays responsive on large inputs. `null` for empty input. */
export function useParsed(text: string): ParseResult | null {
  const deferred = useDeferredValue(text);
  return useMemo(() => (deferred.trim() ? parseJson(deferred) : null), [deferred]);
}

/** Put the caret on the error position in a textarea. */
export function focusOffset(textareaId: string, offset: number) {
  const el = document.getElementById(textareaId) as HTMLTextAreaElement | null;
  if (!el) return;
  el.focus();
  el.setSelectionRange(offset, Math.min(offset + 1, el.value.length));
  // Scroll the caret line into view.
  const line = el.value.slice(0, offset).split("\n").length;
  const lh = parseFloat(getComputedStyle(el).lineHeight) || 20;
  el.scrollTop = Math.max(0, (line - 3) * lh);
}

/** Syntax error with line/column, the offending line and a caret, and a "go to error" action. */
export function JsonErrorNotice({
  label,
  text,
  error,
  textareaId,
}: {
  label: string;
  text: string;
  error: JsonError;
  textareaId?: string;
}) {
  const ex = errorExcerpt(text, error);
  return (
    <Notice tone="bad" title={`${label}: invalid JSON`}>
      <p>{formatJsonError(error)}</p>
      <pre className="code-area mt-2 overflow-x-auto rounded-[6px] border border-[#f1cccc] bg-surface px-2 py-1.5 text-[12.5px]">
        <span className="text-muted select-none">{String(error.line).padStart(4, " ")} | </span>
        {ex.lineText}
        {"\n"}
        <span className="select-none">{"       "}</span>
        <span className="font-bold text-bad">{ex.caret}</span>
      </pre>
      {textareaId && (
        <ToolButton className="mt-2 h-7 text-[12px]" onClick={() => focusOffset(textareaId, error.offset)}>
          Go to error
        </ToolButton>
      )}
    </Notice>
  );
}

/** Two-panel layout: side by side on large screens, tabs on small screens. */
export function SplitPanels({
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
      <Segmented
        className="mb-3 lg:hidden"
        label="Panel"
        value={tab}
        onChange={onTab}
        options={[
          { value: "left", label: labels[0] },
          { value: "right", label: labels[1] },
        ]}
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <div className={cn("min-w-0", tab === "left" ? "block" : "hidden lg:block")}>{left}</div>
        <div className={cn("min-w-0", tab === "right" ? "block" : "hidden lg:block")}>{right}</div>
      </div>
    </div>
  );
}

const KIND_ICON: Record<FindingKind, typeof AlertCircle> = {
  missing: MinusCircle,
  type: ArrowLeftRight,
  unexpected: PlusCircle,
  format: Type,
  enum: ListChecks,
  other: AlertCircle,
};

const KIND_CLS: Record<FindingKind, string> = {
  missing: "bg-bad-soft text-bad",
  type: "bg-warn-soft text-[#a86513]",
  unexpected: "bg-info-soft text-info",
  format: "bg-warn-soft text-[#a86513]",
  enum: "bg-warn-soft text-[#a86513]",
  other: "bg-[#eef0f4] text-muted",
};

export function KindBadge({ kind }: { kind: FindingKind }) {
  const Icon = KIND_ICON[kind];
  return (
    <span className={cn("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-medium", KIND_CLS[kind])}>
      <Icon className="size-3.5" aria-hidden />
      {KIND_LABEL[kind]}
    </span>
  );
}

/** Findings table (desktop) / list (mobile). */
export function FindingsTable({ findings }: { findings: Finding[] }) {
  return (
    <div className="overflow-x-auto rounded-[10px] border border-line bg-surface">
      <table className="w-full min-w-[640px] border-collapse text-left text-[13px]">
        <caption className="sr-only">Validation problems</caption>
        <thead>
          <tr className="border-b border-line bg-[#fbfbfc] text-[12px] text-muted">
            <th scope="col" className="px-3 py-2 font-medium">Problem</th>
            <th scope="col" className="px-3 py-2 font-medium">Path</th>
            <th scope="col" className="px-3 py-2 font-medium">Details</th>
            <th scope="col" className="px-3 py-2 font-medium">Expected</th>
            <th scope="col" className="px-3 py-2 font-medium">Actual</th>
          </tr>
        </thead>
        <tbody>
          {findings.map((f, i) => (
            <tr key={`${f.kind}-${f.pointer}-${i}`} className="border-b border-line last:border-0 align-top">
              <td className="px-3 py-2">
                <KindBadge kind={f.kind} />
              </td>
              <td className="px-3 py-2">
                <code className="font-mono text-[12.5px] text-ink [overflow-wrap:anywhere]">{f.path}</code>
                <div className="font-mono text-[11.5px] text-muted [overflow-wrap:anywhere]">{f.pointer}</div>
              </td>
              <td className="px-3 py-2 text-ink">{f.message}</td>
              <td className="px-3 py-2 font-mono text-[12px] text-muted [overflow-wrap:anywhere]">{f.expected ?? "—"}</td>
              <td className="px-3 py-2 font-mono text-[12px] text-muted [overflow-wrap:anywhere]">{f.actual ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function prettyJson(v: unknown, indent: number | string = 2): string {
  return JSON.stringify(v, null, indent);
}

export function byteSize(s: string): string {
  const b = new TextEncoder().encode(s).length;
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
  return `${(b / 1024 / 1024).toFixed(2)} MB`;
}
