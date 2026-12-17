"use client";
import Link from "next/link";
import { ArrowRight, Globe, Lock, Search, SearchX, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { DotPattern } from "@/components/marketing/page-hero";
import { Container } from "@/components/marketing/container";
import { PRIVACY_LABEL, TOOL_CATEGORIES, TOOLS, type ToolCategory, type ToolInfo, type ToolSlug } from "@/lib/tools/registry";
import { ToolIconTile, toolAccent } from "./tool-icons";

const FEATURED: { slug: ToolSlug; snippet: string[] }[] = [
  { slug: "json-formatter", snippet: ['{', '  "status": "ok",', '  "items": [1, 2, 3]', "}"] },
  { slug: "api-response-validator", snippet: ["✓ $.id is integer", "✓ $.email is email", "✗ $.total: expected number"] },
  { slug: "api-status-checker", snippet: ["GET /v1/health", "200 OK · 142 ms", "dns 8 · tls 31 · ttfb 96"] },
];

const SUGGESTIONS = ["json", "schema", "jwt", "curl", "cron", "429", "openapi"];

const LIFT =
  "transition-[border-color,transform,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_14px_30px_-22px_rgb(23_26_34/0.4)] motion-reduce:transform-none motion-reduce:transition-none";

function PrivacyChip({ t }: { t: ToolInfo }) {
  const Icon = t.privacy === "browser" ? Lock : Globe;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] font-medium",
        t.privacy === "browser" ? "border-[#cde8dc] bg-ok-soft text-ok" : "border-[#cfdcf1] bg-info-soft text-info",
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {PRIVACY_LABEL[t.privacy]}
    </span>
  );
}

function categoryLabel(c: ToolCategory) {
  return TOOL_CATEGORIES.find((x) => x.id === c)?.label ?? c;
}

function ToolCard({ t }: { t: ToolInfo }) {
  const accent = toolAccent(t);
  return (
    <Link href={`/tools/${t.slug}`} className={cn("group relative flex h-full flex-col overflow-hidden rounded-[12px] border border-line bg-surface p-5", LIFT)}>
      <span className={cn("absolute inset-x-0 top-0 h-0.5 opacity-60", accent.rule)} aria-hidden />
      <span className="flex items-start justify-between gap-3">
        <ToolIconTile tool={t} />
        <ArrowRight
          className="mt-1 size-4 shrink-0 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-ink motion-reduce:transform-none"
          aria-hidden
        />
      </span>
      <span className="mt-4 text-[16px] font-semibold text-ink">{t.name}</span>
      <span className="mt-1.5 flex-1 text-[14px] leading-relaxed text-muted">{t.summary}</span>
      <span className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
        <PrivacyChip t={t} />
        <span className={cn("text-[12px] font-medium", accent.text)}>{categoryLabel(t.categories[0])}</span>
      </span>
    </Link>
  );
}

export function ToolsDirectory({ hero }: { hero: React.ReactNode }) {
  const [q, setQ] = useState("");
  const [cat, setCat] = useState<ToolCategory | "all">("all");
  const input = useRef<HTMLInputElement>(null);

  const list = useMemo(() => {
    const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return TOOLS.filter((t) => {
      if (cat !== "all" && !t.categories.includes(cat)) return false;
      if (!terms.length) return true;
      const hay = `${t.name} ${t.summary} ${t.keywords.join(" ")} ${t.categories.map(categoryLabel).join(" ")}`.toLowerCase();
      return terms.every((term) => hay.includes(term));
    });
  }, [q, cat]);

  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const c of TOOL_CATEGORIES) m.set(c.id, TOOLS.filter((t) => t.categories.includes(c.id)).length);
    return m;
  }, []);

  const filtering = q.trim() !== "" || cat !== "all";
  const reset = () => {
    setQ("");
    setCat("all");
    input.current?.focus();
  };

  return (
    <>
      <header className="relative overflow-hidden border-b border-line bg-bg">
        <DotPattern />
        <Container className="relative py-10 sm:py-14">
          {hero}
          <div className="mt-8 max-w-2xl">
            <div className="relative">
              <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-muted" aria-hidden />
              <label htmlFor="tool-search" className="sr-only">
                Search tools
              </label>
              <input
                ref={input}
                id="tool-search"
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search tools: json, jwt, cron, 429…"
                className="h-12 w-full rounded-[10px] border border-line-strong bg-surface pl-12 pr-11 text-[15px] text-ink shadow-[0_1px_2px_rgb(23_26_34/0.04)] placeholder:text-[#a0a6b3] hover:border-[#c3c8d3] focus:border-accent focus:outline-none focus:ring-3 focus:ring-accent/15"
              />
              {q && (
                <button
                  type="button"
                  onClick={() => {
                    setQ("");
                    input.current?.focus();
                  }}
                  className="absolute right-3 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-[6px] text-muted hover:bg-bg hover:text-ink"
                  aria-label="Clear search"
                >
                  <X className="size-4" aria-hidden />
                </button>
              )}
            </div>
          </div>
          <div role="group" aria-label="Filter by category" className="mt-4 flex flex-wrap gap-2">
            {[{ id: "all" as const, label: "All tools" }, ...TOOL_CATEGORIES].map((c) => {
              const active = cat === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setCat(c.id)}
                  className={cn(
                    "inline-flex h-8 items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors duration-150",
                    active ? "border-ink bg-ink text-white" : "border-line bg-surface text-muted hover:border-line-strong hover:text-ink",
                  )}
                >
                  {c.label}
                  <span className={cn("font-mono text-[11.5px]", active ? "text-white/70" : "text-[#a0a6b3]")}>
                    {c.id === "all" ? TOOLS.length : counts.get(c.id)}
                  </span>
                </button>
              );
            })}
          </div>
        </Container>
      </header>

      <Container className="py-10 sm:py-12">
        {!filtering && (
          <section aria-labelledby="featured" className="mb-12">
            <h2 id="featured" className="text-[13px] font-semibold uppercase tracking-wide text-muted">
              Most used
            </h2>
            <ul className="mt-4 grid gap-4 lg:grid-cols-3">
              {FEATURED.map(({ slug, snippet }) => {
                const t = TOOLS.find((x) => x.slug === slug)!;
                return (
                  <li key={slug}>
                    <Link
                      href={`/tools/${slug}`}
                      className={cn("group flex h-full flex-col rounded-[12px] border border-line bg-surface p-5", LIFT)}
                    >
                      <span className="flex items-center gap-3">
                        <ToolIconTile tool={t} />
                        <span className="min-w-0">
                          <span className="block text-[16.5px] font-semibold text-ink">{t.name}</span>
                          <span className="block text-[12.5px] text-muted">{categoryLabel(t.categories[0])}</span>
                        </span>
                      </span>
                      <span className="mt-3 text-[14px] leading-relaxed text-muted">{t.summary}</span>
                      <span
                        aria-hidden
                        className="mt-4 block rounded-[8px] border border-line bg-[#fbfbfc] px-3 py-2.5 font-mono text-[12px] leading-[1.6] text-ink"
                      >
                        {snippet.map((l) => (
                          <span
                            key={l}
                            className={cn(
                              "block truncate whitespace-pre",
                              l.startsWith("✓") && "text-ok",
                              l.startsWith("✗") && "text-bad",
                            )}
                          >
                            {l}
                          </span>
                        ))}
                      </span>
                      <span className="mt-4 flex items-center justify-between">
                        <PrivacyChip t={t} />
                        <span className="inline-flex items-center gap-1 text-[13px] font-medium text-accent">
                          Open tool
                          <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5 motion-reduce:transform-none" aria-hidden />
                        </span>
                      </span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        <section aria-labelledby="all-tools">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="all-tools" className="text-[13px] font-semibold uppercase tracking-wide text-muted">
              {filtering ? "Results" : "All tools"}
            </h2>
            <p className="text-[13px] text-muted" role="status" aria-live="polite">
              {list.length} of {TOOLS.length} {TOOLS.length === 1 ? "tool" : "tools"}
              {filtering && (
                <>
                  {" · "}
                  <button type="button" onClick={reset} className="font-medium text-accent hover:text-accent-hover">
                    Clear filters
                  </button>
                </>
              )}
            </p>
          </div>

          {list.length === 0 ? (
            <div className="mt-4 flex flex-col items-center rounded-[12px] border border-dashed border-line-strong bg-surface px-6 py-12 text-center">
              <span className="grid size-11 place-items-center rounded-[10px] border border-line bg-bg text-muted">
                <SearchX className="size-5" aria-hidden />
              </span>
              <p className="mt-3 text-[15px] font-medium text-ink">
                No tools match {q ? <>“{q}”</> : "this filter"}
                {cat !== "all" && q ? <> in {categoryLabel(cat)}</> : null}.
              </p>
              <p className="mt-1 text-[13.5px] text-muted">Try one of these searches:</p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                {SUGGESTIONS.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => {
                      setCat("all");
                      setQ(s);
                    }}
                    className="h-7 rounded-full border border-line bg-bg px-3 font-mono text-[12.5px] text-ink hover:border-line-strong"
                  >
                    {s}
                  </button>
                ))}
              </div>
              <button type="button" onClick={reset} className="mt-4 text-[14px] font-medium text-accent hover:text-accent-hover">
                Show all {TOOLS.length} tools
              </button>
            </div>
          ) : (
            <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {list.map((t) => (
                <li key={t.slug}>
                  <ToolCard t={t} />
                </li>
              ))}
            </ul>
          )}
        </section>
      </Container>
    </>
  );
}
