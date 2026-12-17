import { BadgeCheck, Cpu, IndianRupee, Wrench, XCircle, CheckCircle2 } from "lucide-react";
import { PageHero } from "@/components/marketing/page-hero";
import { Band, IconTile } from "@/components/marketing/section";
import { CtaBand } from "@/components/marketing/cta-band";
import { Reveal } from "@/components/marketing/reveal";
import { FlowDiagram } from "@/components/marketing/motion/flow-diagram";
import { Counter } from "@/components/marketing/motion/counter";
import { ButtonLink } from "@/components/ui/button";
import { GUIDES } from "@/lib/guides";
import { TOOLS } from "@/lib/tools/registry";
import { pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

export const metadata = pageMetadata({
  title: "About",
  description: `Why ${SITE.name} exists: a single place for agencies and developers to monitor, validate and report on every client API, built on honest data and simple pricing.`,
  path: "/about",
});

const PRINCIPLES = [
  {
    Icon: BadgeCheck,
    title: "Honest reliability data",
    body: "Numbers say how they were measured. Checks run from one region today, and we say so in the product and in reports instead of implying global coverage.",
  },
  {
    Icon: Cpu,
    title: "Useful without AI",
    body: "Monitoring, validation, diffing and reporting are deterministic. You get exact paths and status codes, not a generated guess about what might have gone wrong.",
  },
  {
    Icon: IndianRupee,
    title: "Simple pricing",
    body: "Plans are based on clear limits such as clients, monitors and check interval. A free plan that is actually usable, no card required to start.",
  },
  {
    Icon: Wrench,
    title: "Free tools that work",
    body: "Our free tools are real utilities, not lead-capture forms. They never hide output behind a signup, and most never send your data anywhere.",
  },
];

const BEFORE = [
  "You learn about an outage from the client.",
  "A provider renames a field and an app breaks silently.",
  "Each project has its own monitoring setup, or none.",
  "“How reliable was our API last month?” has no quick answer.",
];
const AFTER = [
  "An incident opens after repeated failures and your team is notified.",
  "Response validation flags the missing field with its exact path.",
  "Every client's monitors live in one workspace.",
  "A shareable report answers the question with real data.",
];

export default function AboutPage() {
  const browserTools = TOOLS.filter((t) => t.privacy === "browser").length;
  return (
    <>
      <PageHero
        size="lg"
        eyebrow="About"
        title={`Why we built ${SITE.name}`}
        lead="Agencies and independent developers look after many APIs for many clients. Keeping all of them healthy should not take a different tool, login and spreadsheet for each one."
        actions={
          <>
            <ButtonLink href="/signup" size="lg">
              Start for free
            </ButtonLink>
            <ButtonLink href="/contact" size="lg" variant="secondary">
              Talk to us
            </ButtonLink>
          </>
        }
      />

      <Band tone="surface" labelledBy="problem">
        <div className="grid gap-10 lg:grid-cols-[1fr_1.2fr]">
          <div className="max-w-[60ch]">
            <p className="text-[13px] font-medium text-accent">The problem</p>
            <h2 id="problem" className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink">
              Many clients, many APIs, no single view.
            </h2>
            <p className="mt-4 text-[15px] leading-relaxed text-muted">
              If you build software for clients, you rarely maintain just one API. There is the e-commerce backend you
              shipped last year, the partner integration for another client, a handful of third-party services each of
              them depends on, and the project you launched last month. Each has its own hosting, its own credentials,
              and often its own monitoring setup, if it has one at all.
            </p>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">
              {SITE.name} organises monitoring around clients and projects, the way agencies already work. Each monitor
              checks availability, response time and the content of the response, including JSON Schema validation, so
              contract changes are caught along with downtime.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Reveal className="rounded-[12px] border border-line bg-bg p-5">
              <p className="text-[13px] font-semibold text-ink">Without a shared view</p>
              <ul className="mt-3 flex flex-col gap-2.5">
                {BEFORE.map((b) => (
                  <li key={b} className="flex gap-2 text-[14px] leading-snug text-muted">
                    <XCircle className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden />
                    <span>
                      <span className="sr-only">Problem: </span>
                      {b}
                    </span>
                  </li>
                ))}
              </ul>
            </Reveal>
            <Reveal delay={0.06} className="rounded-[12px] border border-[#cde8dc] bg-ok-soft/60 p-5">
              <p className="text-[13px] font-semibold text-ink">With {SITE.name}</p>
              <ul className="mt-3 flex flex-col gap-2.5">
                {AFTER.map((a) => (
                  <li key={a} className="flex gap-2 text-[14px] leading-snug text-ink">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden />
                    <span>
                      <span className="sr-only">Solved: </span>
                      {a}
                    </span>
                  </li>
                ))}
              </ul>
            </Reveal>
          </div>
        </div>
      </Band>

      <Band labelledBy="model">
        <p className="text-[13px] font-medium text-accent">Our approach</p>
        <h2 id="model" className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink">
          One model, from the client down to the report.
        </h2>
        <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted">
          Requests flow from scheduled monitors through validation. Failures become incidents, and everything rolls up
          into a report your client can read.
        </p>
        <FlowDiagram className="mt-12" />
      </Band>

      <Band tone="surface" labelledBy="principles">
        <p className="text-[13px] font-medium text-accent">Principles</p>
        <h2 id="principles" className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink">
          What we believe
        </h2>
        <ul className="mt-8 grid gap-4 sm:grid-cols-2">
          {PRINCIPLES.map(({ Icon, title, body }, i) => (
            <Reveal
              as="li"
              key={title}
              delay={(i % 2) * 0.05}
              className="flex gap-4 rounded-[12px] border border-line bg-bg p-5 transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_28px_-18px_rgb(23_26_34/0.3)] motion-reduce:transform-none"
            >
              <IconTile>
                <Icon className="size-4" aria-hidden />
              </IconTile>
              <div>
                <h3 className="text-[15.5px] font-semibold text-ink">{title}</h3>
                <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{body}</p>
              </div>
            </Reveal>
          ))}
        </ul>
      </Band>

      <Band labelledBy="numbers">
        <h2 id="numbers" className="sr-only">
          {SITE.name} in numbers
        </h2>
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-[12px] border border-line bg-line lg:grid-cols-4">
          {[
            { v: TOOLS.length, label: "Free developer tools" },
            { v: browserTools, label: "Tools that never send your data" },
            { v: GUIDES.length, label: "In-depth guides" },
            { v: 0, label: "AI features required" },
          ].map((s) => (
            <div key={s.label} className="bg-surface px-5 py-6">
              <dd className="text-[34px] font-semibold tracking-tight text-ink">
                <Counter value={s.v} />
              </dd>
              <dt className="mt-1 text-[13px] text-muted">{s.label}</dt>
            </div>
          ))}
        </dl>
      </Band>

      <CtaBand
        title="Questions, feedback or a feature you need?"
        body="We read every message and reply personally. Or start with the free plan and see if it fits."
        secondary={{ href: "/contact", label: "Contact us" }}
      />
    </>
  );
}
