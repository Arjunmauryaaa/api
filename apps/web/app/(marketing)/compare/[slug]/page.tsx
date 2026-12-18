import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowRight, Check, Handshake, MinusCircle, Sparkles } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { PageHero } from "@/components/marketing/page-hero";
import { Band } from "@/components/marketing/section";
import { CtaBand } from "@/components/marketing/cta-band";
import { Faq } from "@/components/marketing/faq";
import { JsonLd } from "@/components/marketing/json-ld";
import { FocusCard, ReviewedNote } from "@/components/marketing/compare-parts";
import { COMPETITORS, US, getCompetitor } from "@/lib/compare";
import { absUrl, pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

export const dynamicParams = false;

export function generateStaticParams() {
  return COMPETITORS.map((c) => ({ slug: c.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const { slug } = await params;
  const c = getCompetitor(slug);
  if (!c) return {};
  return pageMetadata({
    title: `${SITE.name} vs ${c.name}: an honest comparison`,
    description: `${c.name} focuses on ${c.focus.charAt(0).toLowerCase()}${c.focus.slice(1, -1)}. ${SITE.name} focuses on API reliability for agencies, with every failure explained in plain English. Where each is stronger, and who each suits.`,
    path: `/compare/${c.slug}`,
  });
}

function ListBlock({ title, items, tone }: { title: string; items: string[]; tone: "them" | "us" }) {
  return (
    <div className="rounded-[12px] border border-line bg-surface p-5">
      <h3 className="text-[16px] font-semibold text-ink">{title}</h3>
      <ul className="mt-3 flex flex-col gap-2.5">
        {items.map((s) => (
          <li key={s} className="flex items-start gap-2.5 text-[14.5px] leading-relaxed text-ink">
            {tone === "them" ? <Check className="mt-1 size-4 shrink-0 text-ok" aria-hidden /> : <Sparkles className="mt-1 size-4 shrink-0 text-accent" aria-hidden />}
            {s}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default async function CompareDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const c = getCompetitor(slug);
  if (!c) notFound();
  const others = COMPETITORS.filter((x) => x.slug !== c.slug);

  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: c.faq.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
        }}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "BreadcrumbList",
          itemListElement: [
            { "@type": "ListItem", position: 1, name: "Home", item: absUrl("/") },
            { "@type": "ListItem", position: 2, name: "Compare", item: absUrl("/compare") },
            { "@type": "ListItem", position: 3, name: `${SITE.name} vs ${c.name}`, item: absUrl(`/compare/${c.slug}`) },
          ],
        }}
      />
      <PageHero
        breadcrumb={[
          { label: "Home", href: "/" },
          { label: "Compare", href: "/compare" },
          { label: c.name, href: `/compare/${c.slug}` },
        ]}
        eyebrow="Honest comparison"
        title={`${SITE.name} vs ${c.name}`}
        lead={`Both are good at different things. ${c.name} focuses on ${c.focus.charAt(0).toLowerCase()}${c.focus.slice(1)} ${SITE.name} focuses on client APIs for agencies, explained in plain English.`}
        actions={
          <>
            <ButtonLink href="/signup" size="lg">
              Try {SITE.name} free
            </ButtonLink>
            <ButtonLink href="/compare" size="lg" variant="secondary">
              All comparisons
            </ButtonLink>
          </>
        }
      />

      <Band tone="surface" labelledBy="glance">
        <h2 id="glance" className="text-[24px] font-semibold tracking-tight text-ink">
          At a glance
        </h2>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <FocusCard name={c.name} focus={c.focus} bestFor={c.bestFor} />
          <FocusCard name={SITE.name} focus={US.focus} bestFor={US.bestFor} highlight />
        </div>
      </Band>

      <Band labelledBy="strengths">
        <h2 id="strengths" className="text-[24px] font-semibold tracking-tight text-ink">
          Where each one is stronger
        </h2>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <ListBlock title={`Where ${c.name} is stronger`} items={c.stronger} tone="them" />
          <ListBlock title={`Where ${SITE.name} is different`} items={c.different} tone="us" />
        </div>
      </Band>

      <Band tone="surface" labelledBy="table">
        <h2 id="table" className="text-[24px] font-semibold tracking-tight text-ink">
          How they approach the same job
        </h2>
        <p className="mt-2 max-w-2xl text-[14.5px] leading-relaxed text-muted">Descriptions, not scores. Check each vendor&apos;s website for exact, current features.</p>
        <div className="mt-6 overflow-x-auto rounded-[12px] border border-line bg-surface">
          <table className="w-full min-w-[620px] text-left text-[14px]">
            <thead className="border-b border-line bg-[#fbfbfc]">
              <tr>
                <th scope="col" className="w-[24%] px-5 py-3.5 text-[13px] font-medium text-muted">
                  <span className="sr-only">Topic</span>
                </th>
                <th scope="col" className="px-5 py-3.5 font-semibold text-ink">
                  {c.name}
                </th>
                <th scope="col" className="px-5 py-3.5 font-semibold text-accent">
                  {SITE.name}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {c.rows.map((r) => (
                <tr key={r.topic}>
                  <th scope="row" className="px-5 py-3.5 font-medium text-ink">
                    {r.topic}
                  </th>
                  <td className="px-5 py-3.5 text-muted">{r.them}</td>
                  <td className="px-5 py-3.5 text-ink">{r.us}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Band>

      <Band labelledBy="choose">
        <h2 id="choose" className="text-[24px] font-semibold tracking-tight text-ink">
          Which should you choose?
        </h2>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <ListBlock title={`Choose ${c.name} if…`} items={c.chooseThem} tone="them" />
          <ListBlock title={`Choose ${SITE.name} if…`} items={c.chooseUs} tone="us" />
        </div>
        <div className="mt-4 flex items-start gap-3 rounded-[12px] border border-line bg-surface p-5">
          <Handshake className="mt-0.5 size-5 shrink-0 text-teal" aria-hidden />
          <p className="text-[14.5px] leading-relaxed text-ink">
            <span className="font-semibold">Can you use both?</span> {c.together}
          </p>
        </div>
        <div className="mt-8">
          <h3 className="text-[16px] font-semibold text-ink">Where {SITE.name} is weaker in general</h3>
          <ul className="mt-3 flex flex-col gap-2">
            {US.weaker.map((w) => (
              <li key={w} className="flex items-start gap-2.5 text-[14px] leading-relaxed text-muted">
                <MinusCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
                {w}
              </li>
            ))}
          </ul>
        </div>
      </Band>

      <Band tone="surface" labelledBy="faq">
        <div className="grid gap-8 lg:grid-cols-[1fr_2fr]">
          <h2 id="faq" className="text-[24px] font-semibold tracking-tight text-ink">
            Questions
          </h2>
          <Faq items={c.faq} />
        </div>
        <ReviewedNote className="mt-8" />
        <nav aria-label="Other comparisons" className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-[14px]">
          <span className="text-muted">Other comparisons:</span>
          {others.map((o) => (
            <Link key={o.slug} href={`/compare/${o.slug}`} className="inline-flex items-center gap-1 font-medium text-accent hover:text-accent-hover">
              vs {o.name} <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          ))}
        </nav>
      </Band>

      <CtaBand title={`Try ${SITE.name} on one client today.`} body="Import a Postman collection or paste one API link. The free plan needs no card." secondary={{ href: "/compare", label: "All comparisons" }} />
    </>
  );
}
