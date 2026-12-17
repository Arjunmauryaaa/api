/**
 * Pure OpenAPI 3.x parsing for the viewer. Parses JSON or YAML (safe CORE_SCHEMA), validates basic
 * structure, resolves local "#/..." references only (never fetches remote refs) with cycle protection,
 * and extracts operations grouped by tag. Nothing in the spec is ever executed.
 */
import { load } from "js-yaml";

export type Json = null | boolean | number | string | Json[] | { [k: string]: Json };
export type JsonObject = { [k: string]: Json };

export const HTTP_METHODS = ["get", "put", "post", "delete", "options", "head", "patch", "trace"] as const;

export type MediaEntry = { type: string; schema?: Json; example?: Json };

export type OpParameter = {
  name: string;
  in: string;
  required: boolean;
  deprecated: boolean;
  description?: string;
  schema?: Json;
  /** Set when the parameter was a $ref that could not be resolved. */
  unresolvedRef?: string;
};

export type OpRequestBody = { required: boolean; description?: string; content: MediaEntry[]; unresolvedRef?: string };
export type OpResponse = { status: string; description?: string; content: MediaEntry[]; headers: string[]; unresolvedRef?: string };

export type Operation = {
  anchor: string;
  method: string;
  path: string;
  operationId?: string;
  summary?: string;
  description?: string;
  deprecated: boolean;
  tags: string[];
  parameters: OpParameter[];
  requestBody?: OpRequestBody;
  responses: OpResponse[];
  security: string[];
};

export type TagGroup = { name: string; description?: string; operations: Operation[] };

export type ParsedSpec = {
  format: "json" | "yaml";
  doc: JsonObject;
  openapi: string;
  title: string;
  version: string;
  description?: string;
  servers: string[];
  operations: Operation[];
  groups: TagGroup[];
  schemas: { name: string; anchor: string; schema: Json }[];
  warnings: string[];
};

export type ParseResult = { ok: true; spec: ParsedSpec } | { ok: false; errors: string[] };

export const UNTAGGED = "Untagged";

function isObj(v: unknown): v is JsonObject {
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function str(v: unknown): string | undefined {
  return typeof v === "string" ? v : undefined;
}

/** Line/column (1-based) for an offset in text. */
export function offsetToLineCol(text: string, offset: number): { line: number; column: number } {
  let line = 1;
  let col = 1;
  for (let i = 0; i < offset && i < text.length; i++) {
    if (text[i] === "\n") {
      line++;
      col = 1;
    } else col++;
  }
  return { line, column: col };
}

/**
 * Offset of the first JSON syntax error (engines differ in whether their messages include a position).
 * Minimal recursive-descent scanner; returns null if the text is valid JSON.
 */
export function locateJsonError(text: string): number | null {
  let i = 0;
  const ws = () => {
    while (i < text.length && " \t\n\r".includes(text[i])) i++;
  };
  const fail = (): never => {
    throw i;
  };
  const lit = (w: string) => {
    for (const ch of w) {
      if (text[i] !== ch) fail();
      i++;
    }
  };
  const str = () => {
    i++;
    while (i < text.length) {
      const c = text[i];
      if (c === '"') {
        i++;
        return;
      }
      if (c < " ") fail();
      if (c === "\\") {
        i++;
        const e = text[i];
        if (e === "u") {
          for (let k = 1; k <= 4; k++) if (!/[0-9a-fA-F]/.test(text[i + k] ?? "")) {
            i += k;
            fail();
          }
          i += 5;
          continue;
        }
        if (!'"\\/bfnrt'.includes(e ?? "x")) fail();
      }
      i++;
    }
    fail();
  };
  const num = () => {
    const m = /^-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
    if (!m || !m[0] || m[0] === "-") fail();
    i += (m as RegExpExecArray)[0].length;
  };
  const value = (): void => {
    ws();
    const c = text[i];
    if (c === "{") {
      i++;
      ws();
      if (text[i] === "}") {
        i++;
        return;
      }
      for (;;) {
        ws();
        if (text[i] !== '"') fail();
        str();
        ws();
        if (text[i] !== ":") fail();
        i++;
        value();
        ws();
        if (text[i] === ",") {
          i++;
          continue;
        }
        if (text[i] === "}") {
          i++;
          return;
        }
        fail();
      }
    } else if (c === "[") {
      i++;
      ws();
      if (text[i] === "]") {
        i++;
        return;
      }
      for (;;) {
        value();
        ws();
        if (text[i] === ",") {
          i++;
          continue;
        }
        if (text[i] === "]") {
          i++;
          return;
        }
        fail();
      }
    } else if (c === '"') str();
    else if (c === "t") lit("true");
    else if (c === "f") lit("false");
    else if (c === "n") lit("null");
    else if (c === "-" || (c >= "0" && c <= "9")) num();
    else fail();
  };
  try {
    value();
    ws();
    if (i < text.length) fail();
    return null;
  } catch (e) {
    return typeof e === "number" ? Math.min(e, text.length) : null;
  }
}

/** Parse raw text as JSON (if it looks like JSON) or YAML. */
export function parseText(text: string): { ok: true; value: unknown; format: "json" | "yaml" } | { ok: false; error: string } {
  const trimmed = text.trim();
  if (!trimmed) return { ok: false, error: "Paste an OpenAPI document in JSON or YAML, or upload a file." };
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    try {
      return { ok: true, value: JSON.parse(text), format: "json" };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const lc = /line (\d+) column (\d+)/i.exec(msg);
      const pos = /position (\d+)/i.exec(msg);
      let where = "";
      const off = pos ? Number(pos[1]) : locateJsonError(text);
      if (lc) where = ` at line ${lc[1]}, column ${lc[2]}`;
      else if (off != null) {
        const p = offsetToLineCol(text, off);
        where = ` at line ${p.line}, column ${p.column}`;
      }
      return { ok: false, error: `Invalid JSON${where}: ${msg.replace(/\s*\(line \d+ column \d+\)/i, "")}` };
    }
  }
  try {
    return { ok: true, value: load(text, { json: false }), format: "yaml" };
  } catch (e) {
    const err = e as { reason?: string; mark?: { line: number; column: number }; message?: string };
    if (err && err.mark && typeof err.mark.line === "number") {
      return {
        ok: false,
        error: `Invalid YAML at line ${err.mark.line + 1}, column ${err.mark.column + 1}: ${err.reason ?? "syntax error"}`,
      };
    }
    return { ok: false, error: `Invalid YAML: ${err?.reason ?? err?.message ?? String(e)}` };
  }
}

/** Decode a JSON Pointer token. */
function unescapeToken(t: string): string {
  return t.replace(/~1/g, "/").replace(/~0/g, "~");
}

/** Resolve a local reference ("#/components/schemas/User"). Returns undefined for remote or missing refs. */
export function resolvePointer(doc: Json, ref: string): Json | undefined {
  if (!ref.startsWith("#")) return undefined;
  const pointer = ref.slice(1);
  if (pointer === "") return doc;
  if (!pointer.startsWith("/")) return undefined;
  let cur: Json | undefined = doc;
  for (const raw of pointer.slice(1).split("/")) {
    let token = unescapeToken(raw);
    try {
      token = decodeURIComponent(token);
    } catch {
      /* keep raw */
    }
    if (Array.isArray(cur)) cur = cur[Number(token)];
    else if (isObj(cur)) cur = Object.prototype.hasOwnProperty.call(cur, token) ? cur[token] : undefined;
    else return undefined;
    if (cur === undefined) return undefined;
  }
  return cur;
}

export type Deref = { value: Json | undefined; refs: string[]; circular: boolean; unresolved?: string };

/** Follow a chain of $ref objects (A → B → C) with cycle protection. */
export function deref(doc: Json, value: Json | undefined, seen: ReadonlySet<string> = new Set()): Deref {
  const refs: string[] = [];
  const visited = new Set(seen);
  let cur = value;
  while (isObj(cur) && typeof cur.$ref === "string") {
    const ref = cur.$ref;
    if (visited.has(ref)) return { value: cur, refs, circular: true };
    visited.add(ref);
    refs.push(ref);
    const next = resolvePointer(doc, ref);
    if (next === undefined) return { value: cur, refs, circular: false, unresolved: ref };
    cur = next;
  }
  return { value: cur, refs, circular: false };
}

/** Last segment of a ref, e.g. "#/components/schemas/User" → "User". */
export function refName(ref: string): string {
  const parts = ref.split("/");
  return unescapeToken(parts[parts.length - 1] || ref);
}

/** Anchor-safe id fragment. */
export function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[{}]/g, "")
      .replace(/[^a-z0-9_-]+/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "") || "root"
  );
}

export function schemaAnchor(name: string): string {
  return `schema-${slugify(name)}`;
}

/** If the ref points at components.schemas, return the component name. */
export function componentSchemaName(ref: string): string | null {
  const m = /^#\/components\/schemas\/([^/]+)$/.exec(ref);
  return m ? unescapeToken(m[1]) : null;
}

function mediaEntries(content: Json | undefined): MediaEntry[] {
  if (!isObj(content)) return [];
  return Object.entries(content).map(([type, m]) => ({
    type,
    schema: isObj(m) ? m.schema : undefined,
    example: isObj(m) ? m.example : undefined,
  }));
}

function readParam(doc: Json, raw: Json): OpParameter | null {
  const d = deref(doc, raw);
  if (d.unresolved || d.circular) {
    return { name: refName(d.refs[d.refs.length - 1] ?? "unknown"), in: "?", required: false, deprecated: false, unresolvedRef: d.unresolved ?? d.refs[0] };
  }
  const p = d.value;
  if (!isObj(p)) return null;
  const name = str(p.name);
  const loc = str(p.in);
  if (!name || !loc) return null;
  let schema: Json | undefined = p.schema;
  if (schema === undefined && isObj(p.content)) schema = mediaEntries(p.content)[0]?.schema;
  return {
    name,
    in: loc,
    required: loc === "path" ? true : p.required === true,
    deprecated: p.deprecated === true,
    description: str(p.description),
    schema,
  };
}

export function parseOpenApi(text: string): ParseResult {
  const parsed = parseText(text);
  if (!parsed.ok) return { ok: false, errors: [parsed.error] };
  const doc = parsed.value;
  if (!isObj(doc)) {
    return { ok: false, errors: ["The document must be an object at the top level (it starts with openapi:, info: and paths:)."] };
  }
  if (typeof doc.swagger === "string" || typeof doc.swagger === "number") {
    return {
      ok: false,
      errors: [
        `This is a Swagger ${String(doc.swagger)} document. The viewer supports OpenAPI 3.x only. Convert it first (for example with the official swagger2openapi converter), then paste the result.`,
      ],
    };
  }
  const errors: string[] = [];
  const warnings: string[] = [];
  const openapi = typeof doc.openapi === "number" ? String(doc.openapi) : str(doc.openapi);
  if (!openapi) errors.push('Missing the "openapi" field. Add for example openapi: 3.1.0 at the top of the document.');
  else if (!/^3\.\d+(\.\d+)?/.test(openapi)) errors.push(`Unsupported "openapi" version "${openapi}". Expected 3.0.x or 3.1.x.`);
  else if (typeof doc.openapi === "number") warnings.push(`"openapi" should be a string ("${openapi}.0"), not a number.`);

  const info = doc.info;
  if (!isObj(info)) errors.push('Missing the "info" object (it must contain title and version).');
  else {
    if (!str(info.title)) errors.push('"info.title" is required and must be a string.');
    if (info.version === undefined) errors.push('"info.version" is required (the version of your API, e.g. "1.0.0").');
  }
  const paths = doc.paths;
  if (paths === undefined) {
    const is31 = !!openapi && openapi.startsWith("3.1");
    if (is31 && (isObj(doc.webhooks) || isObj(doc.components))) warnings.push('No "paths" object: only components/webhooks are shown.');
    else errors.push('Missing the "paths" object. Every OpenAPI 3.0 document must list its paths (it may be empty: paths: {}).');
  } else if (!isObj(paths)) errors.push('"paths" must be an object keyed by path, e.g. "/users/{id}".');
  if (errors.length) return { ok: false, errors };

  const operations: Operation[] = [];
  const usedAnchors = new Set<string>();
  if (isObj(paths)) {
    for (const [path, rawItem] of Object.entries(paths)) {
      if (!path.startsWith("/")) warnings.push(`Path "${path}" should start with "/".`);
      const itemD = deref(doc, rawItem);
      const item = itemD.value;
      if (!isObj(item)) {
        warnings.push(`Path "${path}" is not an object${itemD.unresolved ? ` (unresolved reference ${itemD.unresolved})` : ""}.`);
        continue;
      }
      const shared = Array.isArray(item.parameters) ? item.parameters : [];
      for (const method of HTTP_METHODS) {
        const op = item[method];
        if (op === undefined) continue;
        if (!isObj(op)) {
          warnings.push(`${method.toUpperCase()} ${path} is not an object.`);
          continue;
        }
        // Merge path-level and operation-level parameters; operation wins on (name, in).
        const params = new Map<string, OpParameter>();
        for (const raw of [...shared, ...(Array.isArray(op.parameters) ? op.parameters : [])]) {
          const p = readParam(doc, raw);
          if (p) params.set(`${p.in}:${p.name}`, p);
        }
        let requestBody: OpRequestBody | undefined;
        if (op.requestBody !== undefined) {
          const rb = deref(doc, op.requestBody);
          if (rb.unresolved || rb.circular) requestBody = { required: false, content: [], unresolvedRef: rb.unresolved ?? rb.refs[0] };
          else if (isObj(rb.value))
            requestBody = {
              required: rb.value.required === true,
              description: str(rb.value.description),
              content: mediaEntries(rb.value.content),
            };
        }
        const responses: OpResponse[] = [];
        if (isObj(op.responses)) {
          for (const [status, rawRes] of Object.entries(op.responses)) {
            const r = deref(doc, rawRes);
            if (r.unresolved || r.circular) {
              responses.push({ status, content: [], headers: [], unresolvedRef: r.unresolved ?? r.refs[0] });
              continue;
            }
            const rv = r.value;
            if (!isObj(rv)) continue;
            responses.push({
              status,
              description: str(rv.description),
              content: mediaEntries(rv.content),
              headers: isObj(rv.headers) ? Object.keys(rv.headers) : [],
            });
          }
          responses.sort((a, b) => statusOrder(a.status) - statusOrder(b.status));
        } else warnings.push(`${method.toUpperCase()} ${path} has no "responses" object.`);

        const tags = Array.isArray(op.tags) ? op.tags.filter((t): t is string => typeof t === "string") : [];
        let anchor = `op-${method}-${slugify(path)}`;
        for (let i = 2; usedAnchors.has(anchor); i++) anchor = `op-${method}-${slugify(path)}-${i}`;
        usedAnchors.add(anchor);
        const security = Array.isArray(op.security ?? doc.security)
          ? ((op.security ?? doc.security) as Json[]).flatMap((s) => (isObj(s) ? Object.keys(s) : []))
          : [];
        operations.push({
          anchor,
          method: method.toUpperCase(),
          path,
          operationId: str(op.operationId),
          summary: str(op.summary),
          description: str(op.description),
          deprecated: op.deprecated === true,
          tags,
          parameters: [...params.values()],
          requestBody,
          responses,
          security: [...new Set(security)],
        });
      }
    }
  }

  // Groups: declared tags first (in document order), then tags seen on operations, then Untagged.
  const tagDescriptions = new Map<string, string | undefined>();
  if (Array.isArray(doc.tags)) {
    for (const t of doc.tags) if (isObj(t) && str(t.name)) tagDescriptions.set(t.name as string, str(t.description));
  }
  const order: string[] = [...tagDescriptions.keys()];
  for (const op of operations) for (const t of op.tags) if (!order.includes(t)) order.push(t);
  const groups: TagGroup[] = order
    .map((name) => ({ name, description: tagDescriptions.get(name), operations: operations.filter((o) => o.tags.includes(name)) }))
    .filter((g) => g.operations.length > 0);
  const untagged = operations.filter((o) => o.tags.length === 0);
  if (untagged.length) groups.push({ name: UNTAGGED, operations: untagged });

  const comps = isObj(doc.components) && isObj(doc.components.schemas) ? doc.components.schemas : {};
  const schemas = Object.entries(comps).map(([name, schema]) => ({ name, anchor: schemaAnchor(name), schema }));

  const servers = Array.isArray(doc.servers)
    ? doc.servers.flatMap((s) => (isObj(s) && typeof s.url === "string" ? [s.url] : []))
    : [];

  const inf = doc.info as JsonObject;
  return {
    ok: true,
    spec: {
      format: parsed.format,
      doc,
      openapi: openapi as string,
      title: inf.title as string,
      version: String(inf.version),
      description: str(inf.description),
      servers,
      operations,
      groups,
      schemas,
      warnings,
    },
  };
}

function statusOrder(s: string): number {
  if (s === "default") return 1000;
  const n = Number(s.replace(/X/gi, "0"));
  return Number.isFinite(n) ? n : 999;
}

/** Case-insensitive search across path, summary, operationId, method and tags. */
export function matchOperation(op: Operation, q: string): boolean {
  const query = q.trim().toLowerCase();
  if (!query) return true;
  return [op.path, op.method, op.summary ?? "", op.operationId ?? "", op.description ?? "", ...op.tags]
    .join(" ")
    .toLowerCase()
    .includes(query);
}

/** Short human type label for a schema node (without resolving refs). */
export function typeLabel(schema: Json | undefined): string {
  if (!isObj(schema)) return schema === true ? "any" : schema === false ? "never" : "any";
  if (typeof schema.$ref === "string") return refName(schema.$ref);
  const t = schema.type;
  let base: string;
  if (Array.isArray(t)) base = t.filter((x): x is string => typeof x === "string").join(" | ");
  else if (typeof t === "string") base = t;
  else if (schema.oneOf) base = "oneOf";
  else if (schema.anyOf) base = "anyOf";
  else if (schema.allOf) base = "allOf";
  else if (schema.properties) base = "object";
  else if (schema.enum) base = "enum";
  else base = "any";
  if (base === "array" && schema.items !== undefined) base = `array<${typeLabel(schema.items)}>`;
  if (schema.nullable === true) base += " | null";
  return base;
}
