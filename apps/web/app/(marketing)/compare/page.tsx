import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, MinusCircle } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { PageHero } from "@/components/marketing/page-hero";
import { Band } from "@/components/marketing/section";
import { CtaBand } from "@/components/marketing/cta-band";
import { Reveal } from "@/components/marketing/reveal";
import { JsonLd } from "@/components/marketing/json-ld";
import { FocusCard, ReviewedNote } from "@/components/marketing/compare-parts";
import { COMPETITORS, US } from "@/lib/compare";
import { absUrl, pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "How we compare: UptimeRobot, Better Stack, Checkly and Postman Monitors",
  description: `An honest comparison of ${SITE.name} with UptimeRobot, Better Stack, Checkly and Postman Monitors: what each focuses on, who each is best for, and where they are stronger than us.`,
  path: "/compare",
});

export default function ComparePage() {
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: `${SITE.name} comparisons`,
          itemListElement: COMPETITORS.map((c, i) => ({ "@type": "ListItem", position: i + 1, name: `${SITE.name} vs ${c.name}`, url: absUrl(`/compare/${c.slug}`) })),
        }}
      />
      <PageHero
        size="lg"
        breadcrumb={[
          { label: "Home", href: "/" },
          { label: "Compare", href: "/compare" },
        ]}
        eyebrow="Honest comparisons"
        title="Good tools exist. Here is where we fit."
        lead={`${SITE.name} is not the right tool for everyone. These pages describe what each product focuses on, who it suits best, and where it is stronger than us, so you can choose quickly.`}
        actions={
          <>
            <ButtonLink href="/signup" size="lg">
              Start for free
            </ButtonLink>
            <ButtonLink href="/features" size="lg" variant="secondary">
              See features
            </ButtonLink>
          </>
        }
      />

      <Band tone="surface" labelledBy="us">
        <div className="grid gap-8 lg:grid-cols-[1fr_1fr]">
          <div>
            <p className="text-[13px] font-medium text-accent">Our focus</p>
            <h2 id="us" className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink">
              What {SITE.name} is for
            </h2>
            <div className="mt-5">
              <FocusCard name={SITE.name} focus={US.focus} bestFor={US.bestFor} highlight />
            </div>
          </div>
          <div>
            <p className="text-[13px] font-medium text-accent">Our limits</p>
            <h2 className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink">Where we are not the best choice</h2>
            <ul className="mt-5 flex flex-col gap-3">
              {US.weaker.map((w) => (
                <li key={w} className="flex items-start gap-2.5 text-[14.5px] leading-relaxed text-ink">
                  <MinusCircle className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
                  {w}
                </li>
              ))}
            </ul>
          </div>
        </div>
      </Band>

      <Band labelledBy="others">
        <p className="text-[13px] font-medium text-accent">Side by side</p>
        <h2 id="others" className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink">
          Four popular tools, in one sentence each
        </h2>
        <ul className="mt-8 grid gap-4 md:grid-cols-2">
          {COMPETITORS.map((c, i) => (
            <Reveal as="li" key={c.slug} delay={(i % 2) * 0.04}>
              <Link
                href={`/compare/${c.slug}`}
                className="group flex h-full flex-col rounded-[12px] border border-line bg-surface p-5 transition duration-150 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_16px_32px_-24px_rgb(23_26_34/0.35)] motion-reduce:transform-none"
              >
                <span className="text-[17px] font-semibold text-ink">
                  {SITE.name} vs {c.name}
                </span>
                <span className="mt-3 text-[12px] font-medium uppercase tracking-wide text-muted">Focus</span>
                <span className="mt-0.5 text-[14px] leading-relaxed text-ink">{c.focus}</span>
                <span className="mt-3 text-[12px] font-medium uppercase tracking-wide text-muted">Best for</span>
                <span className="mt-0.5 flex-1 text-[14px] leading-relaxed text-ink">{c.bestFor}</span>
                <span className="mt-4 inline-flex items-center gap-1 text-[14px] font-medium text-accent">
                  Read the comparison <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </span>
              </Link>
            </Reveal>
          ))}
        </ul>
        <ReviewedNote className="mt-8" />
      </Band>

      <CtaBand title="See if it fits in five minutes." body="Import a Postman collection or paste one API link. The free plan needs no card." secondary={{ href: "/pricing", label: "View pricing" }} />
    </>
  );
}
