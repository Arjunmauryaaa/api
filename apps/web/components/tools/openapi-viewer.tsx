"use client";
import { Boxes, ChevronRight, FileJson, Link2, ListTree, RotateCcw, Search, Tags, Upload } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/field";
import { MethodTag, Tag } from "@/components/ui/status";
import { CodeInput, EmptyState, Notice, StatusItem, ToolButton, ToolFrame } from "@/components/tools/tool-ui";
import { Metric, MetricStrip, ToolbarChip } from "@/components/tools/tool-parts";
import { cn } from "@/lib/cn";
import {
  componentSchemaName,
  deref,
  matchOperation,
  parseOpenApi,
  schemaAnchor,
  slugify,
  typeLabel,
  type Json,
  type JsonObject,
  type MediaEntry,
  type Operation,
  type ParsedSpec,
} from "@/lib/tools/openapi";

const SAMPLE = `openapi: 3.1.0
info:
  title: Orders API
  version: 1.4.0
  description: Sample API for a small e-commerce client project.
servers:
  - url: https://api.example.com/v1
tags:
  - name: Orders
    description: Create and read orders
  - name: Customers
paths:
  /orders:
    get:
      tags: [Orders]
      operationId: listOrders
      summary: List orders
      parameters:
        - $ref: '#/components/parameters/Limit'
        - name: status
          in: query
          schema:
            type: string
            enum: [pending, paid, shipped, cancelled]
      responses:
        '200':
          description: A page of orders
          content:
            application/json:
              schema:
                type: object
                required: [data, next_cursor]
                properties:
                  data:
                    type: array
                    items:
                      $ref: '#/components/schemas/Order'
                  next_cursor:
                    type: [string, 'null']
        '429':
          $ref: '#/components/responses/RateLimited'
    post:
      tags: [Orders]
      operationId: createOrder
      summary: Create an order
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/NewOrder'
      responses:
        '201':
          description: Created
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Order'
        '422':
          description: Validation failed
  /orders/{orderId}:
    parameters:
      - name: orderId
        in: path
        required: true
        schema:
          type: string
          format: uuid
    get:
      tags: [Orders]
      operationId: getOrder
      summary: Get one order
      responses:
        '200':
          description: The order
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Order'
        '404':
          description: Not found
  /customers/{customerId}:
    get:
      tags: [Customers]
      operationId: getCustomer
      summary: Get a customer
      parameters:
        - name: customerId
          in: path
          required: true
          schema:
            type: integer
      responses:
        '200':
          description: The customer
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Customer'
  /health:
    get:
      operationId: health
      summary: Health check
      responses:
        '200':
          description: Service is healthy
components:
  parameters:
    Limit:
      name: limit
      in: query
      schema:
        type: integer
        minimum: 1
        maximum: 100
        default: 20
  responses:
    RateLimited:
      description: Too many requests
      headers:
        Retry-After:
          schema:
            type: integer
  schemas:
    Order:
      type: object
      required: [id, status, total, customer]
      properties:
        id:
          type: string
          format: uuid
        status:
          type: string
          enum: [pending, paid, shipped, cancelled]
        total:
          type: number
          description: Order total in the smallest currency unit
        customer:
          $ref: '#/components/schemas/Customer'
        created_at:
          type: string
          format: date-time
    NewOrder:
      type: object
      required: [customer_id, items]
      properties:
        customer_id:
          type: integer
        items:
          type: array
          items:
            type: object
            required: [sku, quantity]
            properties:
              sku:
                type: string
              quantity:
                type: integer
                minimum: 1
    Customer:
      type: object
      required: [id, email]
      properties:
        id:
          type: integer
        email:
          type: string
          format: email
        referred_by:
          $ref: '#/components/schemas/Customer'
`;

const MAX_FILE_BYTES = 5 * 1024 * 1024;

export function OpenApiViewer() {
  const [text, setText] = useState("");
  const [query, setQuery] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const result = useMemo(() => (text.trim() ? parseOpenApi(text) : null), [text]);
  const spec = result?.ok ? result.spec : null;

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > MAX_FILE_BYTES) {
      setFileError(`That file is ${(f.size / 1024 / 1024).toFixed(1)} MB. The viewer accepts files up to 5 MB.`);
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setFileError(null);
      setText(typeof reader.result === "string" ? reader.result : "");
    };
    reader.onerror = () => setFileError("The file could not be read.");
    reader.readAsText(f);
  }

  return (
    <div className="flex flex-col gap-5">
      <ToolFrame
        label="OpenAPI viewer"
        toolbar={
          <ToolbarChip>
            <FileJson className="size-3.5 text-muted" aria-hidden />
            OpenAPI 3.x · JSON or YAML
          </ToolbarChip>
        }
        actions={
          <>
            <ToolButton onClick={() => setText(SAMPLE)}>Load sample</ToolButton>
            <ToolButton onClick={() => fileRef.current?.click()}>
              <Upload className="size-3.5" aria-hidden /> Upload file
            </ToolButton>
            <ToolButton
              onClick={() => {
                setText("");
                setQuery("");
                setFileError(null);
              }}
              disabled={!text}
            >
              <RotateCcw className="size-3.5" aria-hidden /> Reset
            </ToolButton>
            <input
              ref={fileRef}
              type="file"
              accept=".json,.yaml,.yml,application/json,application/yaml,text/yaml,text/plain"
              className="sr-only"
              tabIndex={-1}
              aria-label="Upload an OpenAPI file"
              onChange={onFile}
            />
          </>
        }
        status={
          <>
            {!result ? (
              <StatusItem>Waiting for a document</StatusItem>
            ) : result.ok ? (
              <StatusItem tone="ok">Valid structure</StatusItem>
            ) : (
              <StatusItem tone="bad">
                {result.errors.length} error{result.errors.length === 1 ? "" : "s"}
              </StatusItem>
            )}
            {spec && <StatusItem>{spec.format.toUpperCase()}</StatusItem>}
            {spec && <StatusItem>OpenAPI {spec.openapi}</StatusItem>}
            {spec && <StatusItem>{spec.operations.length} endpoints</StatusItem>}
            {spec && <StatusItem>{spec.schemas.length} schemas</StatusItem>}
            {spec && spec.warnings.length > 0 && <StatusItem tone="warn">{spec.warnings.length} warnings</StatusItem>}
            {text && <StatusItem>{text.split("\n").length} lines</StatusItem>}
            <span className="ml-auto hidden sm:inline">Parsed in your browser</span>
          </>
        }
      >
        <CodeInput
          value={text}
          onChange={setText}
          label="OpenAPI document"
          rows={12}
          placeholder={"openapi: 3.1.0\ninfo:\n  title: My API\n  version: 1.0.0\npaths: {}"}
          invalid={result ? !result.ok : false}
        />
      </ToolFrame>

      {!text.trim() && (
        <div className="rounded-[12px] border border-dashed border-line-strong bg-surface">
          <EmptyState
            icon={<ListTree className="size-5" aria-hidden />}
            title="Paste or upload an OpenAPI document"
            action={
              <div className="flex gap-2">
                <ToolButton onClick={() => setText(SAMPLE)}>Load sample spec</ToolButton>
                <ToolButton onClick={() => fileRef.current?.click()}>
                  <Upload className="size-3.5" aria-hidden /> Upload file
                </ToolButton>
              </div>
            }
          >
            Endpoints grouped by tag, parameters, request bodies, responses and component schemas will appear here. Nothing in the spec is executed or
            fetched.
          </EmptyState>
        </div>
      )}

      <div aria-live="polite">
        {fileError && <Notice tone="bad" title="Upload failed">{fileError}</Notice>}
        {result && !result.ok && (
          <Notice tone="bad" title="This document cannot be displayed">
            <ul className="list-disc pl-5">
              {result.errors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
          </Notice>
        )}
      </div>

      {spec && <SpecView spec={spec} query={query} setQuery={setQuery} />}
    </div>
  );
}

function SpecView({ spec, query, setQuery }: { spec: ParsedSpec; query: string; setQuery: (q: string) => void }) {
  const groups = spec.groups
    .map((g) => ({ ...g, operations: g.operations.filter((o) => matchOperation(o, query) || g.name.toLowerCase().includes(query.trim().toLowerCase())) }))
    .filter((g) => g.operations.length);
  // Open and scroll to a deep-linked operation or schema (#op-... / #schema-...).
  useEffect(() => {
    const openHash = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      if (!id) return;
      const el = document.getElementById(id);
      const det = el?.querySelector("details");
      if (det) det.open = true;
      el?.scrollIntoView({ block: "start" });
    };
    openHash();
    window.addEventListener("hashchange", openHash);
    return () => window.removeEventListener("hashchange", openHash);
  }, [spec]);
  const shown = new Set(groups.flatMap((g) => g.operations.map((o) => o.anchor))).size;

  const methodCounts = spec.operations.reduce<Record<string, number>>((acc, o) => {
    const m = o.method.toUpperCase();
    acc[m] = (acc[m] ?? 0) + 1;
    return acc;
  }, {});

  return (
    <div className="flex flex-col gap-5">
      <div className="overflow-hidden rounded-[12px] border border-line bg-surface">
        <div className="p-5">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[20px] font-semibold tracking-tight text-ink">{spec.title}</h3>
            <Tag>v{spec.version}</Tag>
            <Tag>OpenAPI {spec.openapi}</Tag>
            <Tag>{spec.format.toUpperCase()}</Tag>
          </div>
          {spec.description && <p className="mt-2 max-w-3xl whitespace-pre-line text-[14px] leading-relaxed text-muted">{spec.description}</p>}
          {spec.servers.length > 0 && (
            <p className="mt-3 flex flex-wrap items-center gap-1.5 text-[13px] text-muted">
              Servers:
              {spec.servers.map((sv) => (
                <code key={sv} className="rounded-[5px] border border-line bg-bg px-1.5 py-px font-mono text-[12.5px] text-ink [overflow-wrap:anywhere]">
                  {sv}
                </code>
              ))}
            </p>
          )}
          {Object.keys(methodCounts).length > 0 && (
            <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Operations by method">
              {Object.entries(methodCounts).map(([m, n]) => (
                <li key={m} className="inline-flex items-center gap-1.5 rounded-[6px] border border-line bg-bg px-2 py-0.5">
                  <MethodTag method={m} />
                  <span className="font-mono text-[12px] text-muted">{n}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <MetricStrip className="rounded-none border-x-0 border-b-0">
          <Metric label="Endpoints" icon={<ListTree className="size-3.5" aria-hidden />} value={spec.operations.length} />
          <Metric label="Tags" icon={<Tags className="size-3.5" aria-hidden />} value={spec.groups.length} />
          <Metric label="Schemas" icon={<Boxes className="size-3.5" aria-hidden />} value={spec.schemas.length} />
          <Metric
            label="Warnings"
            value={spec.warnings.length}
            tone={spec.warnings.length ? "warn" : undefined}
            hint={spec.warnings.length ? "See below" : "None"}
          />
        </MetricStrip>
      </div>
      {spec.warnings.length > 0 && (
        <Notice tone="warn" title={`${spec.warnings.length} warning${spec.warnings.length === 1 ? "" : "s"}`} live={false}>
          <ul className="list-disc pl-5">
            {spec.warnings.slice(0, 20).map((w, i) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </Notice>
      )}

      <div className="grid gap-6 lg:grid-cols-[220px_minmax(0,1fr)]">
        <nav aria-label="Spec sections" className="hidden lg:block">
          <div className="sticky top-24 rounded-[10px] border border-line bg-surface p-2">
            <p className="px-2 pb-1 pt-1 text-[11.5px] font-semibold uppercase tracking-wide text-muted">Tags</p>
            <ul className="flex flex-col">
              {spec.groups.map((g) => (
                <li key={g.name}>
                  <a
                    href={`#tag-${slugify(g.name)}`}
                    className="flex items-center justify-between gap-2 rounded-[7px] px-2 py-1.5 text-[13px] text-ink hover:bg-bg"
                  >
                    <span className="truncate">{g.name}</span>
                    <span className="font-mono text-[11.5px] text-muted">{g.operations.length}</span>
                  </a>
                </li>
              ))}
              {spec.schemas.length > 0 && (
                <li className="mt-1 border-t border-line pt-1">
                  <a href="#oa-schemas" className="flex items-center justify-between gap-2 rounded-[7px] px-2 py-1.5 text-[13px] text-ink hover:bg-bg">
                    <span>Component schemas</span>
                    <span className="font-mono text-[11.5px] text-muted">{spec.schemas.length}</span>
                  </a>
                </li>
              )}
            </ul>
          </div>
        </nav>

        <div className="flex min-w-0 flex-col gap-5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
            <Input
              type="search"
              aria-label="Search endpoints"
              placeholder="Search by path, summary, operationId or tag"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              className="h-10 pl-9"
            />
          </div>
          <p className="sr-only" aria-live="polite">
            {shown} matching operations
          </p>

          {groups.length === 0 && (
            <div className="rounded-[12px] border border-dashed border-line-strong bg-surface">
              <EmptyState
                icon={<Search className="size-5" aria-hidden />}
                title={`No endpoints match “${query}”`}
                action={<ToolButton onClick={() => setQuery("")}>Clear search</ToolButton>}
              />
            </div>
          )}

          {groups.map((g) => (
            <section key={g.name} aria-label={`${g.name} endpoints`} id={`tag-${slugify(g.name)}`} className="scroll-mt-24">
              <div className="flex items-baseline gap-2 border-b border-line pb-2">
                <h3 className="text-[16px] font-semibold text-ink">{g.name}</h3>
                <span className="font-mono text-[12px] text-muted">{g.operations.length}</span>
              </div>
              {g.description && <p className="mt-1.5 text-[13px] text-muted">{g.description}</p>}
              <ul className="mt-3 flex flex-col gap-2">
                {g.operations.map((op) => (
                  <li key={`${g.name}-${op.anchor}`}>
                    <OperationView op={op} doc={spec.doc} anchorId={firstGroupOf(spec, op) === g.name ? op.anchor : undefined} />
                  </li>
                ))}
              </ul>
            </section>
          ))}

          {spec.schemas.length > 0 && (
            <section aria-labelledby="oa-schemas" className="scroll-mt-24" id="oa-schemas-wrap">
              <div className="flex items-baseline gap-2 border-b border-line pb-2">
                <h3 id="oa-schemas" className="scroll-mt-24 text-[16px] font-semibold text-ink">
                  Component schemas
                </h3>
                <span className="font-mono text-[12px] text-muted">{spec.schemas.length}</span>
              </div>
              <ul className="mt-3 flex flex-col gap-2">
                {spec.schemas.map((sc) => (
                  <li key={sc.name} id={sc.anchor} className="scroll-mt-24 rounded-[10px] border border-line bg-surface">
                    <details className="group">
                      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-2.5 [&::-webkit-details-marker]:hidden">
                        <ChevronRight className="size-4 text-muted transition-transform duration-150 group-open:rotate-90" aria-hidden />
                        <Boxes className="size-3.5 text-muted" aria-hidden />
                        <span className="font-mono text-[13.5px] font-semibold text-ink">{sc.name}</span>
                        <span className="font-mono text-[12px] text-muted">{typeLabel(sc.schema)}</span>
                        <AnchorCopy id={sc.anchor} label={`Copy link to schema ${sc.name}`} />
                      </summary>
                      <div className="border-t border-line px-4 py-3">
                        <SchemaTree doc={spec.doc} schema={sc.schema} seen={new Set([`#/components/schemas/${sc.name}`])} />
                      </div>
                    </details>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}

/** An operation listed under several tags gets its anchor id only once (in its first group). */
function firstGroupOf(spec: ParsedSpec, op: Operation): string | undefined {
  return spec.groups.find((g) => g.operations.includes(op))?.name;
}

function AnchorCopy({ id, label }: { id: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="ml-auto inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[12px] text-muted hover:bg-bg hover:text-ink"
      aria-label={label}
      onClick={async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const url = `${window.location.origin}${window.location.pathname}#${id}`;
        try {
          await navigator.clipboard.writeText(url);
          setDone(true);
          setTimeout(() => setDone(false), 1500);
        } catch {
          /* clipboard blocked */
        }
        history.replaceState(null, "", `#${id}`);
      }}
    >
      <Link2 className="size-3.5" aria-hidden />
      <span className="hidden sm:inline">{done ? "Link copied" : "Link"}</span>
    </button>
  );
}

function OperationView({ op, doc, anchorId }: { op: Operation; doc: JsonObject; anchorId?: string }) {
  return (
    <div id={anchorId} className={cn("scroll-mt-24 rounded-[10px] border border-line bg-surface", op.deprecated && "opacity-80")}>
      <details className="group">
        <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 [&::-webkit-details-marker]:hidden">
          <ChevronRight className="size-4 text-muted transition-transform duration-150 group-open:rotate-90" aria-hidden />
          <span className="w-14">
            <MethodTag method={op.method} />
          </span>
          <span className={cn("font-mono text-[13.5px] text-ink [overflow-wrap:anywhere]", op.deprecated && "line-through")}>{op.path}</span>
          {op.summary && <span className="text-[13px] text-muted">{op.summary}</span>}
          {op.deprecated && <Tag>Deprecated</Tag>}
          {anchorId && <AnchorCopy id={anchorId} label={`Copy link to ${op.method} ${op.path}`} />}
        </summary>
        <div className="flex flex-col gap-4 border-t border-line px-4 py-3 text-[13.5px]">
          {(op.operationId || op.security.length > 0) && (
            <p className="text-[12.5px] text-muted">
              {op.operationId && (
                <>
                  operationId <code className="font-mono text-ink">{op.operationId}</code>
                </>
              )}
              {op.security.length > 0 && <> · security: {op.security.join(", ")}</>}
            </p>
          )}
          {op.description && <p className="whitespace-pre-line text-ink">{op.description}</p>}

          <div>
            <h4 className="text-[12px] font-semibold uppercase tracking-wide text-muted">Parameters</h4>
            {op.parameters.length ? (
              <div className="mt-1.5 overflow-x-auto">
                <table className="w-full text-left text-[13px]">
                  <thead>
                    <tr className="border-b border-line">
                      <th scope="col" className="py-1.5 pr-3 font-semibold">Name</th>
                      <th scope="col" className="py-1.5 pr-3 font-semibold">In</th>
                      <th scope="col" className="py-1.5 pr-3 font-semibold">Type</th>
                      <th scope="col" className="py-1.5 font-semibold">Description</th>
                    </tr>
                  </thead>
                  <tbody>
                    {op.parameters.map((p) => (
                      <tr key={`${p.in}-${p.name}`} className="border-b border-line last:border-0 align-top">
                        <td className="py-1.5 pr-3 font-mono">
                          {p.name}
                          {p.required && <span className="ml-1 text-[11px] font-sans font-medium text-bad">required</span>}
                        </td>
                        <td className="py-1.5 pr-3 text-muted">{p.in}</td>
                        <td className="py-1.5 pr-3 font-mono text-[12.5px]">
                          {p.unresolvedRef ? <span className="text-bad">unresolved {p.unresolvedRef}</span> : <TypeRef schema={p.schema} />}
                        </td>
                        <td className="py-1.5 text-muted">
                          {p.description}
                          {p.deprecated && " (deprecated)"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-1 text-muted">No parameters.</p>
            )}
          </div>

          {op.requestBody && (
            <div>
              <h4 className="text-[12px] font-semibold uppercase tracking-wide text-muted">
                Request body {op.requestBody.required && <span className="normal-case text-bad">(required)</span>}
              </h4>
              {op.requestBody.description && <p className="mt-1 text-muted">{op.requestBody.description}</p>}
              {op.requestBody.unresolvedRef && <p className="mt-1 text-bad">Unresolved reference {op.requestBody.unresolvedRef}</p>}
              <MediaList doc={doc} content={op.requestBody.content} />
            </div>
          )}

          <div>
            <h4 className="text-[12px] font-semibold uppercase tracking-wide text-muted">Responses</h4>
            {op.responses.length === 0 && <p className="mt-1 text-muted">No responses documented.</p>}
            <ul className="mt-1.5 flex flex-col gap-2">
              {op.responses.map((r) => (
                <li key={r.status} className="rounded-[8px] border border-line px-3 py-2">
                  <p>
                    <span className={cn("font-mono font-semibold", statusColor(r.status))}>{r.status}</span>{" "}
                    <span className="text-muted">{r.description}</span>
                  </p>
                  {r.unresolvedRef && <p className="text-bad">Unresolved reference {r.unresolvedRef}</p>}
                  {r.headers.length > 0 && <p className="mt-1 text-[12.5px] text-muted">Headers: {r.headers.join(", ")}</p>}
                  <MediaList doc={doc} content={r.content} />
                </li>
              ))}
            </ul>
          </div>
        </div>
      </details>
    </div>
  );
}

function statusColor(s: string) {
  if (s.startsWith("2")) return "text-ok";
  if (s.startsWith("3")) return "text-info";
  if (s.startsWith("4")) return "text-[#a86513]";
  if (s.startsWith("5")) return "text-bad";
  return "text-ink";
}

function MediaList({ doc, content }: { doc: JsonObject; content: MediaEntry[] }) {
  if (!content.length) return null;
  return (
    <div className="mt-2 flex flex-col gap-2">
      {content.map((m) => (
        <div key={m.type}>
          <p className="font-mono text-[12px] text-muted">{m.type}</p>
          {m.schema !== undefined ? (
            <div className="mt-1 rounded-[8px] bg-bg px-3 py-2">
              <SchemaTree doc={doc} schema={m.schema} seen={new Set()} />
            </div>
          ) : (
            <p className="text-[12.5px] text-muted">No schema.</p>
          )}
        </div>
      ))}
    </div>
  );
}

/** Type label; component refs become in-page links to the schema anchor. */
function TypeRef({ schema }: { schema: Json | undefined }) {
  if (schema && typeof schema === "object" && !Array.isArray(schema) && typeof schema.$ref === "string") {
    const name = componentSchemaName(schema.$ref);
    if (name) {
      return (
        <a href={`#${schemaAnchor(name)}`} className="text-accent underline underline-offset-2">
          {name}
        </a>
      );
    }
    return <span className="text-muted" title="External or non-schema reference (not fetched)">{schema.$ref}</span>;
  }
  if (schema && typeof schema === "object" && !Array.isArray(schema) && schema.type === "array" && schema.items !== undefined) {
    return (
      <>
        array&lt;
        <TypeRef schema={schema.items} />
        &gt;
      </>
    );
  }
  return <>{typeLabel(schema)}</>;
}

const MAX_DEPTH = 8;

/** Recursive schema tree. $refs are expanded lazily on demand; cycles are detected per branch. */
function SchemaTree({ doc, schema, seen, depth = 0 }: { doc: JsonObject; schema: Json | undefined; seen: Set<string>; depth?: number }) {
  const d = deref(doc, schema, seen);
  if (d.circular) {
    const ref = (schema as JsonObject).$ref as string;
    const name = componentSchemaName(ref);
    return (
      <p className="font-mono text-[12.5px] text-muted">
        {name ? <a href={`#${schemaAnchor(name)}`} className="text-accent underline underline-offset-2">{name}</a> : ref} (circular reference)
      </p>
    );
  }
  if (d.unresolved) return <p className="font-mono text-[12.5px] text-bad">Unresolved reference {d.unresolved} (remote references are not fetched)</p>;
  const s = d.value;
  if (!s || typeof s !== "object" || Array.isArray(s)) return <p className="font-mono text-[12.5px]">{typeLabel(s)}</p>;
  const nextSeen = new Set([...seen, ...d.refs]);
  if (depth > MAX_DEPTH) return <p className="text-[12.5px] text-muted">Nested too deeply to display.</p>;

  const props = s.properties && typeof s.properties === "object" && !Array.isArray(s.properties) ? (s.properties as JsonObject) : null;
  const required = Array.isArray(s.required) ? (s.required as Json[]).filter((x): x is string => typeof x === "string") : [];
  const combos = (["allOf", "oneOf", "anyOf"] as const).filter((k) => Array.isArray(s[k]));
  const refNameShown = d.refs.length ? componentSchemaName(d.refs[d.refs.length - 1]) : null;

  return (
    <div className="font-mono text-[12.5px] leading-relaxed">
      <p>
        {refNameShown && depth > 0 && (
          <a href={`#${schemaAnchor(refNameShown)}`} className="mr-1.5 text-accent underline underline-offset-2">
            {refNameShown}
          </a>
        )}
        <span className="text-[#7a5bd0]">{typeLabel(s)}</span>
        <Constraints s={s} />
      </p>
      {typeof s.description === "string" && <p className="font-sans text-[12.5px] text-muted whitespace-pre-line">{s.description}</p>}
      {props && (
        <ul className="mt-1 border-l border-line pl-3">
          {Object.entries(props).map(([k, v]) => (
            <li key={k} className="py-0.5">
              <PropRow name={k} required={required.includes(k)} doc={doc} schema={v} seen={nextSeen} depth={depth + 1} />
            </li>
          ))}
        </ul>
      )}
      {s.items !== undefined && !props && depth < MAX_DEPTH && isExpandable(doc, s.items, nextSeen) && (
        <div className="mt-1 border-l border-line pl-3">
          <p className="font-sans text-[12px] text-muted">items:</p>
          <SchemaTree doc={doc} schema={s.items} seen={nextSeen} depth={depth + 1} />
        </div>
      )}
      {combos.map((k) => (
        <div key={k} className="mt-1 border-l border-line pl-3">
          <p className="font-sans text-[12px] text-muted">{k}:</p>
          {(s[k] as Json[]).map((sub, i) => (
            <SchemaTree key={i} doc={doc} schema={sub} seen={nextSeen} depth={depth + 1} />
          ))}
        </div>
      ))}
    </div>
  );
}

function isExpandable(doc: JsonObject, schema: Json, seen: Set<string>) {
  const d = deref(doc, schema, seen);
  if (d.circular || d.unresolved) return true;
  const v = d.value;
  return !!v && typeof v === "object" && !Array.isArray(v) && (!!v.properties || !!v.items || !!v.allOf || !!v.oneOf || !!v.anyOf || d.refs.length > 0);
}

function PropRow({ name, required, doc, schema, seen, depth }: { name: string; required: boolean; doc: JsonObject; schema: Json; seen: Set<string>; depth: number }) {
  const [open, setOpen] = useState(depth < 2);
  const expandable = isExpandable(doc, schema, seen);
  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-2">
        {expandable ? (
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="inline-flex items-center gap-0.5 rounded text-ink hover:text-accent"
          >
            <ChevronRight className={cn("size-3.5 transition-transform duration-150", open && "rotate-90")} aria-hidden />
            {name}
          </button>
        ) : (
          <span className="pl-4 text-ink">{name}</span>
        )}
        <span className="text-muted">
          <TypeRef schema={schema} />
        </span>
        {required && <span className="font-sans text-[11px] font-medium text-bad">required</span>}
        {!expandable && schema && typeof schema === "object" && !Array.isArray(schema) && <Constraints s={schema} />}
      </div>
      {!expandable && schema && typeof schema === "object" && !Array.isArray(schema) && typeof schema.description === "string" && (
        <p className="pl-4 font-sans text-[12px] text-muted">{schema.description}</p>
      )}
      {expandable && open && (
        <div className="pl-4">
          <SchemaTree doc={doc} schema={schema} seen={seen} depth={depth} />
        </div>
      )}
    </div>
  );
}

function Constraints({ s }: { s: JsonObject }) {
  const bits: string[] = [];
  if (typeof s.format === "string") bits.push(`format: ${s.format}`);
  if (Array.isArray(s.enum)) bits.push(`enum: ${s.enum.map((v) => JSON.stringify(v)).join(", ")}`);
  for (const k of ["minimum", "maximum", "minLength", "maxLength", "minItems", "maxItems", "pattern"] as const) {
    if (s[k] !== undefined) bits.push(`${k}: ${String(s[k])}`);
  }
  if (s.default !== undefined) bits.push(`default: ${JSON.stringify(s.default)}`);
  if (s.deprecated === true) bits.push("deprecated");
  if (!bits.length) return null;
  return <span className="ml-2 text-[11.5px] text-muted [overflow-wrap:anywhere]">{bits.join(" · ")}</span>;
}
