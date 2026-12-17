/**
 * JSON Schema validation (draft 2020-12 via Ajv) mapped to friendly, path-addressed findings,
 * plus an "expected example" comparator that needs no schema.
 */
import Ajv2020 from "ajv/dist/2020";
import type { ErrorObject } from "ajv";
import addFormats from "ajv-formats";
import { isPlainObject, jsonTypeOf, pointerToSegs, preview, toDotPath, toPointer, type PathSeg } from "./json-parse";

export type FindingKind = "missing" | "type" | "unexpected" | "format" | "enum" | "other";

export type Finding = {
  kind: FindingKind;
  /** JSON Pointer of the offending location, e.g. `/user/email`. */
  pointer: string;
  /** Dot path, e.g. `$.user.email`. */
  path: string;
  message: string;
  expected?: string;
  actual?: string;
};

export type ValidationResult =
  | { ok: true; valid: boolean; findings: Finding[] }
  | { ok: false; schemaError: string };

export const KIND_LABEL: Record<FindingKind, string> = {
  missing: "Missing field",
  type: "Type mismatch",
  unexpected: "Unexpected field",
  format: "Invalid format",
  enum: "Value not allowed",
  other: "Constraint failed",
};

function getAt(data: unknown, segs: PathSeg[]): unknown {
  let cur: unknown = data;
  for (const s of segs) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as Record<string, unknown>)[s as string];
  }
  return cur;
}

function makeFinding(kind: FindingKind, segs: PathSeg[], message: string, expected?: string, actual?: string): Finding {
  return { kind, pointer: toPointer(segs) || "/", path: toDotPath(segs), message, expected, actual };
}

function mapError(e: ErrorObject, data: unknown): Finding | null {
  const segs = pointerToSegs(e.instancePath);
  const value = getAt(data, segs);
  const p = e.params as Record<string, unknown>;
  switch (e.keyword) {
    case "required": {
      const name = String(p.missingProperty);
      return makeFinding("missing", [...segs, name], `Required field "${name}" is missing.`, "present", "absent");
    }
    case "dependentRequired": {
      const name = String(p.missingProperty);
      return makeFinding("missing", [...segs, name], `"${name}" is required when "${String(p.property)}" is present.`);
    }
    case "type": {
      const expected = String(p.type);
      const actual = jsonTypeOf(value);
      return makeFinding("type", segs, `Expected ${expected} but got ${actual}.`, expected, `${actual} ${preview(value, 60)}`);
    }
    case "additionalProperties": {
      const name = String(p.additionalProperty);
      return makeFinding("unexpected", [...segs, name], `Field "${name}" is not allowed by the schema.`, "absent", preview(getAt(value, [name]), 60));
    }
    case "unevaluatedProperties": {
      const name = String(p.unevaluatedProperty);
      return makeFinding("unexpected", [...segs, name], `Field "${name}" is not defined by the schema.`, "absent", preview(getAt(value, [name]), 60));
    }
    case "format":
      return makeFinding("format", segs, `Value does not match format "${String(p.format)}".`, String(p.format), preview(value, 60));
    case "enum":
      return makeFinding(
        "enum",
        segs,
        "Value is not one of the allowed values.",
        (p.allowedValues as unknown[]).map((v) => preview(v, 30)).join(", "),
        preview(value, 60),
      );
    case "const":
      return makeFinding("enum", segs, "Value must equal the constant in the schema.", preview(p.allowedValue, 60), preview(value, 60));
    case "if":
    case "anyOf":
    case "oneOf":
    case "allOf":
      // Composite keywords: the underlying errors are reported individually.
      return e.keyword === "oneOf" || e.keyword === "anyOf"
        ? makeFinding("other", segs, `Value must match ${e.keyword === "oneOf" ? "exactly one" : "at least one"} of the alternative schemas.`, undefined, preview(value, 60))
        : null;
    default:
      return makeFinding("other", segs, `${e.message ?? "Constraint failed"} (${e.keyword}).`, undefined, preview(value, 60));
  }
}

/* ---------- "Flag fields not in schema" walker ---------- */

type Schema = Record<string, unknown>;

function resolveRef(root: Schema, ref: string): Schema | undefined {
  if (!ref.startsWith("#")) return undefined;
  const segs = pointerToSegs(decodeURIComponent(ref.slice(1)));
  const target = getAt(root, segs);
  return isPlainObject(target) ? target : undefined;
}

/** Flatten $ref / allOf / anyOf / oneOf into the list of subschemas that describe the same instance. */
function collect(root: Schema, s: unknown, out: Schema[], depth = 0): void {
  if (!isPlainObject(s) || depth > 20) return;
  out.push(s);
  if (typeof s.$ref === "string") collect(root, resolveRef(root, s.$ref), out, depth + 1);
  for (const k of ["allOf", "anyOf", "oneOf"]) {
    const arr = s[k];
    if (Array.isArray(arr)) for (const sub of arr) collect(root, sub, out, depth + 1);
  }
  for (const k of ["then", "else"]) if (isPlainObject(s[k])) collect(root, s[k], out, depth + 1);
}

function findUnexpected(root: Schema, schema: unknown, data: unknown, segs: PathSeg[], out: Finding[]): void {
  const parts: Schema[] = [];
  collect(root, schema, parts);
  if (!parts.length) return;
  if (isPlainObject(data)) {
    const known = new Map<string, Schema[]>();
    const patterns: RegExp[] = [];
    let describesObject = false;
    let allowsExtra = false;
    for (const p of parts) {
      if (isPlainObject(p.properties)) {
        describesObject = true;
        for (const [k, v] of Object.entries(p.properties)) {
          const list = known.get(k) ?? [];
          list.push(v as Schema);
          known.set(k, list);
        }
      }
      if (isPlainObject(p.patternProperties)) {
        describesObject = true;
        for (const pat of Object.keys(p.patternProperties)) {
          try {
            patterns.push(new RegExp(pat, "u"));
          } catch {
            /* ignore invalid pattern */
          }
        }
      }
      // An explicit additionalProperties schema (or true) means extra keys are intentional; false is already reported by Ajv.
      if ("additionalProperties" in p || "unevaluatedProperties" in p) allowsExtra = true;
    }
    for (const [k, v] of Object.entries(data)) {
      const subs = known.get(k);
      if (subs) {
        for (const sub of subs) findUnexpected(root, sub, v, [...segs, k], out);
      } else if (describesObject && !allowsExtra && !patterns.some((r) => r.test(k))) {
        out.push(makeFinding("unexpected", [...segs, k], `Field "${k}" is not defined in the schema.`, "absent", preview(v, 60)));
      }
    }
  } else if (Array.isArray(data)) {
    data.forEach((item, i) => {
      for (const p of parts) {
        const prefix = Array.isArray(p.prefixItems) ? p.prefixItems : undefined;
        if (prefix && i < prefix.length) findUnexpected(root, prefix[i], item, [...segs, i], out);
        else if (isPlainObject(p.items)) findUnexpected(root, p.items, item, [...segs, i], out);
      }
    });
  }
}

/* ---------- Public API ---------- */

/** A fresh instance per run: avoids cache growth and "$id already exists" conflicts between runs. */
function ajv() {
  const instance = new Ajv2020({ allErrors: true, strict: false, validateFormats: true, allowUnionTypes: true });
  addFormats(instance);
  return instance;
}

export function validateAgainstSchema(
  data: unknown,
  schema: unknown,
  opts: { flagUnknown?: boolean } = {},
): ValidationResult {
  if (!isPlainObject(schema) && typeof schema !== "boolean") {
    return { ok: false, schemaError: "The schema must be a JSON object (or a boolean)." };
  }
  let validate;
  try {
    validate = ajv().compile(schema as Schema | boolean);
  } catch (e) {
    return { ok: false, schemaError: e instanceof Error ? e.message : "The schema could not be compiled." };
  }
  validate(data);
  const findings: Finding[] = [];
  const seen = new Set<string>();
  const add = (f: Finding | null) => {
    if (!f) return;
    const key = `${f.kind}|${f.pointer}|${f.message}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(f);
  };
  for (const e of validate.errors ?? []) add(mapError(e, data));
  if (opts.flagUnknown && isPlainObject(schema)) {
    const extra: Finding[] = [];
    findUnexpected(schema, schema, data, [], extra);
    for (const f of extra) if (!findings.some((x) => x.kind === "unexpected" && x.pointer === f.pointer)) add(f);
  }
  const order: FindingKind[] = ["missing", "type", "unexpected", "format", "enum", "other"];
  findings.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || a.pointer.localeCompare(b.pointer));
  return { ok: true, valid: findings.length === 0, findings };
}

/* ---------- Compare with an expected example ---------- */

export type KeyItem = { path: string; pointer: string; expected?: string; actual?: string };

export type ExampleComparison = {
  missing: KeyItem[];
  unexpected: KeyItem[];
  matching: KeyItem[];
  typeMismatches: KeyItem[];
};

/**
 * Compare the shape of `actual` with an `expected` example: keys missing from actual, keys not in the
 * example, keys present in both, and keys whose JSON type differs. Values are not compared.
 * Each actual array item is compared with the expected item at the same index (or the last expected item).
 */
export function compareWithExample(expected: unknown, actual: unknown): ExampleComparison {
  const res: ExampleComparison = { missing: [], unexpected: [], matching: [], typeMismatches: [] };
  const item = (segs: PathSeg[], e?: unknown, a?: unknown): KeyItem => ({
    path: toDotPath(segs),
    pointer: toPointer(segs) || "/",
    ...(e !== undefined ? { expected: preview(e, 60) } : {}),
    ...(a !== undefined ? { actual: preview(a, 60) } : {}),
  });
  const sameType = (e: unknown, a: unknown) => {
    const te = jsonTypeOf(e);
    const ta = jsonTypeOf(a);
    const num = (t: string) => t === "integer" || t === "number";
    return te === ta || (num(te) && num(ta));
  };

  function walk(e: unknown, a: unknown, segs: PathSeg[]) {
    if (isPlainObject(e) && isPlainObject(a)) {
      for (const k of Object.keys(e)) {
        if (!Object.prototype.hasOwnProperty.call(a, k)) res.missing.push(item([...segs, k], e[k]));
      }
      for (const k of Object.keys(a)) {
        if (!Object.prototype.hasOwnProperty.call(e, k)) {
          res.unexpected.push(item([...segs, k], undefined, a[k]));
          continue;
        }
        if (!sameType(e[k], a[k])) {
          res.typeMismatches.push({
            ...item([...segs, k]),
            expected: jsonTypeOf(e[k]),
            actual: `${jsonTypeOf(a[k])} ${preview(a[k], 40)}`,
          });
          continue;
        }
        res.matching.push(item([...segs, k], undefined, a[k]));
        walk(e[k], a[k], [...segs, k]);
      }
      return;
    }
    if (Array.isArray(e) && Array.isArray(a) && e.length) {
      a.forEach((x, i) => {
        const tmpl = e[Math.min(i, e.length - 1)];
        if (!sameType(tmpl, x)) {
          res.typeMismatches.push({ ...item([...segs, i]), expected: jsonTypeOf(tmpl), actual: `${jsonTypeOf(x)} ${preview(x, 40)}` });
        } else walk(tmpl, x, [...segs, i]);
      });
      return;
    }
    if (segs.length === 0 && !sameType(e, a)) {
      res.typeMismatches.push({ ...item(segs), expected: jsonTypeOf(e), actual: jsonTypeOf(a) });
    }
  }

  walk(expected, actual, []);
  return res;
}

/* ---------- Reports ---------- */

export function findingsTextReport(findings: Finding[], title = "API response validation report"): string {
  const lines = [title, `Result: ${findings.length ? `FAIL (${findings.length} problem${findings.length === 1 ? "" : "s"})` : "PASS"}`, ""];
  for (const f of findings) {
    lines.push(`[${KIND_LABEL[f.kind]}] ${f.path}  (${f.pointer})`);
    lines.push(`  ${f.message}`);
    if (f.expected) lines.push(`  expected: ${f.expected}`);
    if (f.actual) lines.push(`  actual:   ${f.actual}`);
  }
  return lines.join("\n");
}

export function findingsJsonReport(findings: Finding[]): string {
  return JSON.stringify(
    {
      generated_at: new Date().toISOString(),
      result: findings.length ? "fail" : "pass",
      counts: findings.reduce<Record<string, number>>((acc, f) => ((acc[f.kind] = (acc[f.kind] ?? 0) + 1), acc), {}),
      findings,
    },
    null,
    2,
  );
}
