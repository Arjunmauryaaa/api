"use client";
import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { cn } from "@/lib/cn";

export type FaqItem = { q: string; a: React.ReactNode };

/**
 * Accessible accordion: each question is a button (aria-expanded / aria-controls) inside a heading.
 * Answers stay in the server-rendered HTML (hidden attribute) so they are indexable.
 */
export function Faq({ items, headingLevel = 3 }: { items: FaqItem[]; headingLevel?: 2 | 3 }) {
  const [open, setOpen] = useState<number | null>(0);
  const base = useId();
  const H = headingLevel === 2 ? "h2" : "h3";
  return (
    <div className="divide-y divide-line rounded-[12px] border border-line bg-surface">
      {items.map((item, i) => {
        const expanded = open === i;
        const btnId = `${base}-q${i}`;
        const panelId = `${base}-a${i}`;
        return (
          <div key={item.q}>
            <H className="m-0">
              <button
                id={btnId}
                type="button"
                aria-expanded={expanded}
                aria-controls={panelId}
                onClick={() => setOpen(expanded ? null : i)}
                className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-[15px] font-medium text-ink hover:bg-[#fbfbfc]"
              >
                {item.q}
                <ChevronDown
                  className={cn("size-4 shrink-0 text-muted transition-transform duration-150", expanded && "rotate-180")}
                  aria-hidden
                />
              </button>
            </H>
            <div
              id={panelId}
              role="region"
              aria-labelledby={btnId}
              hidden={!expanded}
              className="px-5 pb-5 text-[14.5px] leading-relaxed text-muted [&_a]:text-accent [&_a]:underline [&_a]:underline-offset-2"
            >
              {item.a}
            </div>
          </div>
        );
      })}
    </div>
  );
}
