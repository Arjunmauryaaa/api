import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Building2, FolderKanban, Radar, Users } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { PageHero } from "@/components/marketing/page-hero";
import { CtaBand } from "@/components/marketing/cta-band";
import { Band } from "@/components/marketing/section";
import { Reveal } from "@/components/marketing/reveal";
import { SOLUTIONS } from "@/components/marketing/nav-data";
import { pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Solutions for agencies, freelancers, SaaS teams, project managers and BAs",
  description: `How ${SITE.name} fits software agencies, freelance developers, SaaS teams, and the project managers and business analysts who answer to clients: multi-client API monitoring, plain-English failure explanations and reliability reports.`,
  path: "/solutions",
});

const POINTS: Record<string, string[]> = {
  "/solutions/software-agencies": ["Every client in one workspace", "Monthly reliability reports", "Shared team alerts"],
  "/solutions/freelancers": ["Set up in minutes", "Quiet, meaningful alerts", "Free plan to start"],
  "/solutions/saas-startups": ["Contract change detection", "Monitor your providers", "Signed webhooks to chat"],
  "/solutions/project-managers": ["Plain-English status", "Whose side is it?", "One-step client reports"],
};

const ROWS: { need: string; values: [string, string, string, string] }[] = [
  { need: "Typical number of APIs", values: ["Many, across clients", "A handful, across clients", "Your own plus providers", "Whatever your clients run"] },
  { need: "Main question", values: ["Which client needs attention?", "Did anything break overnight?", "Did a deploy or provider break us?", "What broke, and whose job is it?"] },
  { need: "Most useful features", values: ["Client grouping, reports", "Quiet alerts, quick setup", "Contract changes, webhooks", "Simple view, client reports"] },
  { need: "Usual starting plan", values: ["Agency", "Developer", "Developer", "Agency (shared with your developers)"] },
];

const MODEL = [
  { Icon: Building2, label: "Client", desc: "A company you work for, or a provider you depend on" },
  { Icon: FolderKanban, label: "Project", desc: "An app, API or environment" },
  { Icon: Radar, label: "Monitor", desc: "A scheduled check with assertions" },
  { Icon: Users, label: "Team", desc: "Everyone who shares the workspace" },
];

export default function SolutionsPage() {
  return (
    <>
      <PageHero
        size="lg"
        eyebrow="Solutions"
        title="Built for everyone who answers for a client’s APIs."
        lead={`${SITE.name} is designed around clients and their apps, which suits agencies and freelancers, works just as well for a SaaS team watching its own API and providers, and explains everything in plain English for the project managers and BAs in between.`}
        actions={
          <>
            <ButtonLink href="/signup" size="lg">
              Start for free
            </ButtonLink>
            <ButtonLink href="/features" size="lg" variant="secondary">
              See all features
            </ButtonLink>
          </>
        }
      />

      <Band tone="surface" labelledBy="personas">
        <h2 id="personas" className="sr-only">
          Choose your situation
        </h2>
        <ul className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {SOLUTIONS.map(({ href, label, desc, Icon }, i) => (
            <Reveal as="li" key={href} delay={i * 0.04}>
              <Link
                href={href}
                className="group flex h-full flex-col rounded-[12px] border border-line bg-bg p-6 transition duration-150 hover:-translate-y-0.5 hover:border-line-strong hover:bg-surface hover:shadow-[0_16px_32px_-24px_rgb(23_26_34/0.35)] motion-reduce:transform-none"
              >
                <span className="grid size-10 place-items-center rounded-[10px] border border-[#d9e0f7] bg-accent-soft text-accent">
                  <Icon className="size-5" aria-hidden />
                </span>
                <span className="mt-5 text-[18px] font-semibold text-ink">{label}</span>
                <span className="mt-1.5 text-[14px] leading-relaxed text-muted">{desc}</span>
                <ul className="mt-4 flex flex-1 flex-col gap-1.5 border-t border-line pt-4 text-[13.5px] text-ink">
                  {POINTS[href].map((p) => (
                    <li key={p} className="flex items-center gap-2">
                      <span className="size-1.5 rounded-full bg-teal" aria-hidden />
                      {p}
                    </li>
                  ))}
                </ul>
                <span className="mt-5 inline-flex items-center gap-1 text-[14px] font-medium text-accent">
                  Learn more <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </span>
              </Link>
            </Reveal>
          ))}
        </ul>
      </Band>

      <Band labelledBy="model">
        <p className="text-[13px] font-medium text-accent">One model for everyone</p>
        <h2 id="model" className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink">
          The same four building blocks, arranged your way.
        </h2>
        <ol className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {MODEL.map(({ Icon, label, desc }, i) => (
            <li key={label} className="rounded-[10px] border border-line bg-surface p-5">
              <span className="font-mono text-[11.5px] text-muted">{String(i + 1).padStart(2, "0")}</span>
              <Icon className="mt-2 size-5 text-accent" aria-hidden />
              <p className="mt-2 text-[15px] font-semibold text-ink">{label}</p>
              <p className="mt-0.5 text-[13px] leading-snug text-muted">{desc}</p>
            </li>
          ))}
        </ol>
      </Band>

      <Band tone="surface" labelledBy="compare">
        <p className="text-[13px] font-medium text-accent">At a glance</p>
        <h2 id="compare" className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink">
          Which one sounds like you?
        </h2>
        <div className="mt-8 overflow-x-auto rounded-[12px] border border-line bg-surface">
          <table className="w-full min-w-[820px] text-left text-[14px]">
            <thead className="border-b border-line bg-[#fbfbfc]">
              <tr>
                <th scope="col" className="px-5 py-3.5 text-[13px] font-medium text-muted">
                  <span className="sr-only">Question</span>
                </th>
                {SOLUTIONS.map((s) => (
                  <th key={s.href} scope="col" className="px-5 py-3.5">
                    <Link href={s.href} className="inline-flex items-center gap-1.5 font-semibold text-ink hover:text-accent">
                      <s.Icon className="size-4 text-accent" aria-hidden />
                      {s.label}
                    </Link>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {ROWS.map((r) => (
                <tr key={r.need}>
                  <th scope="row" className="px-5 py-3.5 font-medium text-ink">
                    {r.need}
                  </th>
                  {r.values.map((v, i) => (
                    <td key={i} className="px-5 py-3.5 text-muted">
                      {v}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Band>

      <Band labelledBy="compare-tools">
        <div className="flex flex-col items-start justify-between gap-4 rounded-[12px] border border-line bg-surface p-6 sm:flex-row sm:items-center">
          <div>
            <h2 id="compare-tools" className="text-[18px] font-semibold text-ink">
              Already using another monitoring tool?
            </h2>
            <p className="mt-1 text-[14px] text-muted">Honest comparisons with UptimeRobot, Better Stack, Checkly and Postman Monitors, including where they are stronger.</p>
          </div>
          <ButtonLink href="/compare" variant="secondary">
            Compare tools <ArrowRight className="size-4" aria-hidden />
          </ButtonLink>
        </div>
      </Band>

      <CtaBand secondary={{ href: "/pricing", label: "View pricing" }} />
    </>
  );
}
