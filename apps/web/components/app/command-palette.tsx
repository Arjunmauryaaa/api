"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Activity, BarChart3, Building2, CornerDownLeft, FolderKanban, LayoutDashboard, Loader2, Plus, Search, Siren } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { StatusDot } from "@/components/ui/status";

type Hit = { type: string; id: string; title: string; subtitle: string; href: string; status?: string };
const ICON: Record<string, typeof Search> = { client: Building2, project: FolderKanban, monitor: Activity, incident: Siren, report: BarChart3, page: LayoutDashboard, action: Plus };

/** Shown before typing: jump anywhere with the keyboard. */
const QUICK: Hit[] = [
  { type: "page", id: "overview", title: "Overview", subtitle: "Reliability across every client", href: "/app/overview" },
  { type: "page", id: "analytics", title: "Analytics", subtitle: "Deep reliability analytics: SLA, latency, health grades", href: "/app/analytics" },
  { type: "page", id: "monitors", title: "Monitors", subtitle: "All API monitors", href: "/app/monitors" },
  { type: "page", id: "incidents", title: "Incidents", subtitle: "Open and resolved incidents", href: "/app/incidents" },
  { type: "page", id: "clients", title: "Clients", subtitle: "Agency clients", href: "/app/clients" },
  { type: "page", id: "reports", title: "Reports", subtitle: "Client-ready reliability reports", href: "/app/reports" },
  { type: "action", id: "new-monitor", title: "Create a monitor", subtitle: "Guided setup with a live test", href: "/app/monitors/new" },
  { type: "action", id: "import-apis", title: "Import APIs", subtitle: "From Postman, API docs, cURL, a spreadsheet or a list of links", href: "/app/monitors/import" },
  { type: "action", id: "add-credentials", title: "Add credentials", subtitle: "Finish checks waiting for a password or key", href: "/app/monitors/credentials" },
];

/** Ctrl/Cmd+K global search. Results come from /search, which only returns resources the user may access. */
export function CommandPalette({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [loading, setLoading] = useState(false);
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const reduce = useReducedMotion();
  const list = q.trim() ? hits : QUICK;

  useEffect(() => {
    if (open) setTimeout(() => input.current?.focus(), 10);
  }, [open]);

  const close = () => {
    setQ("");
    setHits([]);
    onClose();
  };

  useEffect(() => {
    if (!q.trim()) return;
    const ctrl = new AbortController();
    const t = setTimeout(() => {
      setLoading(true);
      api<Hit[]>("/search", { query: { q: q.trim() }, signal: ctrl.signal })
        .then((r) => {
          setHits(r.data);
          setActive(0);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }, 160);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [q]);

  const go = (h: Hit) => {
    close();
    router.push(h.href);
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[95] flex items-start justify-center p-4 pt-[12vh]">
          <motion.div
            className="absolute inset-0 bg-[#121725]/40 backdrop-blur-[8px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={close}
          />
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label="Search"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.97, transition: { duration: 0.12 } }}
            transition={reduce ? { duration: 0.12 } : { type: "spring", stiffness: 460, damping: 32 }}
            className="relative w-full max-w-xl overflow-hidden rounded-[14px] border border-white/60 bg-surface/95 shadow-[0_1px_0_rgb(255_255_255/0.9)_inset,0_40px_100px_-24px_rgb(18_23_37/0.55),0_0_0_1px_rgb(23_26_34/0.06)] backdrop-blur-xl"
            onKeyDown={(e) => {
              if (e.key === "Escape") close();
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => Math.min(a + 1, list.length - 1));
              }
              if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => Math.max(a - 1, 0));
              }
              if (e.key === "Enter" && list[active]) go(list[active]);
            }}
          >
            <div className="flex items-center gap-2 border-b border-line px-4">
              <Search className="size-4 text-muted" aria-hidden />
              <input
                ref={input}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search clients, projects, monitors, incidents, reports…"
                className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-[#a0a6b3] focus-visible:outline-none"
                aria-label="Search query"
                role="combobox"
                aria-expanded={hits.length > 0}
                aria-controls="palette-results"
              />
              {loading && <Loader2 className="size-4 animate-spin text-muted" aria-hidden />}
            </div>
            <ul id="palette-results" role="listbox" className="max-h-[50vh] overflow-y-auto p-1.5">
              {!q.trim() && <li className="px-3 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wide text-muted">Jump to</li>}
              {q.trim() && !loading && hits.length === 0 && (
                <li className="px-3 py-6 text-center text-[13px] text-muted">No results for “{q}”.</li>
              )}
              {list.map((h, i) => {
                const Icon = ICON[h.type] ?? Search;
                return (
                  <li key={h.type + h.id} role="option" aria-selected={i === active}>
                    <button
                      onMouseEnter={() => setActive(i)}
                      onClick={() => go(h)}
                      className="relative flex w-full items-center gap-3 rounded-[9px] px-3 py-2 text-left"
                    >
                      {i === active && (
                        <motion.span
                          layoutId="palette-active"
                          className="absolute inset-0 rounded-[9px] bg-accent-soft ring-1 ring-[#c9d3f5]"
                          transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 600, damping: 40 }}
                        />
                      )}
                      <span className={cn("relative grid size-7 shrink-0 place-items-center rounded-[7px] border border-line bg-surface", i === active && "border-[#c9d3f5] text-accent")}>
                        <Icon className={cn("size-3.5", i === active ? "text-accent" : "text-muted")} aria-hidden />
                      </span>
                      <span className="relative min-w-0 flex-1">
                        <span className="flex items-center gap-2 text-[13.5px] font-medium text-ink">
                          {h.status && <StatusDot status={h.status} />}
                          <span className="truncate">{h.title}</span>
                        </span>
                        <span className="block truncate text-[12px] text-muted">{h.subtitle}</span>
                      </span>
                      <span className="relative flex items-center gap-1 text-[11px] capitalize text-muted">
                        {i === active ? <CornerDownLeft className="size-3.5 text-accent" aria-label="Enter" /> : h.type}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            <div className="flex items-center gap-3 border-t border-line bg-[#fafbfd] px-4 py-2 text-[11.5px] text-muted">
              <span><kbd className="font-mono">↑↓</kbd> navigate</span>
              <span><kbd className="font-mono">Enter</kbd> open</span>
              <span><kbd className="font-mono">Esc</kbd> close</span>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
