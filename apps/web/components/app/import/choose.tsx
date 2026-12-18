"use client";
/** Step 2: grouped, collapsible checklist of detected endpoints. */
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { AlertTriangle, ChevronDown, FolderOpen, KeyRound, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import type { Candidate, ImportData } from "@/lib/imports";
import { Input } from "@/components/ui/field";
import { MethodTag } from "@/components/ui/status";
import { CapacityMeter, Chip } from "./shared";

export function ChooseStep({ data, selected, onChange }: { data: ImportData; selected: string[]; onChange: (keys: string[]) => void }) {
  const [q, setQ] = useState("");
  const sel = useMemo(() => new Set(selected), [selected]);
  const created = useMemo(() => new Set(data.created_keys), [data.created_keys]);
  const groups = useMemo(() => {
    const term = q.trim().toLowerCase();
    const map = new Map<string, Candidate[]>();
    for (const c of data.candidates) {
      if (term && !`${c.name} ${c.url} ${c.method} ${c.folder.join(" ")}`.toLowerCase().includes(term)) continue;
      const g = c.folder.join(" / ") || "Endpoints";
      map.set(g, [...(map.get(g) ?? []), c]);
    }
    return Array.from(map.entries());
  }, [data.candidates, q]);
  const visible = groups.flatMap(([, list]) => list.map((c) => c.key)).filter((k) => !created.has(k));
  const setMany = (keys: string[], on: boolean) => {
    const n = new Set(sel);
    for (const k of keys) if (on) n.add(k);
    else n.delete(k);
    onChange(data.candidates.map((c) => c.key).filter((k) => n.has(k)));
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-[11px] border border-line bg-bg/60 p-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="flex flex-wrap items-center gap-2 text-[13px]">
            <Chip tone="info">{data.format_label}</Chip>
            <span className="truncate font-semibold text-ink">{data.title}</span>
          </p>
          <p className="mt-1 text-[12.5px] text-muted">
            {data.stats.endpoints} endpoint{data.stats.endpoints === 1 ? "" : "s"}
            {data.stats.folders > 0 && ` in ${data.stats.folders} group${data.stats.folders === 1 ? "" : "s"}`}
            {data.stats.with_sign_in > 0 && ` · ${data.stats.with_sign_in} need sign-in`}
            {data.stats.skipped > 0 && ` · ${data.stats.skipped} skipped`}
          </p>
        </div>
        <CapacityMeter selected={selected.length} remaining={data.plan.remaining} limit={data.plan.monitor_limit} planName={data.plan.plan_name} />
      </div>

      {data.warnings.length > 0 && (
        <ul className="flex flex-col gap-1 rounded-[9px] border border-[#f1dcbc] bg-warn-soft/60 px-3.5 py-2.5 text-[12.5px] text-ink">
          {data.warnings.map((w) => (
            <li key={w} className="flex gap-1.5">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-[#a86513]" aria-hidden /> {w}
            </li>
          ))}
        </ul>
      )}

      <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or address" aria-label="Search endpoints" className="pl-9" />
        </div>
        <div className="flex gap-1 text-[12.5px]">
          <button type="button" className="rounded-[7px] px-2.5 py-1.5 font-medium text-accent hover:bg-accent-soft" onClick={() => setMany(visible, true)}>
            Select all{q ? " shown" : ""}
          </button>
          <button type="button" className="rounded-[7px] px-2.5 py-1.5 font-medium text-muted hover:bg-[#eef0f4] hover:text-ink" onClick={() => setMany(visible, false)}>
            Select none
          </button>
        </div>
      </div>

      {groups.length === 0 ? (
        <p className="rounded-[9px] border border-dashed border-line px-4 py-8 text-center text-[13px] text-muted">Nothing matches “{q}”.</p>
      ) : (
        <div className="flex flex-col gap-2.5">
          {groups.map(([name, list]) => (
            <Group key={name} name={name} list={list} sel={sel} created={created} onToggle={(keys, on) => setMany(keys, on)} />
          ))}
        </div>
      )}
    </div>
  );
}

function Group({ name, list, sel, created, onToggle }: { name: string; list: Candidate[]; sel: Set<string>; created: Set<string>; onToggle: (keys: string[], on: boolean) => void }) {
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(true);
  const keys = list.map((c) => c.key).filter((k) => !created.has(k));
  const count = keys.filter((k) => sel.has(k)).length;
  const all = count === keys.length && keys.length > 0;
  return (
    <section className="overflow-hidden rounded-[11px] border border-line bg-surface">
      <div className="flex items-center gap-2 border-b border-line/80 bg-[#fafbfd] px-3 py-2">
        <input
          type="checkbox"
          className="size-4 accent-[var(--color-accent)]"
          checked={all}
          ref={(el) => {
            if (el) el.indeterminate = count > 0 && !all;
          }}
          onChange={() => onToggle(keys, !all)}
          aria-label={`Select all in ${name}`}
        />
        <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          <FolderOpen className="size-4 shrink-0 text-muted" aria-hidden />
          <span className="truncate text-[13px] font-semibold text-ink">{name}</span>
          <span className="text-[12px] tabular-nums text-muted">
            {count}/{keys.length}
          </span>
          <ChevronDown className={cn("ml-auto size-4 text-muted transition-transform", !open && "-rotate-90")} aria-hidden />
        </button>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.ul
            initial={reduce ? false : { height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            className="divide-y divide-line/80"
          >
            {list.map((c) => {
              const done = created.has(c.key);
              return (
                <li key={c.key}>
                  <label className={cn("flex cursor-pointer items-start gap-3 px-3 py-2.5 transition-colors hover:bg-bg/70", done && "cursor-default opacity-60")}>
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 shrink-0 accent-[var(--color-accent)]"
                      checked={done || sel.has(c.key)}
                      disabled={done}
                      onChange={(e) => onToggle([c.key], e.target.checked)}
                    />
                    <span className="w-12 shrink-0 pt-px">
                      <MethodTag method={c.method} />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium text-ink">{c.name}</span>
                      <span className="block truncate font-mono text-[11.5px] text-muted" title={c.url}>
                        {c.url}
                      </span>
                      {(c.warnings.length > 0 || c.auth_scheme_id || done) && (
                        <span className="mt-1 flex flex-wrap gap-1">
                          {done && <Chip tone="ok">Already created</Chip>}
                          {c.auth_scheme_id && (
                            <Chip tone="info">
                              <KeyRound className="size-3" aria-hidden /> Needs sign-in
                            </Chip>
                          )}
                          {c.warnings.slice(0, 3).map((w) => (
                            <Chip key={w} title={w}>
                              <span className="truncate">{w}</span>
                            </Chip>
                          ))}
                        </span>
                      )}
                    </span>
                  </label>
                </li>
              );
            })}
          </motion.ul>
        )}
      </AnimatePresence>
    </section>
  );
}
