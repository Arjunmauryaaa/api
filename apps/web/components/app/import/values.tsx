"use client";
/** Connect step, "values" part: never blocks. Shows what was filled, what gets chained from other
 *  requests, what was guessed from examples, and the few details nobody knows yet (optional). */
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, CheckCircle2, ChevronDown, CircleHelp, Eye, EyeOff, Link2, RefreshCw, Sparkles } from "lucide-react";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { humanizeVar, type ImportData, type ImportVariable } from "@/lib/imports";
import { Input } from "@/components/ui/field";
import type { FlowState } from "./shared";

function label(name: string) {
  const s = name.replace(/^(query|body)_/, "");
  if (/^base ?url$/i.test(s)) return "Website address of the API";
  return humanizeVar(s);
}

function fromText(v: ImportVariable) {
  const p = v.produced_by;
  if (!p) return "";
  const where = p.source === "header" ? `the ${p.header} header` : p.path ? p.path : "the response";
  return `from “${p.name}” response → ${where}`;
}

export function ValuesSection({ data, state, set }: { data: ImportData; state: FlowState; set: (p: Partial<FlowState>) => void }) {
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [reveal, setReveal] = useState<Record<string, boolean>>({});
  const selected = new Set(state.selected);
  const used = new Set<string>();
  for (const c of data.candidates) if (selected.has(c.key)) (c.uses ?? c.needs_values).forEach((v) => used.add(v));
  const captured = new Map<string, string>();
  for (const r of data.run?.results ?? []) for (const c of r.captured) captured.set(c.var, c.value);
  const relevant = data.variables.filter((v) => v.name !== "baseUrl" && (used.has(v.name) || (v.has_value && !v.auth_only && v.used_by > 0)));
  const res = (v: ImportVariable) => v.resolution ?? (v.has_value ? "filled" : "unknown");
  const filled = relevant.filter((v) => res(v) === "filled" && !v.auth_only);
  const chained = relevant.filter((v) => res(v) === "chained");
  const inferred = relevant.filter((v) => res(v) === "inferred");
  const unknown = relevant.filter((v) => res(v) === "unknown" && !v.auth_only && !captured.has(v.name));
  const setVar = (name: string, value: string) => set({ variables: { ...state.variables, [name]: value } });

  if (!relevant.length) return null;

  const input = (v: ImportVariable, placeholder?: string) => (
    <div className="relative min-w-0">
      <Input
        aria-label={label(v.name)}
        type={v.secret && !reveal[v.name] ? "password" : "text"}
        autoComplete="off"
        value={state.variables[v.name] ?? (v.secret ? "" : (v.value ?? ""))}
        onChange={(e) => setVar(v.name, e.target.value)}
        placeholder={placeholder ?? (v.secret && v.value_preview ? `Saved: ${v.value_preview}` : "")}
        className={cn("h-8 text-[13px]", v.secret && "pr-9")}
      />
      {v.secret && (
        <button
          type="button"
          onClick={() => setReveal((r) => ({ ...r, [v.name]: !r[v.name] }))}
          aria-label={reveal[v.name] ? "Hide value" : "Show value"}
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:text-ink"
        >
          {reveal[v.name] ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
        </button>
      )}
    </div>
  );

  return (
    <section aria-labelledby="vals-h" className="flex min-w-0 flex-col gap-3">
      <div>
        <h3 id="vals-h" className="text-[14px] font-semibold text-ink">
          Details the APIs need
        </h3>
        <p className="mt-0.5 text-[12.5px] text-muted">Things like an ID or a shop name that go into an API&apos;s address. Nothing here is required: we fill what we can, and the rest can be finished later.</p>
      </div>

      {filled.length > 0 && (
        <div className="min-w-0 rounded-[11px] border border-line">
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="flex w-full items-center gap-2 px-3.5 py-2.5 text-left text-[13px]"
          >
            <CheckCircle2 className="size-4 shrink-0 text-ok" aria-hidden />
            <span className="min-w-0 flex-1 font-medium text-ink">
              {filled.length} value{filled.length === 1 ? "" : "s"} filled in from your file
            </span>
            <span className="text-[12px] text-muted">{open ? "Hide" : "Review"}</span>
            <ChevronDown className={cn("size-4 text-muted transition-transform", open && "rotate-180")} aria-hidden />
          </button>
          <AnimatePresence initial={false}>
            {open && (
              <motion.div initial={reduce ? false : { height: 0 }} animate={{ height: "auto" }} exit={{ height: 0 }} className="overflow-hidden">
                <ul className="grid gap-2 border-t border-line px-3.5 py-3 sm:grid-cols-2">
                  {filled.map((v) => (
                    <li key={v.name} className="min-w-0">
                      <p className="mb-1 truncate text-[12px] font-medium text-ink" title={v.source}>
                        {label(v.name)} <span className="font-normal text-muted">· {v.source || "file"}</span>
                      </p>
                      {input(v)}
                    </li>
                  ))}
                </ul>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      {chained.length > 0 && (
        <div className="min-w-0 rounded-[11px] border border-accent/25 bg-accent-soft/30 px-3.5 py-3">
          <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
            <Link2 className="size-4 text-accent" aria-hidden /> {chained.length} filled in by another API (for example, a login that hands out a key)
          </p>
          <ul className="mt-2 flex flex-col gap-1.5">
            {chained.map((v) => (
              <li key={v.name} className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px]">
                <span className="font-medium text-ink">{label(v.name)}</span>
                <ArrowRight className="size-3 text-muted" aria-hidden />
                <span className="min-w-0 break-words text-muted">{fromText(v)}</span>
                {v.produced_by?.runtime && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-surface px-2 py-px text-[11px] text-accent ring-1 ring-accent/30">
                    <RefreshCw className="size-3" aria-hidden /> fresh before every check
                  </span>
                )}
                {captured.has(v.name) && (
                  <span className="max-w-full truncate rounded-full bg-ok-soft px-2 py-px font-mono text-[11px] text-ok">got: {captured.get(v.name)}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {inferred.length > 0 && (
        <div className="min-w-0 rounded-[11px] border border-line px-3.5 py-3">
          <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
            <Sparkles className="size-4 text-teal" aria-hidden /> {inferred.length} guessed from saved examples
          </p>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {inferred.map((v) => (
              <li key={v.name} className="min-w-0">
                <p className="mb-1 truncate text-[12px] font-medium text-ink">
                  {label(v.name)} <span className="font-normal text-muted">· {v.inferred_from}</span>
                </p>
                {input(v, v.inferred_value ?? "")}
              </li>
            ))}
          </ul>
        </div>
      )}

      {unknown.length > 0 && (
        <div className="min-w-0 rounded-[11px] border border-dashed border-line-strong px-3.5 py-3">
          <p className="flex items-center gap-1.5 text-[13px] font-medium text-ink">
            <CircleHelp className="size-4 text-muted" aria-hidden /> {unknown.length} detail{unknown.length === 1 ? "" : "s"} we couldn’t find (optional)
          </p>
          <p className="mt-0.5 text-[12px] text-muted">
            Leave them blank: those APIs are still added, paused under “Needs details”, and anyone can finish them later.
          </p>
          <ul className="mt-2 grid gap-2 sm:grid-cols-2">
            {unknown.map((v) => (
              <li key={v.name} className="min-w-0">
                <p className="mb-1 truncate text-[12px] font-medium text-ink">
                  {label(v.name)}{" "}
                  <span className="font-normal text-muted">
                    · used by {v.used_by} API{v.used_by === 1 ? "" : "s"}
                  </span>
                </p>
                {input(v, "Optional")}
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
