import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight, BookOpen, Globe, Lock, Radar, Sparkles, UserX, Wrench } from "lucide-react";
import { Breadcrumb } from "@/components/marketing/breadcrumb";
import { Container } from "@/components/marketing/container";
import { DotPattern } from "@/components/marketing/page-hero";
import { Prose } from "@/components/marketing/prose";
import { getTool, PRIVACY_LABEL, TOOL_CATEGORIES, type ToolPrivacy, type ToolSlug } from "@/lib/tools/registry";
import { absUrl, pageMetadata } from "@/lib/seo";
import { JsonLd } from "@/components/marketing/json-ld";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { ToolIconTile, toolAccent } from "./tool-icons";

export function toolMetadata(slug: ToolSlug): Metadata {
  const t = getTool(slug);
  return pageMetadata({ title: t.title, description: t.description, path: `/tools/${slug}` });
}

export function PrivacyLabel({ privacy, className }: { privacy: ToolPrivacy; className?: string }) {
  const Icon = privacy === "browser" ? Lock : Globe;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] font-medium",
        privacy === "browser" ? "border-[#cde8dc] bg-ok-soft text-ok" : "border-[#cfdcf1] bg-info-soft text-info",
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {PRIVACY_LABEL[privacy]}
    </span>
  );
}

/** Soft, non-blocking CTA under every tool: the tool stays free; this only offers the next step. */
function MonitorCta() {
  return (
    <aside
      aria-label="Monitor this API"
      className="mt-5 flex flex-col gap-3 rounded-[12px] border border-[#d9e0f7] bg-accent-soft/60 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
    >
      <p className="flex items-start gap-2.5 text-[14px] leading-relaxed text-ink">
        <Radar className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
        <span>
          <span className="font-semibold">Monitor this API 24/7 free.</span>{" "}
          <span className="text-muted">We check it every few minutes and explain any failure in plain English. No card needed.</span>
        </span>
      </p>
      <Link
        href="/signup"
        className="inline-flex shrink-0 items-center gap-1 self-start text-[14px] font-medium text-accent hover:text-accent-hover sm:self-auto"
      >
        Start monitoring <ArrowRight className="size-4" aria-hidden />
      </Link>
    </aside>
  );
}

function SectionTitle({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="scroll-mt-24 text-[21px] font-semibold tracking-tight text-ink">
      {children}
    </h2>
  );
}

/**
 * Shared template for every /tools/<slug> page (server component).
 * Order: hero (breadcrumb, icon, H1, privacy, intro, quick facts), tool workspace, explanation and examples
 * in a readable column with a sticky sidebar (contextual CTA, guide, on-this-page), then related tools.
 */
export function ToolPage({
  slug,
  intro,
  children,
  explanation,
  examples,
  cta,
  after,
}: {
  slug: ToolSlug;
  /** One paragraph, server-rendered. */
  intro: React.ReactNode;
  /** The interactive client tool. */
  children: React.ReactNode;
  /** "How to read the result" section content (server-rendered prose). */
  explanation: React.ReactNode;
  /** Examples section content (server-rendered prose). */
  examples?: React.ReactNode;
  /** Contextual CTA sentence linking to /signup. */
  cta: string;
  /** Extra server-rendered sections (e.g. full reference list). */
  after?: React.ReactNode;
}) {
  const tool = getTool(slug);
  const related = tool.related.map(getTool);
  const categories = tool.categories.map((c) => TOOL_CATEGORIES.find((x) => x.id === c)?.label).filter(Boolean);
  const accent = toolAccent(tool);

  return (
    <div className="bg-bg">
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: tool.name,
          url: absUrl(`/tools/${slug}`),
          description: tool.description,
          applicationCategory: "DeveloperApplication",
          operatingSystem: "Web",
          isAccessibleForFree: true,
          offers: { "@type": "Offer", price: "0", priceCurrency: "INR" },
        }}
      />
      {/* Hero */}
      <header className="relative overflow-hidden border-b border-line bg-bg">
        <DotPattern />
        <Container className="relative pt-6 pb-8 sm:pt-8 sm:pb-10">
          <Breadcrumb
            items={[
              { label: "Home", href: "/" },
              { label: "Free tools", href: "/tools" },
              { label: tool.name, href: `/tools/${slug}` },
            ]}
          />
          <div className="mt-6 flex items-start gap-4">
            <ToolIconTile tool={tool} size="lg" className="hidden bg-surface sm:grid" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <h1 className="text-[28px] font-semibold leading-tight tracking-[-0.02em] text-ink sm:text-[34px]">
                  {tool.name}
                </h1>
                <PrivacyLabel privacy={tool.privacy} />
              </div>
              <div className="mt-2.5 max-w-3xl text-[15px] leading-relaxed text-muted sm:text-[16px]">{intro}</div>
              <ul className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-muted" aria-label="Quick facts">
                <li className="inline-flex items-center gap-1.5">
                  <Wrench className={cn("size-3.5", accent.text)} aria-hidden />
                  {categories.join(" · ")}
                </li>
                <li className="inline-flex items-center gap-1.5">
                  <UserX className="size-3.5 text-muted" aria-hidden />
                  No sign-up
                </li>
                <li className="inline-flex items-center gap-1.5">
                  <Sparkles className="size-3.5 text-muted" aria-hidden />
                  Free, output never gated
                </li>
                <li className="inline-flex items-center gap-1.5">
                  {tool.privacy === "browser" ? (
                    <Lock className="size-3.5 text-ok" aria-hidden />
                  ) : (
                    <Globe className="size-3.5 text-info" aria-hidden />
                  )}
                  {tool.privacy === "browser" ? "Data stays on your device" : "Request made by our server, not stored"}
                </li>
              </ul>
            </div>
          </div>
        </Container>
      </header>

      {/* Tool workspace */}
      <Container className="py-6 sm:py-8">
        <section id="tool" aria-label={`${tool.name} tool`} className="scroll-mt-20">
          {children}
        </section>
        <MonitorCta />
      </Container>

      {/* Explanation + sidebar */}
      <Container className="pb-12">
        <div className="grid gap-10 border-t border-line pt-10 lg:grid-cols-[minmax(0,1fr)_300px]">
          <div className="min-w-0 max-w-[72ch]">
            <section aria-labelledby="explain">
              <SectionTitle id="explain">Understanding the result</SectionTitle>
              <Prose className="mt-3">{explanation}</Prose>
            </section>
            {examples && (
              <section aria-labelledby="examples" className="mt-12">
                <SectionTitle id="examples">Examples</SectionTitle>
                <Prose className="mt-3">{examples}</Prose>
              </section>
            )}
          </div>

          <aside className="flex flex-col gap-4 lg:sticky lg:top-24 lg:self-start" aria-label="Next steps">
            <div className="overflow-hidden rounded-[12px] border border-line bg-surface">
              <div className="h-1 bg-accent" aria-hidden />
              <div className="p-5">
                <span className="grid size-9 place-items-center rounded-[9px] border border-[#d9e0f7] bg-accent-soft text-accent">
                  <Radar className="size-4.5" aria-hidden />
                </span>
                <p className="mt-3 text-[14.5px] font-medium leading-relaxed text-ink">{cta}</p>
                <ButtonLink href="/signup" className="mt-4 w-full">
                  Start for free
                </ButtonLink>
                <p className="mt-2 text-center text-[12px] text-muted">Free plan · No card required</p>
              </div>
            </div>
            {tool.guide && (
              <Link
                href={tool.guide.href}
                className="group flex items-start gap-3 rounded-[12px] border border-line bg-surface p-4 transition-colors hover:border-line-strong"
              >
                <span className="grid size-8 shrink-0 place-items-center rounded-[8px] border border-line bg-bg text-muted group-hover:text-ink">
                  <BookOpen className="size-4" aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-[12px] font-medium text-muted">Guide</span>
                  <span className="block text-[14px] font-medium leading-snug text-ink">{tool.guide.label}</span>
                </span>
              </Link>
            )}
            <nav aria-label="On this page" className="rounded-[12px] border border-line bg-surface p-4">
              <p className="text-[12px] font-medium uppercase tracking-wide text-muted">On this page</p>
              <ul className="mt-2 flex flex-col gap-1 text-[13.5px]">
                <li>
                  <a href="#tool" className="text-ink hover:text-accent">
                    {tool.name}
                  </a>
                </li>
                <li>
                  <a href="#explain" className="text-ink hover:text-accent">
                    Understanding the result
                  </a>
                </li>
                {examples && (
                  <li>
                    <a href="#examples" className="text-ink hover:text-accent">
                      Examples
                    </a>
                  </li>
                )}
                <li>
                  <a href="#related" className="text-ink hover:text-accent">
                    Related tools
                  </a>
                </li>
              </ul>
            </nav>
          </aside>
        </div>

        {after && <div className="mt-4">{after}</div>}
      </Container>

      {/* Related tools */}
      <section aria-labelledby="related" className="border-t border-line bg-surface">
        <Container className="py-12">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[13px] font-medium text-accent">Keep going</p>
              <h2 id="related" className="mt-1 scroll-mt-24 text-[21px] font-semibold tracking-tight text-ink">
                Related tools
              </h2>
            </div>
            <Link href="/tools" className="inline-flex items-center gap-1 text-[14px] font-medium text-accent hover:text-accent-hover">
              All free tools <ArrowRight className="size-4" aria-hidden />
            </Link>
          </div>
          <ul className="mt-6 grid gap-4 md:grid-cols-3">
            {related.map((r) => (
              <li key={r.slug}>
                <Link
                  href={`/tools/${r.slug}`}
                  className="group flex h-full flex-col rounded-[12px] border border-line bg-bg p-5 transition-[border-color,background-color,transform,box-shadow] duration-200 ease-out hover:-translate-y-0.5 hover:border-line-strong hover:bg-surface hover:shadow-[0_12px_28px_-20px_rgb(23_26_34/0.35)] motion-reduce:transform-none"
                >
                  <span className="flex items-start justify-between gap-3">
                    <ToolIconTile tool={r} size="sm" />
                    <ArrowRight className="mt-1 size-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-ink motion-reduce:transform-none" aria-hidden />
                  </span>
                  <span className="mt-3 text-[15px] font-semibold text-ink">{r.name}</span>
                  <span className="mt-1 flex-1 text-[13.5px] leading-relaxed text-muted">{r.summary}</span>
                  <PrivacyLabel privacy={r.privacy} className="mt-4 self-start" />
                </Link>
              </li>
            ))}
          </ul>
        </Container>
      </section>
    </div>
  );
}
