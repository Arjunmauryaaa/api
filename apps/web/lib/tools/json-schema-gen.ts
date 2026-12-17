/**
 * Infer a JSON Schema (draft 2020-12) from one example JSON value.
 * Array items are merged into a single item schema: object keys that are missing from some items
 * become optional, integer + number widen to number, and mixed scalar types become a type list.
 */
import { isPlainObject, toDotPath, type PathSeg } from "./json-parse";

export const DRAFT_2020_12 = "https://json-schema.org/draft/2020-12/schema";

export type SchemaGenOptions = {
  /** Mark every observed property as required (default: only properties present in every sample). */
  requireAll?: boolean;
  /** Detect string formats (email, date-time, date, uri, uuid, ipv4). Default true. */
  detectFormats?: boolean;
  /** Add "additionalProperties": false to every object. Default false. */
  noAdditional?: boolean;
  /** Optional root title. */
  title?: string;
};

type Prim = "null" | "boolean" | "integer" | "number" | "string" | "object" | "array";

type Shape = {
  types: Set<Prim>;
  /** Object properties (insertion order preserved). */
  props: Map<string, Shape>;
  propSeen: Map<string, number>;
  objCount: number;
  items?: Shape;
  arrCount: number;
  /** Formats seen for strings; null entry means "a string with no recognised format". */
  formats: Set<string | null>;
};

function emptyShape(): Shape {
  return { types: new Set(), props: new Map(), propSeen: new Map(), objCount: 0, arrCount: 0, formats: new Set() };
}

const RE = {
  uuid: /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
  dateTime: /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])[Tt]([01]\d|2[0-3]):[0-5]\d:([0-5]\d|60)(\.\d+)?([Zz]|[+-]([01]\d|2[0-3]):[0-5]\d)$/,
  date: /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/,
  email: /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/,
  uri: /^(https?|ftp|wss?):\/\/[^\s/$.?#][^\s]*$/i,
  ipv4: /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/,
};

export function detectFormat(s: string): string | null {
  if (RE.uuid.test(s)) return "uuid";
  if (RE.dateTime.test(s)) return "date-time";
  if (RE.date.test(s)) {
    const [y, m, d] = s.split("-").map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d ? "date" : null;
  }
  if (RE.email.test(s)) return "email";
  if (RE.uri.test(s)) return "uri";
  if (RE.ipv4.test(s)) return "ipv4";
  return null;
}

function observe(shape: Shape, v: unknown, detect: boolean): void {
  if (v === null) shape.types.add("null");
  else if (typeof v === "boolean") shape.types.add("boolean");
  else if (typeof v === "number") shape.types.add(Number.isInteger(v) ? "integer" : "number");
  else if (typeof v === "string") {
    shape.types.add("string");
    shape.formats.add(detect ? detectFormat(v) : null);
  } else if (Array.isArray(v)) {
    shape.types.add("array");
    shape.arrCount++;
    for (const item of v) {
      shape.items ??= emptyShape();
      observe(shape.items, item, detect);
    }
  } else if (isPlainObject(v)) {
    shape.types.add("object");
    shape.objCount++;
    for (const [k, val] of Object.entries(v)) {
      let p = shape.props.get(k);
      if (!p) {
        p = emptyShape();
        shape.props.set(k, p);
      }
      shape.propSeen.set(k, (shape.propSeen.get(k) ?? 0) + 1);
      observe(p, val, detect);
    }
  }
}

export type SchemaNote = { path: string; message: string };

type JsonSchema = Record<string, unknown>;

const TYPE_ORDER: Prim[] = ["object", "array", "string", "integer", "number", "boolean", "null"];

function emit(shape: Shape, opts: SchemaGenOptions, segs: PathSeg[], notes: SchemaNote[]): JsonSchema {
  const types = new Set(shape.types);
  if (types.has("integer") && types.has("number")) types.delete("integer");
  const list = TYPE_ORDER.filter((t) => types.has(t));
  const out: JsonSchema = {};
  if (list.length === 1) out.type = list[0];
  else if (list.length > 1) out.type = list;
  const path = toDotPath(segs);

  if (list.length === 1 && list[0] === "null") {
    notes.push({
      path,
      message: "Only null was seen here, so the schema allows null only. Add the real type (for example [\"string\", \"null\"]).",
    });
  }

  if (types.has("string") && opts.detectFormats !== false && shape.formats.size === 1) {
    const [f] = [...shape.formats];
    if (f) out.format = f;
  }

  if (types.has("object")) {
    const properties: JsonSchema = {};
    const required: string[] = [];
    for (const [k, p] of shape.props) {
      properties[k] = emit(p, opts, [...segs, k], notes);
      const always = (shape.propSeen.get(k) ?? 0) === shape.objCount;
      if (opts.requireAll || always) required.push(k);
      else notes.push({ path: toDotPath([...segs, k]), message: "Present in only some array items, so it is optional." });
    }
    out.properties = properties;
    if (required.length) out.required = required;
    if (opts.noAdditional) out.additionalProperties = false;
  }

  if (types.has("array")) {
    if (shape.items && shape.items.types.size) {
      out.items = emit(shape.items, opts, [...segs, 0], notes);
      const itemTypes = [...shape.items.types].filter((t) => t !== "integer" || !shape.items!.types.has("number"));
      if (itemTypes.length > 1) {
        notes.push({ path: toDotPath([...segs, 0]).replace(/\[0\]$/, "[*]"), message: `Items have mixed types (${itemTypes.join(", ")}).` });
      }
    } else {
      out.items = {};
      notes.push({ path, message: "The array was empty, so its item type is unknown and any item is allowed." });
    }
  }

  return out;
}

export type SchemaGenResult = { schema: JsonSchema; notes: SchemaNote[] };

export function generateSchema(value: unknown, opts: SchemaGenOptions = {}): SchemaGenResult {
  const shape = emptyShape();
  observe(shape, value, opts.detectFormats !== false);
  const notes: SchemaNote[] = [];
  const body = emit(shape, opts, [], notes);
  const schema: JsonSchema = { $schema: DRAFT_2020_12 };
  if (opts.title) schema.title = opts.title;
  Object.assign(schema, body);
  return { schema, notes };
}
