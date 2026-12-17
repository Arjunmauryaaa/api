"use client";
import { CheckCircle2, Download, Eraser, FileJson, XCircle } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { CopyButton, downloadText } from "@/components/ui/copy-button";
import { findingsJsonReport, findingsTextReport, validateAgainstSchema, type FindingKind } from "@/lib/tools/json-validate";
import { CodeInput, StatusItem, Toggle, ToolButton, ToolFrame } from "./tool-ui";
import { BufferStatus, FramePanes, Pane, ResultBanner, SampleEmpty } from "./json-workspace";
import { FindingsTable, JsonErrorNotice, KindBadge, useParsed } from "./json-common";

const SAMPLE_RESPONSE = JSON.stringify(
  {
    order_id: "ord_5531",
    status: "shipped",
    total: "1499.00",
    currency: "INR",
    customer: { id: 77, email: "meera@example" },
    items: [
      { sku: "KB-01", qty: 1, price: 999 },
      { sku: "MS-02", price: 500 },
    ],
    tracking_url: "https://track.example/5531",
    internal_notes: "priority",
  },
  null,
  2,
);

const SAMPLE_SCHEMA = JSON.stringify(
  {
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    required: ["order_id", "status", "total", "currency", "customer", "items", "created_at"],
    properties: {
      order_id: { type: "string" },
      status: { enum: ["pending", "paid", "shipped", "delivered", "cancelled"] },
      total: { type: "number", minimum: 0 },
      currency: { type: "string", pattern: "^[A-Z]{3}$" },
      created_at: { type: "string", format: "date-time" },
      customer: {
        type: "object",
        required: ["id", "email"],
        properties: { id: { type: "integer" }, email: { type: "string", format: "email" } },
      },
      items: {
        type: "array",
        minItems: 1,
        items: {
          type: "object",
          required: ["sku", "qty", "price"],
          properties: { sku: { type: "string" }, qty: { type: "integer", minimum: 1 }, price: { type: "number" } },
        },
      },
      tracking_url: { type: "string", format: "uri" },
    },
  },
  null,
  2,
);

export function ApiResponseValidator() {
  const respId = useId();
  const schemaId = useId();
  const [response, setResponse] = useState("");
  const [schema, setSchema] = useState("");
  const [flagUnknown, setFlagUnknown] = useState(true);
  const [tab, setTab] = useState<"left" | "right">("left");
  const pr = useParsed(response);
  const ps = useParsed(schema);

  const result = useMemo(() => {
    if (!pr?.ok || !ps?.ok) return null;
    return validateAgainstSchema(pr.value, ps.value, { flagUnknown });
  }, [pr, ps, flagUnknown]);

  const findings = result?.ok ? result.findings : [];
  const counts = findings.reduce<Partial<Record<FindingKind, number>>>((acc, f) => ((acc[f.kind] = (acc[f.kind] ?? 0) + 1), acc), {});
  const textReport = result?.ok ? findingsTextReport(findings) : "";
  const loadSample = () => {
    setResponse(SAMPLE_RESPONSE);
    setSchema(SAMPLE_SCHEMA);
  };

  const reportActions = result?.ok ? (
    <>
      <CopyButton value={textReport} label="Copy report" />
      <ToolButton onClick={() => downloadText("api-validation-report.json", findingsJsonReport(findings))}>
        <Download className="size-3.5" aria-hidden />
        JSON report
      </ToolButton>
      <ToolButton onClick={() => downloadText("api-validation-report.txt", textReport, "text/plain")}>
        <Download className="size-3.5" aria-hidden />
        Text report
      </ToolButton>
    </>
  ) : null;

  return (
    <div className="flex flex-col gap-4">
      <ToolFrame
        label="API response validator workspace"
        toolbar={
          <Toggle
            checked={flagUnknown}
            onChange={setFlagUnknown}
            label="Flag fields not in schema"
            hint="Always flagged when the schema sets additionalProperties: false."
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
                setResponse("");
                setSchema("");
              }}
              disabled={!response && !schema}
            >
              <Eraser className="size-3.5" aria-hidden />
              Reset
            </ToolButton>
          </>
        }
        status={
          <>
            {result?.ok ? (
              result.valid ? (
                <StatusItem tone="ok">PASS</StatusItem>
              ) : (
                <StatusItem tone="bad">
                  FAIL · {findings.length} problem{findings.length === 1 ? "" : "s"}
                </StatusItem>
              )
            ) : result && !result.ok ? (
              <StatusItem tone="bad">Schema could not be compiled</StatusItem>
            ) : (pr && !pr.ok) || (ps && !ps.ok) ? (
              <StatusItem tone="bad">Fix the invalid JSON to validate</StatusItem>
            ) : (
              <StatusItem tone="muted">Waiting for a response and a schema</StatusItem>
            )}
            <span>Draft 2020-12 · formats checked</span>
            <span className="ml-auto">Validated in your browser</span>
          </>
        }
      >
        <FramePanes
          tab={tab}
          onTab={setTab}
          labels={["Response", "Schema"]}
          left={
            <Pane title={<label htmlFor={respId}>API response body (JSON)</label>} footer={<BufferStatus text={response} parsed={pr} />}>
              <CodeInput id={respId} label="API response body" value={response} onChange={setResponse} rows={18} className="min-h-[380px]" invalid={pr ? !pr.ok : false} placeholder="Paste the JSON response body" />
            </Pane>
          }
          right={
            <Pane title={<label htmlFor={schemaId}>Expected JSON Schema</label>} footer={<BufferStatus text={schema} parsed={ps} />}>
              <CodeInput id={schemaId} label="Expected JSON Schema" value={schema} onChange={setSchema} rows={18} className="min-h-[380px]" invalid={ps ? !ps.ok : false} placeholder="Paste a JSON Schema (draft 2020-12). No schema yet? Generate one with the JSON Schema Generator." />
            </Pane>
          }
        />
      </ToolFrame>

      <section aria-label="Validation result" aria-live="polite" className="flex flex-col gap-3">
        {pr && !pr.ok && <JsonErrorNotice label="Response" text={response} error={pr.error} textareaId={respId} />}
        {ps && !ps.ok && <JsonErrorNotice label="Schema" text={schema} error={ps.error} textareaId={schemaId} />}
        {!response && !schema && (
          <div className="rounded-[12px] border border-dashed border-line-strong bg-surface">
            <SampleEmpty title="The pass / fail report will appear here" onSample={loadSample}>
              Paste a response body and the schema it should follow. Missing fields, type mismatches and unexpected fields
              are listed with their exact paths.
            </SampleEmpty>
          </div>
        )}
        {result && !result.ok && (
          <ResultBanner
            tone="bad"
            icon={<XCircle className="size-5" aria-hidden />}
            title="The schema could not be compiled"
            subtitle={result.schemaError}
          />
        )}
        {result?.ok &&
          (result.valid ? (
            <ResultBanner
              tone="ok"
              icon={<CheckCircle2 className="size-5" aria-hidden />}
              title="PASS: the response matches the schema"
              subtitle={flagUnknown ? "No missing fields, type mismatches or fields outside the schema." : "No missing fields or type mismatches."}
              actions={reportActions}
            />
          ) : (
            <ResultBanner
              tone="bad"
              icon={<XCircle className="size-5" aria-hidden />}
              title={`FAIL: ${findings.length} problem${findings.length === 1 ? "" : "s"} found`}
              chips={(Object.keys(counts) as FindingKind[]).map((k) => (
                <span key={k} className="inline-flex items-center gap-1">
                  <KindBadge kind={k} />
                  <span className="text-[12px] text-muted">× {counts[k]}</span>
                </span>
              ))}
              actions={reportActions}
            />
          ))}
        {result?.ok && !!findings.length && <FindingsTable findings={findings} />}
      </section>
    </div>
  );
}
