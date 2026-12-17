import Link from "next/link";
import {
  Activity,
  ArrowRight,
  BookOpen,
  Clock,
  FileJson,
  GitCompare,
  Gauge,
  Library,
  type LucideIcon,
  Webhook,
} from "lucide-react";
import { Container } from "@/components/marketing/container";
import { CtaBand } from "@/components/marketing/cta-band";
import { PageHero } from "@/components/marketing/page-hero";
import { Reveal } from "@/components/marketing/reveal";
import { IconTile } from "@/components/marketing/section";
import { PrivacyLabel } from "@/components/tools/tool-page";
import { GUIDES, type GuideSlug } from "@/lib/guides";
import { TOOLS } from "@/lib/tools/registry";
import { pageMetadata } from "@/lib/seo";

export const metadata = pageMetadata({
  title: "Resources: API Monitoring Guides and Documentation",
  description:
    "Practical guides on REST API monitoring, JSON response validation, breaking API changes and HTTP 429 rate limits, plus product documentation and free developer tools.",
  path: "/resources",
});

const GUIDE_ICON: Record<GuideSlug, LucideIcon> = {
  "how-to-monitor-a-rest-api": Activity,
  "how-to-validate-json-api-responses": FileJson,
  "how-to-detect-breaking-api-changes": GitCompare,
  "what-is-http-429-error": Gauge,
};

const featuredTools = TOOLS.filter((t) =>
  ["json-formatter", "json-diff", "api-response-validator", "http-status-code-lookup"].includes(t.slug),
);

const cardHover =
  "transition-[border-color,transform,box-shadow] duration-150 hover:-translate-y-0.5 hover:border-line-strong hover:shadow-[0_10px_24px_-14px_rgb(23_26_34/0.28)] motion-reduce:hover:translate-y-0";

function fmt(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

export default function ResourcesPage() {
  const [featured, ...rest] = GUIDES;
  const FeaturedIcon = GUIDE_ICON[featured.slug];

  return (
    <>
      <PageHero
        eyebrow={
          <>
            <Library className="size-3.5" aria-hidden /> Resources
          </>
        }
        title="Guides for keeping APIs reliable"
        lead="Practical, vendor-neutral articles on monitoring, validation and API contracts, with code you can copy. Plus documentation for getting started."
        meta={
          <>
            <span>{GUIDES.length} in-depth guides</span>
            <span aria-hidden>·</span>
            <span>Getting-started documentation</span>
            <span aria-hidden>·</span>
            <span>{TOOLS.length} free tools</span>
          </>
        }
      />

      <Container className="py-12 sm:py-16">
        <section aria-labelledby="guides">
          <h2 id="guides" className="text-[22px] font-semibold tracking-tight text-ink sm:text-2xl">
            Guides
          </h2>

          <Reveal className="mt-6">
            <Link
              href={`/resources/guides/${featured.slug}`}
              className={`group grid overflow-hidden rounded-[12px] border border-line bg-surface md:grid-cols-[1.2fr_1fr] ${cardHover}`}
            >
              <div className="flex flex-col p-6 sm:p-8">
                <span className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted">
                  <span className="rounded-full bg-accent px-2 py-0.5 font-medium text-white">Featured</span>
                  <span className="rounded-full border border-line bg-bg px-2 py-0.5 font-medium text-ink">{featured.topic}</span>
                  <span className="inline-flex items-center gap-1">
                    <Clock className="size-3.5" aria-hidden /> {featured.readMinutes} min read
                  </span>
                </span>
                <span className="mt-4 text-[24px] font-semibold leading-tight tracking-tight text-ink group-hover:text-accent sm:text-[26px]">
                  {featured.title}
                </span>
                <span className="mt-3 flex-1 text-[15px] leading-relaxed text-muted">{featured.description}</span>
                <span className="mt-6 inline-flex items-center gap-1 text-[14px] font-medium text-accent">
                  Read the guide <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </span>
              </div>
              <div aria-hidden className="relative hidden border-l border-line bg-bg p-6 md:block">
                <div className="flex items-center gap-2 text-[12px] font-medium text-muted">
                  <FeaturedIcon className="size-4 text-accent" /> Checklist from the guide
                </div>
                <ul className="mt-4 flex flex-col gap-2">
                  {["Availability and status code", "Latency budget", "Response body assertions", "Consecutive-failure threshold", "Client reporting"].map(
                    (item, i) => (
                      <li key={item} className="flex items-center gap-3 rounded-[8px] border border-line bg-surface px-3 py-2 text-[13px] text-ink">
                        <span className="grid size-5 place-items-center rounded-full bg-accent-soft font-mono text-[11px] text-accent">{i + 1}</span>
                        {item}
                      </li>
                    ),
                  )}
                </ul>
              </div>
            </Link>
          </Reveal>

          <ul className="mt-4 grid gap-4 md:grid-cols-3">
            {rest.map((g, i) => {
              const Icon = GUIDE_ICON[g.slug];
              return (
                <Reveal as="li" key={g.slug} delay={i * 0.04}>
                  <Link
                    href={`/resources/guides/${g.slug}`}
                    className={`group flex h-full flex-col rounded-[12px] border border-line bg-surface p-5 ${cardHover}`}
                  >
                    <span className="flex items-center justify-between">
                      <IconTile>
                        <Icon className="size-4" aria-hidden />
                      </IconTile>
                      <span className="rounded-full border border-line bg-bg px-2 py-0.5 text-[12px] font-medium text-ink">{g.topic}</span>
                    </span>
                    <span className="mt-4 text-[17px] font-semibold leading-snug text-ink group-hover:text-accent">{g.title}</span>
                    <span className="mt-2 flex-1 text-[14px] leading-relaxed text-muted">{g.description}</span>
                    <span className="mt-4 flex items-center justify-between text-[12.5px] text-muted">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="size-3.5" aria-hidden /> {g.readMinutes} min · Updated {fmt(g.updated)}
                      </span>
                      <ArrowRight className="size-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden />
                    </span>
                  </Link>
                </Reveal>
              );
            })}
          </ul>
        </section>

        <section aria-labelledby="docs" className="mt-16">
          <h2 id="docs" className="text-[22px] font-semibold tracking-tight text-ink sm:text-2xl">
            Documentation
          </h2>
          <Link
            href="/docs"
            className={`group mt-6 grid gap-6 rounded-[12px] border border-line bg-surface p-6 sm:p-8 md:grid-cols-[1fr_1.1fr] md:items-center ${cardHover}`}
          >
            <span>
              <IconTile tone="teal">
                <BookOpen className="size-4" aria-hidden />
              </IconTile>
              <span className="mt-4 block text-[19px] font-semibold text-ink group-hover:text-accent">Getting started</span>
              <span className="mt-1.5 block text-[14.5px] leading-relaxed text-muted">
                Set up a workspace, add clients and projects, create monitors with assertions, receive incident alerts,
                share reports and verify signed webhooks.
              </span>
              <span className="mt-4 inline-flex items-center gap-1 text-[14px] font-medium text-accent">
                Open the docs <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
              </span>
            </span>
            <span aria-hidden className="grid grid-cols-3 gap-2 text-[12.5px]">
              {["Workspace", "Clients", "Projects", "Monitors", "Assertions", "Incidents", "Notifications", "Reports", "Webhooks"].map((s, i) => (
                <span key={s} className="flex items-center gap-2 rounded-[8px] border border-line bg-bg px-2.5 py-2 text-ink">
                  <span className="font-mono text-[11px] text-muted">{i + 1}</span>
                  {s === "Webhooks" ? (
                    <span className="inline-flex items-center gap-1">
                      <Webhook className="size-3 text-accent" /> {s}
                    </span>
                  ) : (
                    s
                  )}
                </span>
              ))}
            </span>
          </Link>
        </section>

        <section aria-labelledby="free-tools" className="mt-16">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h2 id="free-tools" className="text-[22px] font-semibold tracking-tight text-ink sm:text-2xl">
                Free tools
              </h2>
              <p className="mt-1.5 text-[15px] text-muted">No signup. Most tools run entirely in your browser.</p>
            </div>
            <Link href="/tools" className="inline-flex items-center gap-1 text-[14px] font-medium text-accent hover:text-accent-hover">
              All free tools <ArrowRight className="size-3.5" aria-hidden />
            </Link>
          </div>
          <ul className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {featuredTools.map((t) => (
              <li key={t.slug}>
                <Link href={`/tools/${t.slug}`} className={`group flex h-full flex-col rounded-[10px] border border-line bg-surface p-4 ${cardHover}`}>
                  <span className="flex items-center justify-between text-[14.5px] font-semibold text-ink">
                    {t.name}
                    <ArrowRight className="size-3.5 text-muted group-hover:text-ink" aria-hidden />
                  </span>
                  <span className="mt-1 flex-1 text-[13px] leading-snug text-muted">{t.summary}</span>
                  <PrivacyLabel privacy={t.privacy} className="mt-3 self-start" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </Container>

      <CtaBand
        title="Turn what you learn into scheduled checks."
        body="Create a free workspace and monitor your first client API in minutes."
        secondary={{ href: "/docs", label: "Read the docs" }}
      />
    </>
  );
}
