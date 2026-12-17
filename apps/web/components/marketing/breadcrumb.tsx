import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { absUrl } from "@/lib/seo";
import { JsonLd } from "./json-ld";

export type Crumb = { label: string; href: string };

/** Visible breadcrumb plus BreadcrumbList JSON-LD. The last crumb is the current page. */
export function Breadcrumb({ items, jsonLd = true }: { items: Crumb[]; jsonLd?: boolean }) {
  return (
    <>
      <nav aria-label="Breadcrumb">
        <ol className="flex flex-wrap items-center gap-1 text-[13px] text-muted">
          {items.map((c, i) => {
            const last = i === items.length - 1;
            return (
              <li key={c.href} className="flex items-center gap-1">
                {last ? (
                  <span aria-current="page" className="text-ink">
                    {c.label}
                  </span>
                ) : (
                  <>
                    <Link href={c.href} className="rounded hover:text-ink hover:underline underline-offset-2">
                      {c.label}
                    </Link>
                    <ChevronRight className="size-3.5 text-line-strong" aria-hidden />
                  </>
                )}
              </li>
            );
          })}
        </ol>
      </nav>
      {jsonLd && (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "BreadcrumbList",
            itemListElement: items.map((c, i) => ({
              "@type": "ListItem",
              position: i + 1,
              name: c.label,
              item: absUrl(c.href),
            })),
          }}
        />
      )}
    </>
  );
}
