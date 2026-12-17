import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { ArrowLeft, ArrowRight, BookOpen, CalendarDays, Clock, ListChecks } from "lucide-react";
import { Container } from "@/components/marketing/container";
import { CtaBand } from "@/components/marketing/cta-band";
import { JsonLd } from "@/components/marketing/json-ld";
import { PageHero } from "@/components/marketing/page-hero";
import { Prose } from "@/components/marketing/prose";
import { MobileToc } from "@/components/marketing/docs/mobile-toc";
import { TocNav } from "@/components/marketing/docs/toc";
import { GUIDE_CONTENT } from "@/components/marketing/guides";
import { PrivacyLabel } from "@/components/tools/tool-page";
import { GUIDES, getGuide } from "@/lib/guides";
import { getTool } from "@/lib/tools/registry";
import { absUrl, pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

export const dynamicParams = false;

export function generateStaticParams() {
  return GUIDES.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const guide = getGuide(slug);
  if (!guide) return {};
  const meta = pageMetadata({
    title: guide.title,
    description: guide.description,
    path: `/resources/guides/${guide.slug}`,
    ogType: "article",
  });
  return {
    ...meta,
    openGraph: { ...meta.openGraph, type: "article", publishedTime: guide.published, modifiedTime: guide.updated },
  };
}

function formatDate(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

export default async function GuidePage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const guide = getGuide(slug);
  if (!guide) notFound();
  const { Body, toc, tools } = GUIDE_CONTENT[guide.slug];
  const idx = GUIDES.findIndex((g) => g.slug === guide.slug);
  const prev = idx > 0 ? GUIDES[idx - 1] : undefined;
  const next = idx < GUIDES.length - 1 ? GUIDES[idx + 1] : undefined;
  const url = absUrl(`/resources/guides/${guide.slug}`);

  return (
    <div className="bg-bg">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "TechArticle",
          headline: guide.title,
          description: guide.description,
          datePublished: guide.published,
          dateModified: guide.updated,
          author: { "@type": "Organization", name: SITE.name, url: absUrl("/") },
          publisher: { "@type": "Organization", name: SITE.name, url: absUrl("/") },
          mainEntityOfPage: { "@type": "WebPage", "@id": url },
          url,
        }}
      />
      <PageHero
        breadcrumb={[
          { label: "Home", href: "/" },
          { label: "Resources", href: "/resources" },
          { label: guide.title, href: `/resources/guides/${guide.slug}` },
        ]}
        eyebrow={
          <>
            <BookOpen className="size-3.5" aria-hidden /> {guide.topic} guide
          </>
        }
        title={guide.title}
        lead={guide.description}
        meta={
          <>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="size-3.5" aria-hidden /> {guide.readMinutes} min read
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="size-3.5" aria-hidden /> Updated{" "}
              <time dateTime={guide.updated}>{formatDate(guide.updated)}</time>
            </span>
            <span>
              Published <time dateTime={guide.published}>{formatDate(guide.published)}</time>
            </span>
          </>
        }
        visual={
          <div className="hidden rounded-[12px] border border-line bg-surface p-5 shadow-[0_1px_2px_rgb(23_26_34/0.04),0_24px_48px_-28px_rgb(23_26_34/0.25)] lg:block">
            <p className="flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.06em] text-muted">
              <ListChecks className="size-3.5" aria-hidden /> In this guide
            </p>
            <ol className="mt-3 flex flex-col gap-1">
              {toc.map((t, i) => (
                <li key={t.id}>
                  <a href={`#${t.id}`} className="flex gap-3 rounded-[8px] px-2 py-1.5 text-[14px] text-ink hover:bg-bg">
                    <span className="w-5 shrink-0 text-right font-mono text-[12px] leading-[21px] text-muted">{i + 1}</span>
                    {t.label}
                  </a>
                </li>
              ))}
            </ol>
          </div>
        }
      />

      <Container className="py-10 sm:py-14">
        <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_240px] xl:gap-16">
          <article className="min-w-0">
            <MobileToc items={toc} />
            <Prose measure className="mt-8 lg:mt-0">
              <Body />
            </Prose>

            <section aria-labelledby="try-tools" className="mt-16 max-w-[68ch] border-t border-line pt-10">
              <h2 id="try-tools" className="text-[20px] font-semibold tracking-tight text-ink">
                Try it with the free tools
              </h2>
              <p className="mt-1 text-[14px] text-muted">No account needed; use them alongside this guide.</p>
              <ul className="mt-5 grid gap-3 sm:grid-cols-3">
                {tools.map((s) => {
                  const t = getTool(s);
                  return (
                    <li key={s}>
                      <Link
                        href={`/tools/${s}`}
                        className="group flex h-full flex-col rounded-[10px] border border-line bg-surface p-4 transition-[border-color,transform,box-shadow] duration-150 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_8px_20px_-12px_rgb(23_26_34/0.25)] motion-reduce:hover:translate-y-0"
                      >
                        <span className="flex items-center justify-between gap-2 text-[14.5px] font-semibold text-ink">
                          {t.name}
                          <ArrowRight className="size-3.5 shrink-0 text-muted group-hover:text-ink" aria-hidden />
                        </span>
                        <span className="mt-1 flex-1 text-[13px] leading-snug text-muted">{t.summary}</span>
                        <PrivacyLabel privacy={t.privacy} className="mt-3 self-start" />
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </section>

            <nav aria-label="More guides" className="mt-10 grid max-w-[68ch] gap-3 sm:grid-cols-2">
              {prev ? (
                <Link
                  href={`/resources/guides/${prev.slug}`}
                  className="group flex flex-col rounded-[10px] border border-line bg-surface p-4 transition-colors hover:border-line-strong"
                >
                  <span className="inline-flex items-center gap-1 text-[12px] text-muted">
                    <ArrowLeft className="size-3.5" aria-hidden /> Previous guide
                  </span>
                  <span className="mt-1 text-[15px] font-medium leading-snug text-ink group-hover:text-accent">{prev.title}</span>
                </Link>
              ) : (
                <Link
                  href="/resources"
                  className="group flex flex-col rounded-[10px] border border-line bg-surface p-4 transition-colors hover:border-line-strong"
                >
                  <span className="inline-flex items-center gap-1 text-[12px] text-muted">
                    <ArrowLeft className="size-3.5" aria-hidden /> Back to
                  </span>
                  <span className="mt-1 text-[15px] font-medium leading-snug text-ink group-hover:text-accent">All resources</span>
                </Link>
              )}
              {next ? (
                <Link
                  href={`/resources/guides/${next.slug}`}
                  className="group flex flex-col rounded-[10px] border border-line bg-surface p-4 text-right transition-colors hover:border-line-strong"
                >
                  <span className="inline-flex items-center justify-end gap-1 text-[12px] text-muted">
                    Next guide <ArrowRight className="size-3.5" aria-hidden />
                  </span>
                  <span className="mt-1 text-[15px] font-medium leading-snug text-ink group-hover:text-accent">{next.title}</span>
                </Link>
              ) : (
                <Link
                  href="/docs"
                  className="group flex flex-col rounded-[10px] border border-line bg-surface p-4 text-right transition-colors hover:border-line-strong"
                >
                  <span className="inline-flex items-center justify-end gap-1 text-[12px] text-muted">
                    Next <ArrowRight className="size-3.5" aria-hidden />
                  </span>
                  <span className="mt-1 text-[15px] font-medium leading-snug text-ink group-hover:text-accent">Getting started docs</span>
                </Link>
              )}
            </nav>
          </article>

          <aside className="hidden lg:block">
            <div className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto pb-6">
              <TocNav
                items={toc}
                footer={
                  <div className="rounded-[10px] border border-line bg-surface p-4">
                    <p className="text-[13px] font-semibold text-ink">Automate these checks</p>
                    <p className="mt-1 text-[12.5px] leading-relaxed text-muted">
                      Run status, latency and schema assertions on a schedule for every client API.
                    </p>
                    <Link href="/signup" className="mt-2 inline-flex items-center gap-1 text-[13px] font-medium text-accent hover:text-accent-hover">
                      Start for free <ArrowRight className="size-3.5" aria-hidden />
                    </Link>
                  </div>
                }
              />
            </div>
          </aside>
        </div>
      </Container>

      <CtaBand
        title="Run these checks on a schedule."
        body="Monitor every client API from one workspace, with status, latency and schema assertions."
        secondary={{ href: "/resources", label: "More guides" }}
      />
    </div>
  );
}
