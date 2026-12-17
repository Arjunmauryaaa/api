"use client";
import { Download, Eraser, FileJson, Lock, Moon, Sun } from "lucide-react";
import { useId, useMemo, useState } from "react";
import { CopyButton, downloadText } from "@/components/ui/copy-button";
import { CodeInput, CodeOutput, Segmented, StatusItem, ToolButton, ToolFrame } from "./tool-ui";
import { JsonErrorNotice, useParsed } from "./json-common";
import { BufferStatus, FramePanes, Pane, SampleEmpty, ToolbarDivider, ToolbarGroup, fmtBytes, textStats } from "./json-workspace";

const SAMPLE = `{"id":"inv_2048","client":{"name":"Northwind Labs","email":"billing@northwind.example"},"status":"paid","amount":{"value":1299.5,"currency":"INR"},"lines":[{"sku":"API-MON","qty":24,"unit_price":49},{"sku":"REPORT","qty":1,"unit_price":123.5}],"tags":["monthly","agency"],"paid_at":"2026-12-17T10:30:00Z","notes":null}`;

type Mode = "format" | "minify";
type Indent = "2" | "4";

export function JsonFormatter() {
  const inputId = useId();
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<Mode>("format");
  const [indent, setIndent] = useState<Indent>("2");
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [tab, setTab] = useState<"left" | "right">("left");
  const parsed = useParsed(input);
  const dark = theme === "dark";

  const output = useMemo(() => {
    if (!parsed || !parsed.ok) return "";
    return mode === "minify" ? JSON.stringify(parsed.value) : JSON.stringify(parsed.value, null, Number(indent));
  }, [parsed, mode, indent]);

  const loadSample = () => {
    setInput(SAMPLE);
    setMode("format");
    setTab("right");
  };

  const inStats = textStats(input);
  const outStats = textStats(output);
  const saved = inStats.bytes && outStats.bytes ? inStats.bytes - outStats.bytes : 0;

  return (
    <div className="flex flex-col gap-4">
      <ToolFrame
        label="JSON formatter workspace"
        toolbar={
          <>
            <ToolbarGroup label="Mode">
              <Segmented
                label="Output mode"
                value={mode}
                onChange={setMode}
                options={[
                  { value: "format", label: "Format" },
                  { value: "minify", label: "Minify" },
                ]}
              />
            </ToolbarGroup>
            <ToolbarDivider />
            <ToolbarGroup label="Indent">
              <Segmented
                label="Indentation"
                value={indent}
                onChange={setIndent}
                options={[
                  { value: "2", label: "2 spaces" },
                  { value: "4", label: "4 spaces" },
                ]}
                className={mode === "minify" ? "opacity-50" : undefined}
              />
            </ToolbarGroup>
            <ToolbarDivider />
            <ToolButton
              onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
              aria-label={dark ? "Switch editor to light theme" : "Switch editor to dark theme"}
              aria-pressed={dark}
            >
              {dark ? <Sun className="size-3.5" aria-hidden /> : <Moon className="size-3.5" aria-hidden />}
              {dark ? "Light" : "Dark"}
            </ToolButton>
          </>
        }
        actions={
          <>
            <ToolButton onClick={loadSample}>
              <FileJson className="size-3.5" aria-hidden />
              Load sample
            </ToolButton>
            <ToolButton onClick={() => setInput("")} disabled={!input}>
              <Eraser className="size-3.5" aria-hidden />
              Clear
            </ToolButton>
          </>
        }
        status={
          <>
            {!parsed ? (
              <StatusItem tone="muted">Waiting for input</StatusItem>
            ) : parsed.ok ? (
              <StatusItem tone="ok">Valid JSON · {describeTop(parsed.value)}</StatusItem>
            ) : (
              <StatusItem tone="bad">
                Syntax error at line {parsed.error.line}, column {parsed.error.column}
              </StatusItem>
            )}
            {output && (
              <span>
                {fmtBytes(inStats.bytes)} → {fmtBytes(outStats.bytes)}
                {saved > 0 ? ` (−${fmtBytes(saved)})` : ""}
              </span>
            )}
            <span className="ml-auto inline-flex items-center gap-1">
              <Lock className="size-3" aria-hidden /> Processed locally
            </span>
          </>
        }
      >
        <FramePanes
          tab={tab}
          onTab={setTab}
          labels={["Input", "Output"]}
          left={
            <Pane dark={dark} title={<label htmlFor={inputId}>Input JSON</label>} footer={<BufferStatus text={input} parsed={parsed} />}>
              <CodeInput
                id={inputId}
                label="Input JSON"
                value={input}
                onChange={setInput}
                theme={theme}
                rows={22}
                invalid={parsed ? !parsed.ok : false}
                className="min-h-[440px]"
                placeholder='Paste JSON here, e.g. {"status":"ok","items":[1,2,3]}'
              />
            </Pane>
          }
          right={
            <Pane
              dark={dark}
              title={mode === "minify" ? "Minified output" : "Formatted output"}
              actions={
                <>
                  <CopyButton value={output} label="Copy" />
                  <ToolButton
                    disabled={!output}
                    onClick={() => downloadText(mode === "minify" ? "data.min.json" : "data.json", output)}
                  >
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
                  <span>No output yet</span>
                )
              }
            >
              {!input && !dark ? (
                <SampleEmpty
                  className="min-h-[440px]"
                  title="Formatted JSON will appear here"
                  onSample={loadSample}
                >
                  Paste JSON on the left, or load a sample invoice to see formatting, minifying and error locations.
                </SampleEmpty>
              ) : (
                <CodeOutput
                  value={output}
                  label={mode === "minify" ? "Minified JSON" : "Formatted JSON"}
                  theme={theme}
                  className="max-h-[560px] min-h-[440px]"
                  empty={parsed && !parsed.ok ? "Fix the error in the input to see the output." : input ? "Formatting…" : "Formatted JSON will appear here."}
                />
              )}
            </Pane>
          }
        />
      </ToolFrame>

      <div aria-live="polite">
        {parsed && !parsed.ok && <JsonErrorNotice label="Input" text={input} error={parsed.error} textareaId={inputId} />}
      </div>
    </div>
  );
}

function describeTop(v: unknown): string {
  if (Array.isArray(v)) return `array with ${v.length} item${v.length === 1 ? "" : "s"}`;
  if (v && typeof v === "object") {
    const n = Object.keys(v).length;
    return `object with ${n} key${n === 1 ? "" : "s"}`;
  }
  return v === null ? "null" : typeof v;
}
