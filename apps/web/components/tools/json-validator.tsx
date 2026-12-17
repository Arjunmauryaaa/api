"use client";
import { CheckCircle2, Eraser, FileJson, MinusCircle, PlusCircle, ArrowLeftRight, XCircle } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { Select } from "@/components/ui/field";
import { compareWithExample, validateAgainstSchema, type KeyItem } from "@/lib/tools/json-validate";
import { CodeInput, Segmented, StatusItem, Toggle, ToolButton, ToolFrame } from "./tool-ui";
import { BufferStatus, FramePanes, Pane, ResultBanner, SampleEmpty, ToolbarGroup } from "./json-workspace";
import { FindingsTable, JsonErrorNotice, useParsed } from "./json-common";
import { cn } from "@/lib/cn";

type Mode = "syntax" | "schema" | "example";

const EXAMPLE_SCHEMAS: { id: string; label: string; data: string; schema: string }[] = [
  {
    id: "user",
    label: "User profile",
    data: JSON.stringify({ id: "101", name: "Arjun", email: "arjun@example", role: "owner", nickname: "AJ" }, null, 2),
    schema: JSON.stringify(
      {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        required: ["userId", "name", "email"],
        properties: {
          userId: { type: "integer" },
          id: { type: "integer" },
          name: { type: "string", minLength: 1 },
          email: { type: "string", format: "email" },
          role: { enum: ["admin", "member", "viewer"] },
        },
      },
      null,
      2,
    ),
  },
  {
    id: "orders",
    label: "Paginated order list",
    data: JSON.stringify(
      {
        data: [
          { id: 1, total: 499.0, currency: "INR", created_at: "2026-12-01T09:00:00Z" },
          { id: 2, total: "1200", currency: "INR", created_at: "yesterday" },
        ],
        page: 1,
        has_more: false,
      },
      null,
      2,
    ),
    schema: JSON.stringify(
      {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        required: ["data", "page", "has_more"],
        properties: {
          data: {
            type: "array",
            items: {
              type: "object",
              required: ["id", "total", "currency", "created_at"],
              properties: {
                id: { type: "integer" },
                total: { type: "number", minimum: 0 },
                currency: { type: "string", pattern: "^[A-Z]{3}$" },
                created_at: { type: "string", format: "date-time" },
              },
            },
          },
          page: { type: "integer", minimum: 1 },
          has_more: { type: "boolean" },
        },
      },
      null,
      2,
    ),
  },
  {
    id: "webhook",
    label: "Webhook event",
    data: JSON.stringify(
      { version: "2026-12-01", event: "incident.opened", incident_id: "inc_9f2", status: "down", timestamp: "2026-12-17T10:30:00Z" },
      null,
      2,
    ),
    schema: JSON.stringify(
      {
        $schema: "https://json-schema.org/draft/2020-12/schema",
        type: "object",
        required: ["version", "event", "incident_id", "monitor_id", "status", "timestamp"],
        properties: {
          version: { type: "string" },
          event: { enum: ["incident.opened", "incident.resolved", "test"] },
          incident_id: { type: "string" },
          monitor_id: { type: "string" },
          status: { enum: ["up", "down", "degraded"] },
          timestamp: { type: "string", format: "date-time" },
        },
        additionalProperties: false,
      },
      null,
      2,
    ),
  },
];

const EXAMPLE_PAIR = {
  expected: JSON.stringify({ userId: 101, name: "Arjun", plan: { code: "free", seats: 3 } }, null, 2),
  actual: JSON.stringify({ id: 101, name: "Arjun", plan: { code: "free", seats: "3" } }, null, 2),
};

export function JsonValidator() {
  const dataId = useId();
  const secondId = useId();
  const [mode, setMode] = useState<Mode>("syntax");
  const [data, setData] = useState("");
  const [schemaText, setSchemaText] = useState("");
  const [expectedText, setExpectedText] = useState("");
  const [flagUnknown, setFlagUnknown] = useState(false);
  const [exampleId, setExampleId] = useState(EXAMPLE_SCHEMAS[0].id);
  const [tab, setTab] = useState<"left" | "right">("left");

  const parsedData = useParsed(data);
  const parsedSchema = useParsed(schemaText);
  const parsedExpected = useParsed(expectedText);

  const schemaResult = useMemo(() => {
    if (mode !== "schema" || !parsedData?.ok || !parsedSchema?.ok) return null;
    return validateAgainstSchema(parsedData.value, parsedSchema.value, { flagUnknown });
  }, [mode, parsedData, parsedSchema, flagUnknown]);

  const comparison = useMemo(() => {
    if (mode !== "example" || !parsedData?.ok || !parsedExpected?.ok) return null;
    return compareWithExample(parsedExpected.value, parsedData.value);
  }, [mode, parsedData, parsedExpected]);

  const loadSample = () => {
    if (mode === "syntax") setData('{\n  "status": "ok",\n  "items": [1, 2, 3,],\n  \'region\': "ap-south-1"\n}');
    else if (mode === "schema") {
      const ex = EXAMPLE_SCHEMAS.find((x) => x.id === exampleId) ?? EXAMPLE_SCHEMAS[0];
      setData(ex.data);
      setSchemaText(ex.schema);
    } else {
      setData(EXAMPLE_PAIR.actual);
      setExpectedText(EXAMPLE_PAIR.expected);
    }
  };

  const reset = () => {
    setData("");
    setSchemaText("");
    setExpectedText("");
  };

  const dataLabel = mode === "example" ? "Actual JSON" : "JSON data";
  const dataPane = (
    <Pane title={<label htmlFor={dataId}>{dataLabel}</label>} footer={<BufferStatus text={data} parsed={parsedData} />}
      actions={
        <ToolButton onClick={() => setData("")} disabled={!data}>
          Clear
        </ToolButton>
      }
    >
      <CodeInput id={dataId} label={dataLabel} value={data} onChange={setData} rows={18} className="min-h-[380px]" invalid={parsedData ? !parsedData.ok : false} placeholder="Paste the JSON to validate" />
    </Pane>
  );
  const secondPane =
    mode === "schema" ? (
      <Pane title={<label htmlFor={secondId}>JSON Schema (draft 2020-12)</label>} footer={<BufferStatus text={schemaText} parsed={parsedSchema} />}
        actions={
          <ToolButton onClick={() => setSchemaText("")} disabled={!schemaText}>
            Clear
          </ToolButton>
        }
      >
        <CodeInput id={secondId} label="JSON Schema" value={schemaText} onChange={setSchemaText} rows={18} className="min-h-[380px]" invalid={parsedSchema ? !parsedSchema.ok : false} placeholder='{"type": "object", "required": ["id"], "properties": {"id": {"type": "integer"}}}' />
      </Pane>
    ) : (
      <Pane title={<label htmlFor={secondId}>Expected example</label>} footer={<BufferStatus text={expectedText} parsed={parsedExpected} />}
        actions={
          <ToolButton onClick={() => setExpectedText("")} disabled={!expectedText}>
            Clear
          </ToolButton>
        }
      >
        <CodeInput id={secondId} label="Expected example JSON" value={expectedText} onChange={setExpectedText} rows={18} className="min-h-[380px]" invalid={parsedExpected ? !parsedExpected.ok : false} placeholder='{"userId": 101, "name": "Arjun"}' />
      </Pane>
    );

  let status: React.ReactNode;
  if (parsedData && !parsedData.ok) status = <StatusItem tone="bad">Invalid JSON at line {parsedData.error.line}, column {parsedData.error.column}</StatusItem>;
  else if (mode === "syntax") status = parsedData ? <StatusItem tone="ok">Valid JSON (RFC 8259)</StatusItem> : <StatusItem tone="muted">Waiting for input</StatusItem>;
  else if (mode === "schema")
    status = schemaResult?.ok ? (
      schemaResult.valid ? <StatusItem tone="ok">Matches the schema</StatusItem> : <StatusItem tone="bad">{schemaResult.findings.length} schema problem{schemaResult.findings.length === 1 ? "" : "s"}</StatusItem>
    ) : schemaResult && !schemaResult.ok ? <StatusItem tone="bad">Schema could not be compiled</StatusItem> : <StatusItem tone="muted">Waiting for data and a schema</StatusItem>;
  else
    status = comparison ? (
      comparison.missing.length + comparison.unexpected.length + comparison.typeMismatches.length === 0 ? (
        <StatusItem tone="ok">Same shape as the example</StatusItem>
      ) : (
        <StatusItem tone="warn">
          {comparison.missing.length} missing · {comparison.unexpected.length} unexpected · {comparison.typeMismatches.length} type
        </StatusItem>
      )
    ) : <StatusItem tone="muted">Waiting for both documents</StatusItem>;

  return (
    <div className="flex flex-col gap-4">
      <ToolFrame
        label="JSON validator workspace"
        toolbar={
          <ToolbarGroup label="Check">
            <Segmented
              label="Validation mode"
              value={mode}
              onChange={(m) => {
                setMode(m);
                setTab("left");
              }}
              options={[
                { value: "syntax", label: "Syntax" },
                { value: "schema", label: "JSON Schema" },
                { value: "example", label: "Expected example" },
              ]}
            />
          </ToolbarGroup>
        }
        actions={
          <>
            <ToolButton onClick={loadSample}>
              <FileJson className="size-3.5" aria-hidden />
              Load sample
            </ToolButton>
            <ToolButton onClick={reset} disabled={!data && !schemaText && !expectedText}>
              <Eraser className="size-3.5" aria-hidden />
              Reset
            </ToolButton>
          </>
        }
        status={
          <>
            {status}
            <span className="ml-auto">Validated in your browser</span>
          </>
        }
      >
        {mode === "schema" && (
          <div className="flex flex-wrap items-end gap-x-6 gap-y-3 border-b border-line px-3 py-2.5">
            <div className="flex flex-col gap-1">
              <label htmlFor={`${secondId}-ex`} className="text-[11.5px] font-medium uppercase tracking-wide text-muted">
                Example schema
              </label>
              <div className="flex gap-2">
                <Select id={`${secondId}-ex`} value={exampleId} onChange={(e) => setExampleId(e.target.value)} className="h-8 w-56 text-[13px]">
                  {EXAMPLE_SCHEMAS.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.label}
                    </option>
                  ))}
                </Select>
                <ToolButton onClick={loadSample}>Load</ToolButton>
              </div>
            </div>
            <Toggle
              checked={flagUnknown}
              onChange={setFlagUnknown}
              label="Flag fields not in schema"
              hint="Report keys the schema does not define, even when additionalProperties is not set."
            />
          </div>
        )}
        {mode === "syntax" ? (
          dataPane
        ) : (
          <FramePanes tab={tab} onTab={setTab} labels={[dataLabel, mode === "schema" ? "Schema" : "Expected"]} left={dataPane} right={secondPane} />
        )}
      </ToolFrame>

      <section aria-label="Validation result" aria-live="polite" className="flex flex-col gap-3">
        {parsedData && !parsedData.ok && <JsonErrorNotice label={dataLabel} text={data} error={parsedData.error} textareaId={dataId} />}
        {mode === "schema" && parsedSchema && !parsedSchema.ok && (
          <JsonErrorNotice label="Schema" text={schemaText} error={parsedSchema.error} textareaId={secondId} />
        )}
        {mode === "example" && parsedExpected && !parsedExpected.ok && (
          <JsonErrorNotice label="Expected example" text={expectedText} error={parsedExpected.error} textareaId={secondId} />
        )}

        {!data && !schemaText && !expectedText && (
          <div className="rounded-[12px] border border-dashed border-line-strong bg-surface">
            <SampleEmpty title="Results will appear here" onSample={loadSample}>
              {mode === "syntax"
                ? "Paste JSON to check its syntax. Errors show the exact line and column."
                : mode === "schema"
                  ? "Paste data and a JSON Schema, or pick an example schema, to list every problem by path."
                  : "Paste the actual response and an expected example to see missing, unexpected and matching keys."}
            </SampleEmpty>
          </div>
        )}

        {mode === "syntax" && parsedData?.ok && (
          <ResultBanner tone="ok" icon={<CheckCircle2 className="size-5" aria-hidden />} title="Valid JSON" subtitle="The input is syntactically valid JSON (RFC 8259)." />
        )}

        {mode === "schema" && schemaResult && !schemaResult.ok && (
          <ResultBanner tone="bad" icon={<XCircle className="size-5" aria-hidden />} title="The schema could not be compiled" subtitle={schemaResult.schemaError} />
        )}
        {mode === "schema" && schemaResult?.ok && (
          <>
            {schemaResult.valid ? (
              <ResultBanner tone="ok" icon={<CheckCircle2 className="size-5" aria-hidden />} title="Valid: the data matches the schema" />
            ) : (
              <ResultBanner
                tone="bad"
                icon={<XCircle className="size-5" aria-hidden />}
                title={`Invalid: ${schemaResult.findings.length} problem${schemaResult.findings.length === 1 ? "" : "s"} found`}
                subtitle="Each problem is listed below with its JSON path and JSON Pointer."
              />
            )}
            {!!schemaResult.findings.length && <FindingsTable findings={schemaResult.findings} />}
          </>
        )}
        {mode === "schema" && parsedData?.ok && !schemaText.trim() && (
          <p className="text-[13px] text-muted">Paste a JSON Schema or load an example schema to validate the data.</p>
        )}

        {mode === "example" && comparison && <ComparisonView c={comparison} />}
        {mode === "example" && parsedData?.ok && !expectedText.trim() && (
          <p className="text-[13px] text-muted">Paste an expected example to compare keys.</p>
        )}
      </section>
    </div>
  );
}

function KeyList({
  title,
  items,
  icon: Icon,
  tone,
  empty,
  detail,
}: {
  title: string;
  items: KeyItem[];
  icon: typeof MinusCircle;
  tone: string;
  empty: string;
  detail?: (i: KeyItem) => string | undefined;
}) {
  return (
    <div className="overflow-hidden rounded-[12px] border border-line bg-surface">
      <h3 className={cn("flex items-center justify-between gap-1.5 border-b border-line bg-[#fbfbfc] px-3 py-2 text-[13px] font-semibold", tone)}>
        <span className="inline-flex items-center gap-1.5">
          <Icon className="size-4" aria-hidden />
          {title}
        </span>
        <span className="rounded-full bg-surface px-2 font-mono text-[12px]">{items.length}</span>
      </h3>
      {items.length ? (
        <ul className="max-h-72 divide-y divide-line overflow-auto">
          {items.map((i) => (
            <li key={i.pointer} className="px-3 py-1.5">
              <code className="font-mono text-[12.5px] text-ink [overflow-wrap:anywhere]">{i.path}</code>
              {detail?.(i) && <span className="block font-mono text-[12px] text-muted [overflow-wrap:anywhere]">{detail(i)}</span>}
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-3 py-2.5 text-[13px] text-muted">{empty}</p>
      )}
    </div>
  );
}

function ComparisonView({ c }: { c: ReturnType<typeof compareWithExample> }) {
  const problems = c.missing.length + c.unexpected.length + c.typeMismatches.length;
  return (
    <>
      {problems ? (
        <ResultBanner
          tone="warn"
          icon={<ArrowLeftRight className="size-5" aria-hidden />}
          title="Shape differs from the expected example"
          subtitle={`${c.missing.length} missing, ${c.unexpected.length} unexpected, ${c.typeMismatches.length} type mismatch${c.typeMismatches.length === 1 ? "" : "es"}, ${c.matching.length} matching`}
        />
      ) : (
        <ResultBanner tone="ok" icon={<CheckCircle2 className="size-5" aria-hidden />} title="Same shape: every key matches the expected example" />
      )}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <KeyList title="Missing" items={c.missing} icon={MinusCircle} tone="text-bad" empty="No keys missing." detail={(i) => (i.expected ? `expected e.g. ${i.expected}` : undefined)} />
        <KeyList title="Unexpected" items={c.unexpected} icon={PlusCircle} tone="text-info" empty="No unexpected keys." detail={(i) => i.actual} />
        <KeyList
          title="Type mismatch"
          items={c.typeMismatches}
          icon={ArrowLeftRight}
          tone="text-[#a86513]"
          empty="No type mismatches."
          detail={(i) => `expected ${i.expected}, got ${i.actual}`}
        />
        <KeyList title="Matching" items={c.matching} icon={CheckCircle2} tone="text-ok" empty="No keys in common." />
      </div>
    </>
  );
}
