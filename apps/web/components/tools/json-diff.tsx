"use client";
import { ArrowLeftRight, CheckCircle2, Download, Eraser, FileJson, GitCompare, MinusCircle, PlusCircle } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { CopyButton, downloadText } from "@/components/ui/copy-button";
import {
  diffJson,
  diffJsonReport,
  diffTextReport,
  lineMarker,
  prettyLines,
  summarize,
  type DiffEntry,
  type DiffKind,
} from "@/lib/tools/json-diff";
import { preview } from "@/lib/tools/json-parse";
import { CodeInput, Panel, Segmented, StatusItem, Toggle, ToolButton, ToolFrame } from "./tool-ui";
import { BufferStatus, FramePanes, Pane, ResultBanner, SampleEmpty } from "./json-workspace";
import { JsonErrorNotice, useParsed } from "./json-common";
import { cn } from "@/lib/cn";

const SAMPLE_A = JSON.stringify(
  {
    id: 101,
    name: "Arjun",
    plan: { code: "developer", monitors: 25 },
    roles: ["admin", "billing"],
    created_at: "2026-11-02T08:00:00Z",
    legacy_id: "u-101",
  },
  null,
  2,
);
const SAMPLE_B = JSON.stringify(
  {
    name: "Arjun",
    id: "101",
    plan: { code: "agency", monitors: 100, clients: 15 },
    roles: ["billing", "admin"],
    created_at: "2026-11-02T08:00:00Z",
  },
  null,
  2,
);

const MAX_LINES = 3000;

const KIND_META: Record<DiffKind, { label: string; sign: string; Icon: typeof PlusCircle; badge: string; line: string; text: string }> = {
  added: { label: "Added", sign: "+", Icon: PlusCircle, badge: "bg-ok-soft text-ok", line: "bg-ok-soft", text: "text-ok" },
  removed: { label: "Removed", sign: "−", Icon: MinusCircle, badge: "bg-bad-soft text-bad", line: "bg-bad-soft", text: "text-bad" },
  changed: { label: "Changed", sign: "~", Icon: ArrowLeftRight, badge: "bg-warn-soft text-[#a86513]", line: "bg-warn-soft", text: "text-[#a86513]" },
};

export function JsonDiff() {
  const leftId = useId();
  const rightId = useId();
  const [left, setLeft] = useState("");
  const [right, setRight] = useState("");
  const [ignoreOrder, setIgnoreOrder] = useState(false);
  const [view, setView] = useState<"list" | "side">("list");
  const [tab, setTab] = useState<"left" | "right">("left");
  const pa = useParsed(left);
  const pb = useParsed(right);
  const opts = useMemo(() => ({ arrayOrder: !ignoreOrder }), [ignoreOrder]);

  const entries = useMemo<DiffEntry[] | null>(() => {
    if (!pa?.ok || !pb?.ok) return null;
    return diffJson(pa.value, pb.value, opts);
  }, [pa, pb, opts]);

  const summary = entries ? summarize(entries) : null;
  const text = entries ? diffTextReport(entries, opts) : "";
  const loadSample = () => {
    setLeft(SAMPLE_A);
    setRight(SAMPLE_B);
  };

  return (
    <div className="flex flex-col gap-4">
      <ToolFrame
        label="JSON diff workspace"
        toolbar={
          <Toggle
            checked={ignoreOrder}
            onChange={setIgnoreOrder}
            label="Ignore array order"
            hint="Treat [1, 2] and [2, 1] as equal; objects in arrays are matched by id when possible."
          />
        }
        actions={
          <>
            <ToolButton onClick={loadSample}>
              <FileJson className="size-3.5" aria-hidden />
              Load sample
            </ToolButton>
            <ToolButton
              onClick={() => {
                const l = left;
                setLeft(right);
                setRight(l);
              }}
              disabled={!left && !right}
            >
              <ArrowLeftRight className="size-3.5" aria-hidden />
              Swap
            </ToolButton>
            <ToolButton
              onClick={() => {
                setLeft("");
                setRight("");
              }}
              disabled={!left && !right}
            >
              <Eraser className="size-3.5" aria-hidden />
              Reset
            </ToolButton>
          </>
        }
        status={
          <>
            {entries && summary ? (
              summary.total === 0 ? (
                <StatusItem tone="ok">Identical</StatusItem>
              ) : (
                <StatusItem tone="warn">
                  {summary.total} difference{summary.total === 1 ? "" : "s"}: +{summary.added} −{summary.removed} ~{summary.changed}
                </StatusItem>
              )
            ) : (pa && !pa.ok) || (pb && !pb.ok) ? (
              <StatusItem tone="bad">Fix the invalid JSON to compare</StatusItem>
            ) : (
              <StatusItem tone="muted">Paste JSON into both panels</StatusItem>
            )}
            <span>Array order: {ignoreOrder ? "ignored" : "significant"}</span>
            <span className="ml-auto">Key order and whitespace are ignored</span>
          </>
        }
      >
        <FramePanes
          tab={tab}
          onTab={setTab}
          labels={["Original", "Changed"]}
          left={
            <Pane title={<label htmlFor={leftId}>Original JSON</label>} footer={<BufferStatus text={left} parsed={pa} />}>
              <CodeInput id={leftId} label="Original JSON" value={left} onChange={setLeft} rows={14} className="min-h-[320px]" invalid={pa ? !pa.ok : false} placeholder="Paste the original (old) JSON" />
            </Pane>
          }
          right={
            <Pane title={<label htmlFor={rightId}>Changed JSON</label>} footer={<BufferStatus text={right} parsed={pb} />}>
              <CodeInput id={rightId} label="Changed JSON" value={right} onChange={setRight} rows={14} className="min-h-[320px]" invalid={pb ? !pb.ok : false} placeholder="Paste the changed (new) JSON" />
            </Pane>
          }
        />
      </ToolFrame>

      <section aria-label="Diff result" aria-live="polite" className="flex flex-col gap-3">
        {pa && !pa.ok && <JsonErrorNotice label="Original JSON" text={left} error={pa.error} textareaId={leftId} />}
        {pb && !pb.ok && <JsonErrorNotice label="Changed JSON" text={right} error={pb.error} textareaId={rightId} />}
        {!left && !right && (
          <div className="rounded-[12px] border border-dashed border-line-strong bg-surface">
            <SampleEmpty title="Differences will appear here" onSample={loadSample}>
              Paste an old and a new version of a response to see every added, removed and changed value with its full path.
            </SampleEmpty>
          </div>
        )}

        {entries && summary && (
          <>
            {entries.length === 0 ? (
              <ResultBanner
                tone="ok"
                icon={<CheckCircle2 className="size-5" aria-hidden />}
                title="No differences"
                subtitle={`The documents are semantically identical${ignoreOrder ? " (array order ignored)" : ""}. Key order and whitespace never count as changes.`}
              />
            ) : (
              <ResultBanner
                tone="warn"
                icon={<GitCompare className="size-5" aria-hidden />}
                title={`${summary.total} difference${summary.total === 1 ? "" : "s"} found`}
                chips={(["added", "removed", "changed"] as DiffKind[]).map((k) => {
                  const m = KIND_META[k];
                  return (
                    <span key={k} className={cn("inline-flex items-center gap-1 rounded-full bg-surface px-2 py-0.5 text-[12px] font-medium", m.text)}>
                      <m.Icon className="size-3.5" aria-hidden />
                      {summary[k]} {m.label.toLowerCase()}
                    </span>
                  );
                })}
                actions={
                  <>
                    <CopyButton value={text} label="Copy summary" />
                    <ToolButton onClick={() => downloadText("json-diff-report.json", diffJsonReport(entries, opts))}>
                      <Download className="size-3.5" aria-hidden />
                      JSON report
                    </ToolButton>
                    <ToolButton onClick={() => downloadText("json-diff-report.txt", text, "text/plain")}>
                      <Download className="size-3.5" aria-hidden />
                      Text report
                    </ToolButton>
                  </>
                }
              />
            )}

            {entries.length > 0 && (
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[14px] font-semibold text-ink">{view === "list" ? "Change list" : "Side-by-side highlight"}</h3>
                <Segmented
                  label="Result view"
                  value={view}
                  onChange={setView}
                  options={[
                    { value: "list", label: "Changes" },
                    { value: "side", label: "Side by side" },
                  ]}
                />
              </div>
            )}
            {entries.length > 0 && view === "list" && <ChangeList entries={entries} />}
            {entries.length > 0 && view === "side" && pa?.ok && pb?.ok && (
              <SideBySide a={pa.value} b={pb.value} entries={entries} />
            )}
          </>
        )}
      </section>
    </div>
  );
}

function ChangeList({ entries }: { entries: DiffEntry[] }) {
  return (
    <div className="overflow-x-auto rounded-[10px] border border-line bg-surface">
      <table className="w-full min-w-[600px] border-collapse text-left text-[13px]">
        <caption className="sr-only">List of differences</caption>
        <thead>
          <tr className="border-b border-line bg-[#fbfbfc] text-[12px] text-muted">
            <th scope="col" className="px-3 py-2 font-medium">Change</th>
            <th scope="col" className="px-3 py-2 font-medium">Path</th>
            <th scope="col" className="px-3 py-2 font-medium">Old value</th>
            <th scope="col" className="px-3 py-2 font-medium">New value</th>
          </tr>
        </thead>
        <tbody>
          {entries.map((e, i) => {
            const m = KIND_META[e.kind];
            return (
              <tr key={`${e.kind}-${e.pointer}-${i}`} className="border-b border-line align-top last:border-0">
                <td className="px-3 py-2">
                  <span className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium", m.badge)}>
                    <m.Icon className="size-3.5" aria-hidden />
                    {m.label}
                  </span>
                  {e.typeChange && <div className="mt-1 text-[12px] text-muted">type {e.typeChange}</div>}
                </td>
                <td className="px-3 py-2">
                  <code className="font-mono text-[12.5px] text-ink [overflow-wrap:anywhere]">{e.path}</code>
                </td>
                <td className="px-3 py-2 font-mono text-[12px] text-muted [overflow-wrap:anywhere]">
                  {e.kind === "added" ? "—" : preview(e.oldValue, 160)}
                </td>
                <td className="px-3 py-2 font-mono text-[12px] text-ink [overflow-wrap:anywhere]">
                  {e.kind === "removed" ? "—" : preview(e.newValue, 160)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function SideBySide({ a, b, entries }: { a: unknown; b: unknown; entries: DiffEntry[] }) {
  const { leftLines, rightLines, leftMarks, rightMarks } = useMemo(() => {
    const lm = new Map<string, DiffKind>();
    const rm = new Map<string, DiffKind>();
    for (const e of entries) {
      if (e.kind === "removed") lm.set(e.oldPointer, "removed");
      if (e.kind === "added") rm.set(e.pointer, "added");
      if (e.kind === "changed") {
        lm.set(e.oldPointer, "changed");
        rm.set(e.pointer, "changed");
      }
    }
    return { leftLines: prettyLines(a), rightLines: prettyLines(b), leftMarks: lm, rightMarks: rm };
  }, [a, b, entries]);

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <DiffPane title="Original" lines={leftLines} marks={leftMarks} />
      <DiffPane title="Changed" lines={rightLines} marks={rightMarks} />
    </div>
  );
}

function DiffPane({ title, lines, marks }: { title: string; lines: { text: string; pointer: string }[]; marks: Map<string, DiffKind> }) {
  const shown = lines.slice(0, MAX_LINES);
  return (
    <Panel title={title} bodyClassName="max-h-[560px] overflow-auto">
      <ol className="code-area m-0 min-w-max list-none py-2 text-[12.5px]" aria-label={`${title} document with highlighted differences`}>
        {shown.map((l, i) => {
          const k = lineMarker(l.pointer, marks);
          const m = k ? KIND_META[k] : null;
          return (
            <li key={i} className={cn("flex pr-3", m?.line)}>
              <span className="w-10 shrink-0 select-none pr-2 text-right text-[#a0a6b3]">{i + 1}</span>
              <span className="w-4 shrink-0 select-none text-center font-semibold text-ink" aria-hidden={!m}>
                {m ? m.sign : ""}
                {m && <span className="sr-only"> {m.label}: </span>}
              </span>
              <span className="whitespace-pre text-ink">{l.text}</span>
            </li>
          );
        })}
      </ol>
      {lines.length > MAX_LINES && (
        <p className="border-t border-line px-3 py-2 text-[12px] text-muted">
          Showing the first {MAX_LINES} of {lines.length} lines. The change list and reports include every difference.
        </p>
      )}
    </Panel>
  );
}
