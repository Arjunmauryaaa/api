"use client";
import { AlertTriangle, Download, Eraser, FileJson, ListChecks } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { CopyButton, downloadText } from "@/components/ui/copy-button";
import { generateSchema } from "@/lib/tools/json-schema-gen";
import { CodeInput, CodeOutput, StatusItem, Toggle, ToolButton, ToolFrame } from "./tool-ui";
import { JsonErrorNotice, useParsed } from "./json-common";
import { BufferStatus, FramePanes, Pane, SampleEmpty, fmtBytes, textStats } from "./json-workspace";

const SAMPLE = JSON.stringify(
  {
    id: 3912,
    email: "ops@northwind.example",
    website: "https://northwind.example",
    created_at: "2026-12-17T10:30:00Z",
    uptime_percent: 99.98,
    active: true,
    owner: { id: "3f2504e0-4f89-41d3-9a0c-0305e82c3301", name: "Meera Iyer" },
    monitors: [
      { name: "Checkout API", interval_seconds: 60, last_status: "up" },
      { name: "Auth API", interval_seconds: 300, last_status: "down", incident_id: "inc_77" },
    ],
    archived_at: null,
  },
  null,
  2,
);

export function JsonSchemaGenerator() {
  const inputId = useId();
  const [input, setInput] = useState("");
  const [requireAll, setRequireAll] = useState(false);
  const [detectFormats, setDetectFormats] = useState(true);
  const [noAdditional, setNoAdditional] = useState(false);
  const [tab, setTab] = useState<"left" | "right">("left");
  const parsed = useParsed(input);

  const result = useMemo(() => {
    if (!parsed?.ok) return null;
    return generateSchema(parsed.value, { requireAll, detectFormats, noAdditional });
  }, [parsed, requireAll, detectFormats, noAdditional]);
  const output = result ? JSON.stringify(result.schema, null, 2) : "";
  const propCount = output ? (output.match(/"properties"/g) ?? []).length : 0;
  const outStats = textStats(output);
  const loadSample = () => {
    setInput(SAMPLE);
    setTab("right");
  };

  return (
    <div className="flex flex-col gap-4">
      <div
        role="note"
        className="flex items-start gap-3 rounded-[12px] border border-[#f0d6b2] bg-warn-soft px-4 py-3 text-[13.5px] text-ink"
      >
        <span className="grid size-8 shrink-0 place-items-center rounded-[8px] bg-surface text-[#a86513]">
          <AlertTriangle className="size-4" aria-hidden />
        </span>
        <p className="leading-relaxed">
          <strong className="font-semibold text-[#a86513]">One example is not a specification.</strong> The schema only
          describes what this sample contains. It cannot know about optional fields that are absent, other valid values
          (for example a field that is sometimes null), or limits such as minimum length. Review it before using it as a
          contract.
        </p>
      </div>

      <ToolFrame
        label="JSON Schema generator workspace"
        toolbar={
          <div className="flex flex-wrap items-start gap-x-6 gap-y-2 py-1">
            <Toggle checked={requireAll} onChange={setRequireAll} label="Mark all fields required" hint="Otherwise keys missing from some array items are optional." />
            <Toggle checked={detectFormats} onChange={setDetectFormats} label="Detect string formats" hint="email, date-time, date, uri, uuid, ipv4" />
            <Toggle checked={noAdditional} onChange={setNoAdditional} label="Disallow additional properties" hint={'Adds "additionalProperties": false.'} />
          </div>
        }
        actions={
          <>
            <ToolButton onClick={loadSample}>
              <FileJson className="size-3.5" aria-hidden />
              Load sample
            </ToolButton>
            <ToolButton onClick={() => setInput("")} disabled={!input}>
              <Eraser className="size-3.5" aria-hidden />
              Reset
            </ToolButton>
          </>
        }
        status={
          <>
            {!parsed ? (
              <StatusItem tone="muted">Waiting for an example</StatusItem>
            ) : parsed.ok ? (
              <StatusItem tone="ok">Schema generated · draft 2020-12</StatusItem>
            ) : (
              <StatusItem tone="bad">
                Example is invalid at line {parsed.error.line}, column {parsed.error.column}
              </StatusItem>
            )}
            {result && (
              <>
                <span>
                  {propCount} object{propCount === 1 ? "" : "s"} described
                </span>
                <span>
                  {result.notes.length} note{result.notes.length === 1 ? "" : "s"} to review
                </span>
              </>
            )}
            <span className="ml-auto">Generated in your browser</span>
          </>
        }
      >
        <FramePanes
          tab={tab}
          onTab={setTab}
          labels={["Example JSON", "Schema"]}
          left={
            <Pane title={<label htmlFor={inputId}>Example JSON</label>} footer={<BufferStatus text={input} parsed={parsed} />}>
              <CodeInput id={inputId} label="Example JSON" value={input} onChange={setInput} rows={22} className="min-h-[440px]" invalid={parsed ? !parsed.ok : false} placeholder="Paste an example JSON response" />
            </Pane>
          }
          right={
            <Pane
              title="Generated JSON Schema (draft 2020-12)"
              actions={
                <>
                  <CopyButton value={output} label="Copy" />
                  <ToolButton disabled={!output} onClick={() => downloadText("schema.json", output)}>
                    <Download className="size-3.5" aria-hidden />
                    Download
                  </ToolButton>
                </>
              }
              footer={
                output ? (
                  <>
                    <span>
                      {outStats.lines} {outStats.lines === 1 ? "line" : "lines"}
                    </span>
                    <span>{fmtBytes(outStats.bytes)}</span>
                  </>
                ) : (
                  <span>No schema yet</span>
                )
              }
            >
              {!input ? (
                <SampleEmpty className="min-h-[440px]" title="Your schema will appear here" onSample={loadSample}>
                  Paste an example response on the left. Types, nested objects, array items and common string formats are
                  inferred automatically.
                </SampleEmpty>
              ) : (
                <CodeOutput
                  value={output}
                  label="Generated JSON Schema"
                  className="max-h-[560px] min-h-[440px]"
                  empty={parsed && !parsed.ok ? "Fix the error in the example to generate a schema." : "Generating…"}
                />
              )}
            </Pane>
          }
        />
      </ToolFrame>

      <section aria-label="Generation notes" aria-live="polite" className="flex flex-col gap-3">
        {parsed && !parsed.ok && <JsonErrorNotice label="Example JSON" text={input} error={parsed.error} textareaId={inputId} />}
        {result && result.notes.length > 0 && (
          <div className="overflow-hidden rounded-[12px] border border-line bg-surface">
            <h3 className="flex items-center gap-2 border-b border-line bg-[#fbfbfc] px-4 py-2.5 text-[13.5px] font-semibold text-ink">
              <ListChecks className="size-4 text-muted" aria-hidden />
              Things to review ({result.notes.length})
            </h3>
            <ul className="max-h-64 divide-y divide-line overflow-auto">
              {result.notes.map((n, i) => (
                <li key={`${n.path}-${i}`} className="flex flex-col gap-0.5 px-4 py-2 text-[13px] sm:flex-row sm:gap-3">
                  <code className="shrink-0 font-mono text-[12.5px] text-ink sm:w-56 sm:truncate">{n.path}</code>
                  <span className="text-muted">{n.message}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </div>
  );
}
