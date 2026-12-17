"use client";
import { Plus, Trash2 } from "lucide-react";
import { useId } from "react";
import { cn } from "@/lib/cn";
import type { KV } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { inputClass } from "@/components/ui/field";

export type KVRow = KV & { key: string };
let n = 0;
export const kvKey = () => `kv${Date.now().toString(36)}${(n++).toString(36)}`;
export const toKVRows = (list: KV[] | null | undefined): KVRow[] => (list ?? []).map((x) => ({ ...x, key: kvKey() }));
export const fromKVRows = (rows: KVRow[]): KV[] => rows.filter((r) => r.name.trim() !== "").map((r) => ({ name: r.name.trim(), value: r.value }));

/** Key/value list editor (headers, query params). Errors keyed by `<index>.name` / `<index>.value`. */
export function KVEditor({
  label,
  rows,
  onChange,
  errors = {},
  namePlaceholder = "Name",
  valuePlaceholder = "Value",
  addLabel = "Add",
  disabled,
}: {
  label: string;
  rows: KVRow[];
  onChange: (rows: KVRow[]) => void;
  errors?: Record<string, string>;
  namePlaceholder?: string;
  valuePlaceholder?: string;
  addLabel?: string;
  disabled?: boolean;
}) {
  const id = useId();
  const sm = cn(inputClass, "h-8 font-mono text-[13px]");
  return (
    <fieldset disabled={disabled}>
      <legend id={id} className="mb-1.5 text-[13px] font-medium text-ink">
        {label}
      </legend>
      {rows.length > 0 && (
        <ul className="mb-2 flex flex-col gap-2" aria-labelledby={id}>
          {rows.map((r, i) => (
            <li key={r.key} className="flex items-start gap-2">
              <div className="w-2/5 min-w-0">
                <input
                  aria-label={`${label} ${i + 1} name`}
                  aria-invalid={!!errors[`${i}.name`] || undefined}
                  value={r.name}
                  onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))}
                  placeholder={namePlaceholder}
                  className={sm}
                />
                {errors[`${i}.name`] && <p className="mt-1 text-[12px] text-bad">{errors[`${i}.name`]}</p>}
              </div>
              <div className="min-w-0 flex-1">
                <input
                  aria-label={`${label} ${i + 1} value`}
                  aria-invalid={!!errors[`${i}.value`] || undefined}
                  value={r.value}
                  onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))}
                  placeholder={valuePlaceholder}
                  className={sm}
                />
                {errors[`${i}.value`] && <p className="mt-1 text-[12px] text-bad">{errors[`${i}.value`]}</p>}
              </div>
              <Button variant="ghost" size="sm" className="px-2" aria-label={`Remove ${label.toLowerCase()} ${i + 1}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                <Trash2 className="size-3.5" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <Button variant="secondary" size="sm" onClick={() => onChange([...rows, { key: kvKey(), name: "", value: "" }])} disabled={rows.length >= 50}>
        <Plus className="size-3.5" /> {addLabel}
      </Button>
    </fieldset>
  );
}

/** Parse JSON Schema text. Empty = no schema. */
export function parseSchemaText(text: string): { value: Record<string, unknown> | null; error?: string } {
  if (!text.trim()) return { value: null };
  try {
    const v = JSON.parse(text);
    if (!v || typeof v !== "object" || Array.isArray(v)) return { value: null, error: "JSON Schema must be a JSON object." };
    return { value: v as Record<string, unknown> };
  } catch (e) {
    return { value: null, error: `Invalid JSON: ${(e as Error).message}` };
  }
}

export function JsonSchemaEditor({
  value,
  onChange,
  error,
  disabled,
  label = "JSON Schema",
  hint,
}: {
  value: string;
  onChange: (v: string) => void;
  error?: string;
  disabled?: boolean;
  label?: string;
  hint?: React.ReactNode;
}) {
  const id = useId();
  const parsed = parseSchemaText(value);
  const shownError = error ?? parsed.error;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-medium text-ink">
          {label}
        </label>
        {value.trim() && !parsed.error && (
          <button
            type="button"
            disabled={disabled}
            className="text-[12px] font-medium text-accent hover:underline disabled:opacity-50"
            onClick={() => parsed.value && onChange(JSON.stringify(parsed.value, null, 2))}
          >
            Format
          </button>
        )}
      </div>
      <textarea
        id={id}
        value={value}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        spellCheck={false}
        rows={10}
        aria-invalid={!!shownError || undefined}
        aria-describedby={`${id}-d`}
        placeholder={'{\n  "type": "object",\n  "required": ["id", "status"],\n  "properties": {\n    "id": { "type": "string" }\n  }\n}'}
        className={cn(inputClass, "code-area h-auto min-h-[180px] resize-y py-2")}
      />
      <p id={`${id}-d`} className={cn("text-[12px]", shownError ? "text-bad" : "text-muted")} role={shownError ? "alert" : undefined}>
        {shownError ?? hint ?? "Draft 2020-12. Leave empty to skip schema validation."}
      </p>
    </div>
  );
}
