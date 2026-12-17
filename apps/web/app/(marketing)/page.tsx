import Link from "next/link";
import type { Metadata } from "next";
import {
  ArrowRight,
  FileJson,
  FileText,
  GitCompare,
  Layers,
  ShieldCheck,
  Timer,
} from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Container, SectionHeading } from "@/components/marketing/container";
import { HomeHero } from "@/components/marketing/hero/home-hero";
import { FEATURE_BLOCKS } from "@/components/marketing/feature-previews";
import { Reveal } from "@/components/marketing/reveal";
import { FlowDiagram } from "@/components/marketing/motion/flow-diagram";
import { Faq } from "@/components/marketing/faq";
import { JsonLd } from "@/components/marketing/json-ld";
import { PricingSection } from "@/components/marketing/pricing-section";
import { PrivacyLabel } from "@/components/tools/tool-page";
import { getPlans } from "@/lib/plans";
import { getTool, TOOLS, type ToolSlug } from "@/lib/tools/registry";
import { absUrl, pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";
import { HOME_FAQ } from "@/components/marketing/home-faq";

export const metadata: Metadata = pageMetadata({
  title: `${SITE.name}: API uptime monitoring and response validation for agencies`,
  description:
    "Monitor API uptime, validate responses and detect breaking changes across all your client projects from one place. Free plan and free developer tools.",
  path: "/",
  absoluteTitle: true,
});

const PROBLEMS = [
  {
    Icon: Layers,
    title: "Every client has its own setup",
    body: "One client uses an uptime pinger, another has nothing, a third relies on you noticing. There is no single place to see which API needs attention.",
  },
  {
    Icon: FileJson,
    title: "A 200 response can still be broken",
    body: "Basic uptime checks pass while a field disappears or a number arrives as a string, and the mobile app or integration downstream fails anyway.",
  },
  {
    Icon: FileText,
    title: "Reliability is hard to show",
    body: "When a client asks how their API did last month, the answer is spread across logs, chat threads and screenshots instead of one clear report.",
  },
];


const STEPS = [
  { t: "Create a free workspace", d: "Sign up with an email address. No card is needed for the free plan." },
  { t: "Add a client and a project", d: "Group monitors the way you already group your work, by client and by project." },
  { t: "Add a monitor", d: "Enter the endpoint URL, method, headers and check interval. Credentials are encrypted at rest." },
  { t: "Add assertions", d: "Expect a status code, a latency budget, JSON path values or a whole JSON Schema." },
  { t: "Choose who is notified", d: "Send incident alerts to email addresses or to a signed webhook endpoint." },
  { t: "Share a report", d: "Send each client a read-only reliability report for the period you choose." },
];

const HOME_TOOLS: ToolSlug[] = ["json-formatter", "json-diff", "json-schema-generator", "api-response-validator"];

export default async function HomePage() {
  const plans = await getPlans();
  const free = plans?.find((p) => p.code === "free");

  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "SoftwareApplication",
          name: SITE.name,
          applicationCategory: "DeveloperApplication",
          operatingSystem: "Web",
          url: absUrl("/"),
          description: SITE.description,
          ...(free ? { offers: { "@type": "Offer", price: String(free.price_monthly), priceCurrency: "INR" } } : {}),
        }}
      />
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "FAQPage",
          mainEntity: HOME_FAQ.map((f) => ({
            "@type": "Question",
            name: f.q,
            acceptedAnswer: { "@type": "Answer", text: f.a },
          })),
        }}
      />

      <HomeHero />

      {/* Problem */}
      <section aria-labelledby="problem" className="border-b border-line bg-surface">
        <Container className="py-16 sm:py-20">
          <Reveal>
            <SectionHeading
              id="problem"
              eyebrow="The problem"
              title="Monitoring every client separately becomes difficult."
              lead="Agencies and freelancers often maintain a dozen APIs for different clients. The tooling rarely keeps up with that."
            />
          </Reveal>
          <ul className="mt-10 grid gap-4 md:grid-cols-3">
            {PROBLEMS.map(({ Icon, title, body }, i) => (
              <Reveal as="li" key={title} delay={i * 0.04} className="rounded-[10px] border border-line bg-bg p-5">
                <Icon className="size-5 text-muted" aria-hidden />
                <h3 className="mt-3 text-[16px] font-semibold text-ink">{title}</h3>
                <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{body}</p>
              </Reveal>
            ))}
          </ul>
        </Container>
      </section>

      {/* Workflow */}
      <section aria-labelledby="workflow" className="border-b border-line">
        <Container className="py-16 sm:py-20">
          <Reveal>
            <SectionHeading
              id="workflow"
              eyebrow="How it fits together"
              title="One model for all your client work."
              lead="Everything hangs off the client, so alerts, history and reports stay separated without extra workspaces."
            />
          </Reveal>
          <FlowDiagram className="mt-12" />
        </Container>
      </section>

      {/* Features */}
      <section aria-labelledby="features" className="border-b border-line bg-surface">
        <Container className="py-16 sm:py-20">
          <Reveal>
            <SectionHeading
              id="features"
              eyebrow="Features"
              title="What you get in every workspace."
              lead="Built around the questions clients actually ask: is it up, is it correct, did anything change, and how did last month go?"
            />
          </Reveal>
          <ul className="mt-10 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {FEATURE_BLOCKS.map(({ id, title, body, Preview }, i) => (
              <Reveal as="li" key={id} delay={(i % 3) * 0.04} className="flex flex-col rounded-[12px] border border-line bg-bg p-5">
                <h3 className="text-[16px] font-semibold text-ink">{title}</h3>
                <p className="mt-1.5 flex-1 text-[14px] leading-relaxed text-muted">{body}</p>
                <div className="mt-4">
                  <Preview />
                </div>
              </Reveal>
            ))}
          </ul>
          <div className="mt-8">
            <Link href="/features" className="inline-flex items-center gap-1 text-[14px] font-medium text-accent hover:text-accent-hover">
              See all features <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
        </Container>
      </section>

      {/* How it works */}
      <section aria-labelledby="how" className="border-b border-line">
        <Container className="py-16 sm:py-20">
          <Reveal>
            <SectionHeading id="how" eyebrow="How it works" title="From sign-up to first client report in six steps." />
          </Reveal>
          <ol className="mt-10 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-3">
            {STEPS.map((s, i) => (
              <Reveal as="li" key={s.t} delay={(i % 3) * 0.04} className="flex gap-4">
                <span className="grid size-8 shrink-0 place-items-center rounded-full border border-line-strong bg-surface font-mono text-[13px] font-medium text-ink">
                  {i + 1}
                </span>
                <div>
                  <h3 className="text-[15px] font-semibold text-ink">{s.t}</h3>
                  <p className="mt-1 text-[14px] leading-relaxed text-muted">{s.d}</p>
                </div>
              </Reveal>
            ))}
          </ol>
        </Container>
      </section>

      {/* Free tools */}
      <section aria-labelledby="tools" className="border-b border-line bg-surface">
        <Container className="py-16 sm:py-20">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <Reveal>
              <SectionHeading
                id="tools"
                eyebrow="Free tools"
                title="Debug an API response right now, no account needed."
                lead={`${TOOLS.length} free tools for JSON, HTTP and API work. Most run entirely in your browser.`}
              />
            </Reveal>
            <ButtonLink href="/tools" variant="secondary">
              All free tools
            </ButtonLink>
          </div>
          <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {HOME_TOOLS.map((slug, i) => {
              const t = getTool(slug);
              return (
                <Reveal as="li" key={slug} delay={i * 0.04}>
                  <Link
                    href={`/tools/${slug}`}
                    className="group flex h-full flex-col rounded-[10px] border border-line bg-bg p-4 transition-colors hover:border-line-strong hover:bg-surface"
                  >
                    <span className="flex items-center justify-between">
                      <span className="text-[15px] font-semibold text-ink">{t.name}</span>
                      <ArrowRight className="size-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden />
                    </span>
                    <span className="mt-1.5 flex-1 text-[13.5px] leading-relaxed text-muted">{t.summary}</span>
                    <PrivacyLabel privacy={t.privacy} className="mt-3 self-start" />
                  </Link>
                </Reveal>
              );
            })}
          </ul>
        </Container>
      </section>

      {/* Pricing preview */}
      <section aria-labelledby="pricing" className="border-b border-line">
        <Container className="py-16 sm:py-20">
          <Reveal className="text-center">
            <SectionHeading
              id="pricing"
              eyebrow="Pricing"
              title="Start free. Upgrade when you add clients."
              lead="Plans grow with the number of clients and monitors you look after."
              className="mx-auto"
            />
          </Reveal>
          <div className="mt-10">
            <PricingSection compact plans={plans} />
          </div>
          <p className="mt-6 text-center">
            <Link href="/pricing" className="inline-flex items-center gap-1 text-[14px] font-medium text-accent hover:text-accent-hover">
              Compare plans in detail <ArrowRight className="size-4" aria-hidden />
            </Link>
          </p>
        </Container>
      </section>

      {/* FAQ */}
      <section aria-labelledby="faq" className="border-b border-line bg-surface">
        <Container className="grid gap-10 py-16 sm:py-20 lg:grid-cols-[1fr_2fr]">
          <div>
            <SectionHeading id="faq" eyebrow="FAQ" title="Questions, answered plainly." />
            <p className="mt-3 text-[14px] text-muted">
              Something else? <Link href="/contact" className="text-accent underline underline-offset-2">Contact us</Link> or read the{" "}
              <Link href="/docs" className="text-accent underline underline-offset-2">documentation</Link>.
            </p>
          </div>
          <Faq items={HOME_FAQ} />
        </Container>
      </section>

      {/* Final CTA */}
      <section aria-labelledby="cta">
        <Container className="py-16 sm:py-20">
          <div className="flex flex-col items-start justify-between gap-6 rounded-[12px] bg-side px-6 py-10 sm:px-10 md:flex-row md:items-center">
            <div>
              <h2 id="cta" className="text-[22px] font-semibold tracking-tight text-side-ink sm:text-2xl">
                Put every client API on one screen.
              </h2>
              <p className="mt-2 max-w-xl text-[15px] text-side-muted">
                Create a free workspace, add your first monitor and see results within minutes.
              </p>
              <p className="mt-3 inline-flex items-center gap-1.5 text-[13px] text-side-muted">
                <ShieldCheck className="size-4 text-teal" aria-hidden /> Credentials encrypted at rest
                <Timer className="ml-3 size-4 text-teal" aria-hidden /> No card for the free plan
              </p>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row">
              <ButtonLink href="/signup" size="lg">
                Start for free
              </ButtonLink>
              <ButtonLink href="/features" size="lg" variant="secondary" className="border-transparent">
                <GitCompare className="size-4" aria-hidden /> See features
              </ButtonLink>
            </div>
          </div>
        </Container>
      </section>
    </>
  );
}
