import { ChevronDown, ListTree } from "lucide-react";
import type { TocEntry } from "./toc";

/** Collapsible table of contents for small screens. Native <details>: works without JavaScript. */
export function MobileToc({ items, title = "On this page" }: { items: TocEntry[]; title?: string }) {
  return (
    <details className="group rounded-[10px] border border-line bg-surface lg:hidden">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-2 px-4 py-3 text-[14px] font-medium text-ink [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-2">
          <ListTree className="size-4 text-muted" aria-hidden />
          {title}
          <span className="font-mono text-[12px] font-normal text-muted">{items.length}</span>
        </span>
        <ChevronDown className="size-4 text-muted transition-transform duration-150 group-open:rotate-180" aria-hidden />
      </summary>
      <ol className="border-t border-line px-2 py-2">
        {items.map((t) => (
          <li key={t.id}>
            <a href={`#${t.id}`} className="flex items-start gap-2 rounded-[8px] px-2 py-2 text-[14px] text-muted hover:bg-bg hover:text-ink">
              {t.step !== undefined && (
                <span className="mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full border border-line-strong font-mono text-[10.5px]">
                  {t.step}
                </span>
              )}
              {t.label}
            </a>
          </li>
        ))}
      </ol>
    </details>
  );
}
