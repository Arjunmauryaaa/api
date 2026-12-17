"use client";
/** Visual rule builder for response assertions (maps 1:1 onto app/services/response_validator.py). */
import { motion, useReducedMotion, AnimatePresence } from "motion/react";
import { Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/cn";
import type { Assertion } from "@/lib/types";
import { inputClass } from "@/components/ui/field";
import { Button } from "@/components/ui/button";

export type ExpectKind = "none" | "type" | "literal" | "text" | "regex" | "number" | "range" | "int";

export const OPERATORS: { value: string; label: string; expects: ExpectKind; group: string }[] = [
  { value: "exists", label: "exists", expects: "none", group: "Presence" },
  { value: "not_exists", label: "does not exist", expects: "none", group: "Presence" },
  { value: "not_empty", label: "is not empty", expects: "none", group: "Presence" },
  { value: "type", label: "is of type", expects: "type", group: "Type & format" },
  { value: "is_email", label: "is an email", expects: "none", group: "Type & format" },
  { value: "is_uuid", label: "is a UUID", expects: "none", group: "Type & format" },
  { value: "is_url", label: "is a URL", expects: "none", group: "Type & format" },
  { value: "equals", label: "equals", expects: "literal", group: "Value" },
  { value: "not_equals", label: "does not equal", expects: "literal", group: "Value" },
  { value: "contains", label: "contains", expects: "literal", group: "Value" },
  { value: "not_contains", label: "does not contain", expects: "literal", group: "Value" },
  { value: "matches", label: "matches regex", expects: "regex", group: "Value" },
  { value: "gt", label: ">", expects: "number", group: "Number" },
  { value: "gte", label: "≥", expects: "number", group: "Number" },
  { value: "lt", label: "<", expects: "number", group: "Number" },
  { value: "lte", label: "≤", expects: "number", group: "Number" },
  { value: "between", label: "is between", expects: "range", group: "Number" },
  { value: "length_eq", label: "length =", expects: "int", group: "Length" },
  { value: "length_gte", label: "length ≥", expects: "int", group: "Length" },
  { value: "length_lte", label: "length ≤", expects: "int", group: "Length" },
];
const OP = Object.fromEntries(OPERATORS.map((o) => [o.value, o]));
export const JSON_TYPES = ["string", "number", "integer", "boolean", "object", "array", "null"] as const;

/** Editable row. `text` holds the raw input; `min`/`max` are used by "between". */
export type RuleRow = {
  key: string;
  source: "body" | "header";
  path: string;
  operator: string;
  text: string;
  min: string;
  max: string;
  enabled: boolean;
};

let seq = 0;
export const newKey = () => `r${Date.now().toString(36)}${(seq++).toString(36)}`;

export function emptyRule(): RuleRow {
  return { key: newKey(), source: "body", path: "", operator: "exists", text: "", min: "", max: "", enabled: true };
}

/** Parse a literal: JSON (number, true/false/null, "quoted", [..], {..}) when valid, otherwise plain text. */
export function parseLiteral(text: string): unknown {
  const t = text.trim();
  if (t === "") return "";
  try {
    return JSON.parse(t);
  } catch {
    return text;
  }
}

function literalKind(v: unknown) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return typeof v;
}

export function fromAssertion(a: Assertion): RuleRow {
  const r: RuleRow = { key: a.id ?? newKey(), source: a.source, path: a.path, operator: a.operator, text: "", min: "", max: "", enabled: a.enabled };
  const kind = OP[a.operator]?.expects;
  if (kind === "range" && Array.isArray(a.expected)) {
    r.min = String(a.expected[0] ?? "");
    r.max = String(a.expected[1] ?? "");
  } else if (kind === "literal") {
    r.text = typeof a.expected === "string" ? (/^(-?\d|true$|false$|null$|["[{])/.test(a.expected.trim()) ? JSON.stringify(a.expected) : a.expected) : JSON.stringify(a.expected);
  } else if (a.expected != null) {
    r.text = String(a.expected);
  }
  return r;
}

export function toAssertion(r: RuleRow): Omit<Assertion, "id"> {
  const kind = OP[r.operator]?.expects ?? "none";
  let expected: unknown = null;
  if (kind === "type" || kind === "text" || kind === "regex") expected = r.text;
  if (kind === "literal") expected = parseLiteral(r.text);
  if (kind === "number" || kind === "int") expected = Number(r.text);
  if (kind === "range") expected = [Number(r.min), Number(r.max)];
  return { source: r.source, path: r.path.trim(), operator: r.operator, expected, enabled: r.enabled };
}

const PATH_RE = /^\$?(\.?([^.[\]]+)|\[\d+\])*$/;

/** Returns errors keyed by `<index>.<field>`. */
export function validateRules(rows: RuleRow[]): Record<string, string> {
  const e: Record<string, string> = {};
  rows.forEach((r, i) => {
    const kind = OP[r.operator]?.expects;
    if (!OP[r.operator]) e[`${i}.operator`] = "Choose a condition.";
    if (r.source === "header" && !r.path.trim()) e[`${i}.path`] = "Enter a header name.";
    if (r.source === "body" && r.path.trim() && !PATH_RE.test(r.path.trim())) e[`${i}.path`] = "Use dot paths like data.items[0].id";
    if (r.path.length > 300) e[`${i}.path`] = "Path is too long.";
    if (kind === "type" && !JSON_TYPES.includes(r.text as (typeof JSON_TYPES)[number])) e[`${i}.text`] = "Choose a type.";
    if (kind === "regex") {
      if (!r.text) e[`${i}.text`] = "Enter a pattern.";
      else
        try {
          new RegExp(r.text);
        } catch {
          e[`${i}.text`] = "Invalid regular expression.";
        }
    }
    if (kind === "literal" && r.text.trim() === "" && r.operator !== "equals" && r.operator !== "not_equals") e[`${i}.text`] = "Enter a value.";
    if (kind === "number" && (r.text.trim() === "" || !Number.isFinite(Number(r.text)))) e[`${i}.text`] = "Enter a number.";
    if (kind === "int" && !/^\d+$/.test(r.text.trim())) e[`${i}.text`] = "Enter a whole number.";
    if (kind === "range") {
      if (r.min.trim() === "" || !Number.isFinite(Number(r.min))) e[`${i}.min`] = "Min must be a number.";
      if (r.max.trim() === "" || !Number.isFinite(Number(r.max))) e[`${i}.max`] = "Max must be a number.";
      if (!e[`${i}.min`] && !e[`${i}.max`] && Number(r.min) > Number(r.max)) e[`${i}.max`] = "Max must be ≥ min.";
    }
  });
  return e;
}

export function AssertionBuilder({
  rows,
  onChange,
  errors = {},
  disabled,
}: {
  rows: RuleRow[];
  onChange: (rows: RuleRow[]) => void;
  errors?: Record<string, string>;
  disabled?: boolean;
}) {
  const reduce = useReducedMotion();
  const update = (i: number, patch: Partial<RuleRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const sm = cn(inputClass, "h-8 text-[13px]");

  return (
    <div>
      {rows.length === 0 ? (
        <p className="rounded-[8px] border border-dashed border-line px-3 py-4 text-center text-[13px] text-muted">
          No rules yet. Rules check fields in the JSON body or headers on every check.
        </p>
      ) : (
        <ul className="divide-y divide-line rounded-[8px] border border-line" aria-label="Validation rules">
          <AnimatePresence initial={false}>
            {rows.map((r, i) => {
              const kind = OP[r.operator]?.expects ?? "none";
              const err = (f: string) => errors[`${i}.${f}`];
              const lit = kind === "literal" && r.text.trim() !== "" ? parseLiteral(r.text) : undefined;
              return (
                <motion.li
                  key={r.key}
                  initial={reduce ? false : { opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={reduce ? { opacity: 0 } : { opacity: 0, height: 0 }}
                  transition={{ duration: 0.18 }}
                  className={cn("overflow-hidden", !r.enabled && "bg-bg")}
                >
                  <fieldset disabled={disabled} className="flex flex-wrap items-start gap-2 px-3 py-2.5">
                    <legend className="sr-only">Rule {i + 1}</legend>
                    <label className="flex h-8 items-center" title={r.enabled ? "Enabled" : "Disabled"}>
                      <input type="checkbox" checked={r.enabled} onChange={(e) => update(i, { enabled: e.target.checked })} className="size-4 accent-[#3859d6]" aria-label={`Rule ${i + 1} enabled`} />
                    </label>
                    <select aria-label={`Rule ${i + 1} source`} value={r.source} onChange={(e) => update(i, { source: e.target.value as RuleRow["source"] })} className={cn(sm, "w-[92px]")}>
                      <option value="body">Body</option>
                      <option value="header">Header</option>
                    </select>
                    <div className="min-w-[160px] flex-1">
                      <input
                        aria-label={`Rule ${i + 1} ${r.source === "header" ? "header name" : "field path"}`}
                        aria-invalid={!!err("path") || undefined}
                        value={r.path}
                        onChange={(e) => update(i, { path: e.target.value })}
                        placeholder={r.source === "header" ? "content-type" : "data.items[0].id  (empty = root)"}
                        className={cn(sm, "font-mono")}
                      />
                      {err("path") && <p className="mt-1 text-[12px] text-bad">{err("path")}</p>}
                    </div>
                    <select
                      aria-label={`Rule ${i + 1} condition`}
                      value={r.operator}
                      onChange={(e) => {
                        const next = OP[e.target.value]?.expects;
                        update(i, { operator: e.target.value, text: next === "type" ? "string" : next === kind ? r.text : "" });
                      }}
                      className={cn(sm, "w-[150px]")}
                    >
                      {Array.from(new Set(OPERATORS.map((o) => o.group))).map((g) => (
                        <optgroup key={g} label={g}>
                          {OPERATORS.filter((o) => o.group === g).map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                    {kind !== "none" && (
                      <div className="min-w-[160px] flex-1">
                        {kind === "type" ? (
                          <select aria-label={`Rule ${i + 1} expected type`} value={r.text} onChange={(e) => update(i, { text: e.target.value })} className={sm}>
                            {JSON_TYPES.map((t) => (
                              <option key={t} value={t}>
                                {t}
                              </option>
                            ))}
                          </select>
                        ) : kind === "range" ? (
                          <div className="flex items-center gap-1.5">
                            <input aria-label={`Rule ${i + 1} minimum`} aria-invalid={!!err("min") || undefined} inputMode="decimal" value={r.min} onChange={(e) => update(i, { min: e.target.value })} placeholder="min" className={cn(sm, "font-mono")} />
                            <span className="text-[12px] text-muted">and</span>
                            <input aria-label={`Rule ${i + 1} maximum`} aria-invalid={!!err("max") || undefined} inputMode="decimal" value={r.max} onChange={(e) => update(i, { max: e.target.value })} placeholder="max" className={cn(sm, "font-mono")} />
                          </div>
                        ) : (
                          <input
                            aria-label={`Rule ${i + 1} expected value`}
                            aria-invalid={!!err("text") || undefined}
                            inputMode={kind === "number" || kind === "int" ? "decimal" : undefined}
                            value={r.text}
                            onChange={(e) => update(i, { text: e.target.value })}
                            placeholder={kind === "regex" ? "^ord_[a-z0-9]+$" : kind === "number" ? "0" : kind === "int" ? "1" : 'active, 42, true, "42"'}
                            className={cn(sm, "font-mono")}
                          />
                        )}
                        {(err("text") || err("min") || err("max")) && <p className="mt-1 text-[12px] text-bad">{err("text") || err("min") || err("max")}</p>}
                        {lit !== undefined && !err("text") && <p className="mt-1 text-[11.5px] text-muted">Compared as {literalKind(lit)}</p>}
                      </div>
                    )}
                    <Button variant="ghost" size="sm" onClick={() => onChange(rows.filter((_, j) => j !== i))} aria-label={`Remove rule ${i + 1}`} className="px-2">
                      <Trash2 className="size-3.5" />
                    </Button>
                  </fieldset>
                </motion.li>
              );
            })}
          </AnimatePresence>
        </ul>
      )}
      <Button variant="secondary" size="sm" className="mt-2" onClick={() => onChange([...rows, emptyRule()])} disabled={disabled || rows.length >= 50}>
        <Plus className="size-3.5" /> Add rule
      </Button>
    </div>
  );
}
