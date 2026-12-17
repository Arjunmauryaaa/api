/**
 * Semantic JSON diff: compares parsed values, so key order and whitespace never matter.
 * Arrays are compared by position by default; with `arrayOrder: false` they are compared as
 * multisets (identical items match regardless of position, the rest are paired by an identity key
 * such as "id" or by position among the leftovers).
 */
import { isPlainObject, jsonTypeOf, preview, toDotPath, toPointer, type PathSeg } from "./json-parse";

export type DiffKind = "added" | "removed" | "changed";

export type DiffEntry = {
  kind: DiffKind;
  /** Dot path, e.g. `$.user.items[2].id`. */
  path: string;
  /** JSON Pointer, e.g. `/user/items/2/id`. */
  pointer: string;
  segs: PathSeg[];
  /** JSON Pointer of the value in the original document (differs from `pointer` when array order is ignored). */
  oldPointer: string;
  oldValue?: unknown;
  newValue?: unknown;
  /** Set when the JSON type changed (e.g. "integer → string"). */
  typeChange?: string;
};

export type DiffOptions = {
  /** true (default): [1,2] and [2,1] differ. false: order is ignored. */
  arrayOrder?: boolean;
};

export function deepEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null) return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (!deepEqual(a[i], b[i])) return false;
    return true;
  }
  if (Array.isArray(b)) return false;
  if (isPlainObject(a) && isPlainObject(b)) {
    const ka = Object.keys(a);
    if (ka.length !== Object.keys(b).length) return false;
    for (const k of ka) {
      if (!Object.prototype.hasOwnProperty.call(b, k) || !deepEqual(a[k], b[k])) return false;
    }
    return true;
  }
  return false;
}

/** Order-insensitive equality (used to match array items when arrayOrder is false). */
function looseEqual(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return false;
    const used = new Array<boolean>(b.length).fill(false);
    outer: for (const x of a) {
      for (let j = 0; j < b.length; j++) {
        if (!used[j] && looseEqual(x, b[j])) {
          used[j] = true;
          continue outer;
        }
      }
      return false;
    }
    return true;
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const ka = Object.keys(a);
    if (ka.length !== Object.keys(b).length) return false;
    return ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && looseEqual(a[k], b[k]));
  }
  return deepEqual(a, b);
}

const ID_KEYS = ["id", "_id", "uuid", "key", "slug", "code", "name"];

function identityOf(v: unknown): string | undefined {
  if (!isPlainObject(v)) return undefined;
  for (const k of ID_KEYS) {
    const x = v[k];
    if (typeof x === "string" || typeof x === "number") return `${k}=${JSON.stringify(x)}`;
  }
  return undefined;
}

function entry(kind: DiffKind, segs: PathSeg[], oldSegs: PathSeg[], oldValue?: unknown, newValue?: unknown): DiffEntry {
  const e: DiffEntry = {
    kind,
    path: toDotPath(segs),
    pointer: toPointer(segs),
    segs: [...segs],
    oldPointer: toPointer(oldSegs),
  };
  if (kind !== "added") e.oldValue = oldValue;
  if (kind !== "removed") e.newValue = newValue;
  if (kind === "changed") {
    const ta = jsonTypeOf(oldValue);
    const tb = jsonTypeOf(newValue);
    const numeric = (t: string) => t === "integer" || t === "number";
    if (ta !== tb && !(numeric(ta) && numeric(tb))) e.typeChange = `${ta} → ${tb}`;
  }
  return e;
}

export function diffJson(a: unknown, b: unknown, opts: DiffOptions = {}): DiffEntry[] {
  const ordered = opts.arrayOrder !== false;
  const out: DiffEntry[] = [];
  const eq = ordered ? deepEqual : looseEqual;

  function walk(x: unknown, y: unknown, segs: PathSeg[], os: PathSeg[]) {
    if (eq(x, y)) return;
    if (isPlainObject(x) && isPlainObject(y)) {
      for (const k of Object.keys(x)) {
        if (!Object.prototype.hasOwnProperty.call(y, k)) out.push(entry("removed", [...os, k], [...os, k], x[k]));
      }
      for (const k of Object.keys(y)) {
        if (!Object.prototype.hasOwnProperty.call(x, k)) out.push(entry("added", [...segs, k], [...os, k], undefined, y[k]));
        else walk(x[k], y[k], [...segs, k], [...os, k]);
      }
      return;
    }
    if (Array.isArray(x) && Array.isArray(y)) {
      if (ordered) {
        const n = Math.max(x.length, y.length);
        for (let i = 0; i < n; i++) {
          if (i >= x.length) out.push(entry("added", [...segs, i], [...os, i], undefined, y[i]));
          else if (i >= y.length) out.push(entry("removed", [...os, i], [...os, i], x[i]));
          else walk(x[i], y[i], [...segs, i], [...os, i]);
        }
        return;
      }
      // Order-insensitive: 1) exact matches, 2) identity-key pairs, 3) same-type leftovers by position.
      const usedX = new Array<boolean>(x.length).fill(false);
      const usedY = new Array<boolean>(y.length).fill(false);
      for (let j = 0; j < y.length; j++) {
        for (let i = 0; i < x.length; i++) {
          if (!usedX[i] && looseEqual(x[i], y[j])) {
            usedX[i] = usedY[j] = true;
            break;
          }
        }
      }
      const pairs: [number, number][] = [];
      for (let j = 0; j < y.length; j++) {
        if (usedY[j]) continue;
        const idY = identityOf(y[j]);
        if (!idY) continue;
        for (let i = 0; i < x.length; i++) {
          if (!usedX[i] && identityOf(x[i]) === idY) {
            usedX[i] = usedY[j] = true;
            pairs.push([i, j]);
            break;
          }
        }
      }
      for (let j = 0; j < y.length; j++) {
        if (usedY[j] || identityOf(y[j])) continue;
        const ty = jsonTypeOf(y[j]);
        if (ty !== "object" && ty !== "array") continue;
        for (let i = 0; i < x.length; i++) {
          if (!usedX[i] && !identityOf(x[i]) && jsonTypeOf(x[i]) === ty) {
            usedX[i] = usedY[j] = true;
            pairs.push([i, j]);
            break;
          }
        }
      }
      for (let i = 0; i < x.length; i++) if (!usedX[i]) out.push(entry("removed", [...os, i], [...os, i], x[i]));
      for (const [i, j] of pairs) walk(x[i], y[j], [...segs, j], [...os, i]);
      for (let j = 0; j < y.length; j++) if (!usedY[j]) out.push(entry("added", [...segs, j], [...os, j], undefined, y[j]));
      return;
    }
    out.push(entry("changed", segs, os, x, y));
  }

  walk(a, b, [], []);
  return out;
}

export type DiffSummary = { added: number; removed: number; changed: number; total: number };

export function summarize(entries: DiffEntry[]): DiffSummary {
  const s = { added: 0, removed: 0, changed: 0, total: entries.length };
  for (const e of entries) s[e.kind]++;
  return s;
}

/** Plain-text report (copy-friendly). */
export function diffTextReport(entries: DiffEntry[], opts: DiffOptions = {}): string {
  const s = summarize(entries);
  const lines = [
    "JSON diff report",
    `Array order: ${opts.arrayOrder === false ? "ignored" : "significant"}`,
    `Summary: ${s.added} added, ${s.removed} removed, ${s.changed} changed`,
    "",
  ];
  if (!entries.length) lines.push("The documents are semantically identical.");
  for (const e of entries) {
    if (e.kind === "added") lines.push(`+ ${e.path}: ${preview(e.newValue, 200)}`);
    else if (e.kind === "removed") lines.push(`- ${e.path}: ${preview(e.oldValue, 200)}`);
    else
      lines.push(
        `~ ${e.path}: ${preview(e.oldValue, 200)} → ${preview(e.newValue, 200)}${e.typeChange ? ` (type ${e.typeChange})` : ""}`,
      );
  }
  return lines.join("\n");
}

/** Machine-readable report. */
export function diffJsonReport(entries: DiffEntry[], opts: DiffOptions = {}): string {
  return JSON.stringify(
    {
      generated_at: new Date().toISOString(),
      array_order: opts.arrayOrder === false ? "ignored" : "significant",
      summary: summarize(entries),
      changes: entries.map((e) => ({
        kind: e.kind,
        path: e.path,
        pointer: e.pointer,
        ...(e.kind !== "added" ? { old: e.oldValue } : {}),
        ...(e.kind !== "removed" ? { new: e.newValue } : {}),
        ...(e.typeChange ? { type_change: e.typeChange } : {}),
      })),
    },
    null,
    2,
  );
}

/* ---------- Pretty lines with paths, for side-by-side highlighting ---------- */

export type PrettyLine = { text: string; pointer: string };

/** Pretty-print `value` (keys in original order) recording the JSON Pointer each line belongs to. */
export function prettyLines(value: unknown, indent = 2): PrettyLine[] {
  const out: PrettyLine[] = [];
  const pad = (d: number) => " ".repeat(d * indent);

  function emit(v: unknown, segs: PathSeg[], depth: number, prefix: string, suffix: string) {
    const ptr = toPointer(segs);
    if (Array.isArray(v)) {
      if (!v.length) return void out.push({ text: `${pad(depth)}${prefix}[]${suffix}`, pointer: ptr });
      out.push({ text: `${pad(depth)}${prefix}[`, pointer: ptr });
      v.forEach((item, i) => emit(item, [...segs, i], depth + 1, "", i < v.length - 1 ? "," : ""));
      out.push({ text: `${pad(depth)}]${suffix}`, pointer: ptr });
      return;
    }
    if (isPlainObject(v)) {
      const keys = Object.keys(v);
      if (!keys.length) return void out.push({ text: `${pad(depth)}${prefix}{}${suffix}`, pointer: ptr });
      out.push({ text: `${pad(depth)}${prefix}{`, pointer: ptr });
      keys.forEach((k, i) => emit(v[k], [...segs, k], depth + 1, `${JSON.stringify(k)}: `, i < keys.length - 1 ? "," : ""));
      out.push({ text: `${pad(depth)}}${suffix}`, pointer: ptr });
      return;
    }
    out.push({ text: `${pad(depth)}${prefix}${JSON.stringify(v)}${suffix}`, pointer: ptr });
  }

  emit(value, [], 0, "", "");
  return out;
}

/** Mark a line when its pointer equals, or is inside, one of the given pointers. */
export function lineMarker(pointer: string, marked: Map<string, DiffKind>): DiffKind | undefined {
  let p = pointer;
  for (;;) {
    const k = marked.get(p);
    if (k) return k;
    if (!p) return undefined;
    p = p.slice(0, p.lastIndexOf("/"));
  }
}
