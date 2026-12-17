"use client";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";

export type TocEntry = { id: string; label: string; step?: number };

/**
 * Sticky "On this page" list with active-section highlighting (IntersectionObserver).
 * Plain anchor links, so it works without JavaScript; the highlight is a progressive enhancement.
 */
export function TocNav({
  items,
  title = "On this page",
  label = "On this page",
  footer,
}: {
  items: TocEntry[];
  title?: string;
  label?: string;
  footer?: React.ReactNode;
}) {
  const [active, setActive] = useState<string | null>(null);

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const els = items.map((i) => document.getElementById(i.id)).filter((e): e is HTMLElement => !!e);
    if (!els.length) return;
    const visible = new Map<string, number>();
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) visible.set(e.target.id, e.boundingClientRect.top);
          else visible.delete(e.target.id);
        }
        if (visible.size) {
          // The topmost heading inside the band wins.
          const first = items.find((i) => visible.has(i.id));
          if (first) setActive(first.id);
        } else {
          // Nothing in the band: pick the last heading above the viewport top.
          let last: string | null = null;
          for (const el of els) if (el.getBoundingClientRect().top < 120) last = el.id;
          if (last) setActive(last);
        }
      },
      { rootMargin: "-88px 0px -60% 0px", threshold: 0 },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [items]);

  return (
    <nav aria-label={label} className="text-[13px]">
      <p className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-muted">{title}</p>
      <ol className="mt-3 flex flex-col border-l border-line">
        {items.map((t) => {
          const on = active === t.id;
          return (
            <li key={t.id}>
              <a
                href={`#${t.id}`}
                aria-current={on ? "location" : undefined}
                className={cn(
                  "-ml-px flex items-start gap-2 border-l-2 py-1.5 pl-3 pr-2 leading-snug transition-colors duration-150",
                  on ? "border-accent font-medium text-ink" : "border-transparent text-muted hover:border-line-strong hover:text-ink",
                )}
              >
                {t.step !== undefined && (
                  <span
                    className={cn(
                      "mt-px grid size-[18px] shrink-0 place-items-center rounded-full border font-mono text-[10.5px]",
                      on ? "border-accent bg-accent text-white" : "border-line-strong bg-surface text-muted",
                    )}
                  >
                    {t.step}
                  </span>
                )}
                <span>{t.label}</span>
              </a>
            </li>
          );
        })}
      </ol>
      {footer && <div className="mt-6">{footer}</div>}
    </nav>
  );
}
