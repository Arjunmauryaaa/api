import Link from "next/link";
import { CalendarDays, CheckCircle2, Mail, Scale } from "lucide-react";
import { SITE } from "@/lib/site";
import { Container } from "../container";
import { PageHero } from "../page-hero";
import { Prose } from "../prose";
import { MobileToc } from "./mobile-toc";
import { TocNav, type TocEntry } from "./toc";

const LEGAL_LINKS = [
  { href: "/privacy", label: "Privacy policy" },
  { href: "/terms", label: "Terms of service" },
  { href: "/cookies", label: "Cookie policy" },
  { href: "/acceptable-use", label: "Acceptable use" },
  { href: "/refund-policy", label: "Refund policy" },
  { href: "/dpa", label: "Data processing (DPA)" },
  { href: "/subprocessors", label: "Subprocessors" },
];

/**
 * Shared layout for legal pages: compact hero with a last-updated badge, sticky TOC,
 * a plain-words summary panel, readable measure and a contact card.
 *
 * LEGAL TEMPLATES: every page using this layout is a starting template written by the product
 * team, NOT reviewed legal text. The owner must have each one reviewed by a lawyer for the
 * jurisdictions they sell into before launch. `reviewNote` records what to check; it is kept
 * in the source only and is deliberately not rendered. See apps/web/README.md → "Legal pages".
 */
export function LegalPage({
  path,
  title,
  lead,
  updated,
  updatedLabel,
  summary,
  toc,
  children,
}: {
  path: string;
  title: string;
  lead: string;
  /** ISO date */
  updated: string;
  updatedLabel: string;
  /** Source-only note for the reviewing lawyer (not rendered). */
  reviewNote?: string;
  /** @deprecated use reviewNote (not rendered either). */
  notice?: string;
  summary: string[];
  toc: TocEntry[];
  children: React.ReactNode;
}) {
  return (
    <div className="bg-bg">
      <PageHero
        size="sm"
        breadcrumb={[
          { label: "Home", href: "/" },
          { label: title, href: path },
        ]}
        eyebrow={
          <>
            <Scale className="size-3.5" aria-hidden /> Legal
          </>
        }
        title={title}
        lead={lead}
        meta={
          <>
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="size-3.5" aria-hidden /> Last updated <time dateTime={updated}>{updatedLabel}</time>
            </span>
          </>
        }
      />

      <Container className="py-10 sm:py-14">
        <div className="grid gap-10 lg:grid-cols-[232px_minmax(0,1fr)] xl:gap-16">
          <aside className="hidden lg:block">
            <div className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto pb-6">
              <TocNav
                items={toc}
                title="Contents"
                label={`${title} contents`}
                footer={
                  <nav aria-label="Legal documents" className="border-t border-line pt-4">
                    <p className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-muted">Legal</p>
                    <ul className="mt-2 flex flex-col gap-1.5 text-[13px]">
                      {LEGAL_LINKS.map((l) => (
                        <li key={l.href}>
                          <Link
                            href={l.href}
                            aria-current={l.href === path ? "page" : undefined}
                            className={l.href === path ? "font-medium text-ink" : "text-muted hover:text-ink"}
                          >
                            {l.label}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </nav>
                }
              />
            </div>
          </aside>

          <article className="min-w-0 max-w-[760px]">
            <MobileToc items={toc} title="Contents" />

            <section
              aria-labelledby="summary"
              className="mt-8 rounded-[12px] border border-line bg-surface p-5 sm:p-6 lg:mt-0"
            >
              <h2 id="summary" className="text-[16px] font-semibold text-ink">
                In plain words
              </h2>
              <ul className="mt-3 flex flex-col gap-2.5">
                {summary.map((s) => (
                  <li key={s} className="flex gap-2.5 text-[14.5px] leading-relaxed text-ink">
                    <CheckCircle2 className="mt-[3px] size-4 shrink-0 text-teal" aria-hidden />
                    <span>{s}</span>
                  </li>
                ))}
              </ul>
            </section>

            <Prose measure className="mt-10">
              {children}
            </Prose>

            <section
              aria-labelledby="questions"
              className="mt-14 flex max-w-[68ch] flex-col gap-4 rounded-[12px] border border-line bg-surface p-5 sm:flex-row sm:items-center sm:justify-between sm:p-6"
            >
              <div className="flex gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-[9px] border border-[#d9e0f7] bg-accent-soft text-accent">
                  <Mail className="size-4" aria-hidden />
                </span>
                <div>
                  <h2 id="questions" className="text-[15px] font-semibold text-ink">
                    Questions about this document?
                  </h2>
                  <p className="mt-0.5 text-[13.5px] text-muted">
                    Email{" "}
                    <a href={`mailto:${SITE.supportEmail}`} className="font-medium text-accent underline underline-offset-2">
                      {SITE.supportEmail}
                    </a>{" "}
                    or use the contact form.
                  </p>
                </div>
              </div>
              <Link
                href="/contact"
                className="inline-flex h-9 shrink-0 items-center justify-center rounded-[8px] border border-line bg-surface px-3.5 text-sm font-medium text-ink hover:border-line-strong"
              >
                Contact us
              </Link>
            </section>
          </article>
        </div>
      </Container>
    </div>
  );
}
