import type { Metadata } from "next";
import Link from "next/link";
import {
  Activity,
  Bell,
  Building2,
  Check,
  FileText,
  GitCompare,
  Globe,
  Info,
  KeyRound,
  ListChecks,
  Lock,
  Radar,
  ShieldCheck,
  Timer,
  Users,
  Webhook,
  Wrench,
} from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Container } from "@/components/marketing/container";
import { PageHero } from "@/components/marketing/page-hero";
import { CtaBand } from "@/components/marketing/cta-band";
import { Band, IconTile } from "@/components/marketing/section";
import { Reveal } from "@/components/marketing/reveal";
import {
  AssertionBuilderPreview,
  BreakingDiffPreview,
  IncidentTimelinePreview,
  MonitorTablePreview,
  ReportThumbnailPreview,
  WebhookPreview,
} from "@/components/marketing/features/previews";
import { ApiExchange } from "@/components/marketing/motion/api-exchange";
import { pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";
import { cn } from "@/lib/cn";

export const metadata: Metadata = pageMetadata({
  title: "Features: uptime monitoring, response validation and client reports",
  description: `What ${SITE.name} does: multi-client API monitoring, JSON response validation, contract change detection, incident alerts by email and signed webhooks, and shareable client reliability reports.`,
  path: "/features",
});

type Section = {
  id: string;
  nav: string;
  eyebrow: string;
  Icon: typeof Activity;
  title: string;
  body: string;
  points: string[];
  Preview: () => React.JSX.Element;
  link?: { href: string; label: string };
};

const SECTIONS: Section[] = [
  {
    id: "multi-client",
    nav: "Multi-client",
    eyebrow: "Multi-client management",
    Icon: Building2,
    title: "Every client's APIs in one workspace, never mixed up.",
    body: "Organise monitors as workspace → client → project → monitor. Filter the whole dashboard to one client when they call, or scan everything at once on Monday morning.",
    points: [
      "Client and project grouping that matches how agencies already work",
      "Status, 30-day uptime and median latency per monitor at a glance",
      "Invite teammates into the shared workspace",
    ],
    Preview: MonitorTablePreview,
  },
  {
    id: "validation",
    nav: "Validation",
    eyebrow: "Response validation",
    Icon: ListChecks,
    title: "A 200 with the wrong body still counts as a failure.",
    body: "Add assertions to any monitor and every scheduled check runs them. When one fails, you see the exact rule and the exact JSON path that broke.",
    points: [
      "Status code and response-time budgets",
      "JSON path checks: exists, equals, contains, greater or less than",
      "Full JSON Schema (draft 2020-12) validation with failing paths",
    ],
    Preview: AssertionBuilderPreview,
    link: { href: "/tools/api-response-validator", label: "Try the free API Response Validator" },
  },
  {
    id: "contract",
    nav: "Change detection",
    eyebrow: "Contract change detection",
    Icon: GitCompare,
    title: "Know when a response changed shape before clients notice.",
    body: "Each JSON response is compared with the last known shape. Removed fields and type changes are flagged as breaking; new fields are reported as additive.",
    points: [
      "Detects removed fields, added fields and type changes",
      "Exact paths such as $.user.id, with old and new types",
      "Useful when a third party or another team owns the API",
    ],
    Preview: BreakingDiffPreview,
    link: { href: "/tools/json-diff", label: "Compare two responses with JSON Diff" },
  },
  {
    id: "alerts",
    nav: "Incidents",
    eyebrow: "Incident alerts",
    Icon: Bell,
    title: "Alerts when something is really wrong, quiet when it isn't.",
    body: "A single dropped request does not page anyone. An incident opens after consecutive failures, notifies the people you chose, and resolves itself when checks pass again.",
    points: [
      "Incidents open only after consecutive failures, not on one blip",
      "Email notifications and signed webhooks",
      "Recovery notification with the total downtime",
    ],
    Preview: IncidentTimelinePreview,
  },
  {
    id: "reports",
    nav: "Reports",
    eyebrow: "Client reliability reports",
    Icon: FileText,
    title: "A monthly report your client can read without a dashboard tour.",
    body: "Uptime, incidents and response times for one client and one period, shared as a read-only link. Send it with your maintenance invoice.",
    points: [
      "Per-client, per-period summary of uptime and incidents",
      "Read-only shareable link, no client account needed",
      "Plain language instead of raw metrics",
    ],
    Preview: ReportThumbnailPreview,
  },
  {
    id: "webhooks",
    nav: "Webhooks",
    eyebrow: "Signed webhooks",
    Icon: Webhook,
    title: "Route incidents into your own tools, safely.",
    body: `Every webhook is signed with HMAC SHA-256 in the X-${SITE.name}-Signature header, so your endpoint can prove the request came from us and reject replays.`,
    points: [
      "Events: incident.opened, incident.resolved and test",
      "Versioned JSON payload with client, project and monitor IDs",
      "Timestamped signature to protect against replay",
    ],
    Preview: WebhookPreview,
    link: { href: "/docs#webhooks", label: "Read the webhook documentation" },
  },
];

const ALSO: { Icon: typeof Activity; title: string; body: string }[] = [
  { Icon: Radar, title: "All HTTP methods", body: "GET, POST, PUT, PATCH, DELETE and HEAD with custom headers and body." },
  { Icon: Timer, title: "Per-monitor timing", body: "Interval and timeout per monitor; the minimum interval depends on your plan." },
  { Icon: KeyRound, title: "Encrypted credentials", body: "Auth headers are encrypted at rest, never shown again and never logged." },
  { Icon: Users, title: "Team workspace", body: "Invite teammates so support is not one person's inbox." },
  { Icon: Activity, title: "Response-time history", body: "Latency recorded for every check, kept for your plan's history period." },
  { Icon: Wrench, title: "Free developer tools", body: "JSON, HTTP and API tools for the debugging that happens between checks." },
];

export default function FeaturesPage() {
  return (
    <>
      <PageHero
        size="lg"
        visual={<ApiExchange />}
        eyebrow={
          <>
            <Radar className="size-3.5" aria-hidden /> Features
          </>
        }
        title="Everything you need to keep client APIs healthy, nothing you don't."
        lead="Scheduled checks, real response validation, change detection, alerts and reports, organised by client. No agents to install and no AI guesswork."
        actions={
          <>
            <ButtonLink href="/signup" size="lg">
              Start for free
            </ButtonLink>
            <ButtonLink href="/pricing" size="lg" variant="secondary">
              View pricing
            </ButtonLink>
          </>
        }
        meta={
          <>
            <span className="inline-flex items-center gap-1.5">
              <ShieldCheck className="size-4 text-teal" aria-hidden /> Credentials encrypted at rest
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Lock className="size-4 text-teal" aria-hidden /> Deterministic checks, no AI
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Globe className="size-4 text-teal" aria-hidden /> Nothing to install
            </span>
          </>
        }
      />

      <nav aria-label="Features on this page" className="sticky top-16 z-30 border-b border-line bg-surface/95">
        <Container>
          <ul className="-mx-1 flex gap-1 overflow-x-auto py-2">
            {SECTIONS.map((s) => (
              <li key={s.id} className="shrink-0">
                <a
                  href={`#${s.id}`}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-muted transition-colors hover:bg-bg hover:text-ink"
                >
                  <s.Icon className="size-3.5" aria-hidden />
                  {s.nav}
                </a>
              </li>
            ))}
          </ul>
        </Container>
      </nav>

      {SECTIONS.map((s, i) => (
        <section
          key={s.id}
          id={s.id}
          aria-labelledby={`${s.id}-title`}
          className={cn("scroll-mt-28 border-b border-line", i % 2 === 0 ? "bg-surface" : "bg-bg")}
        >
          <Container className="grid items-center gap-10 py-14 sm:py-20 lg:grid-cols-2 lg:gap-14">
            <div className={cn(i % 2 === 1 && "lg:order-2")}>
              <p className="inline-flex items-center gap-2 text-[13px] font-medium text-accent">
                <IconTile>
                  <s.Icon className="size-4" aria-hidden />
                </IconTile>
                {s.eyebrow}
              </p>
              <h2 id={`${s.id}-title`} className="mt-4 text-[24px] font-semibold leading-snug tracking-tight text-ink sm:text-[28px]">
                {s.title}
              </h2>
              <p className="mt-3 text-[15.5px] leading-relaxed text-muted">{s.body}</p>
              <ul className="mt-5 flex flex-col gap-2.5 text-[14.5px] text-ink">
                {s.points.map((p) => (
                  <li key={p} className="flex gap-2.5">
                    <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-ok-soft text-ok">
                      <Check className="size-3.5" aria-hidden />
                    </span>
                    {p}
                  </li>
                ))}
              </ul>
              {s.link && (
                <Link href={s.link.href} className="mt-5 inline-flex text-[14px] font-medium text-accent hover:text-accent-hover">
                  {s.link.label} →
                </Link>
              )}
            </div>
            <Reveal className={cn("min-w-0", i % 2 === 1 && "lg:order-1")}>
              <s.Preview />
            </Reveal>
          </Container>
        </section>
      ))}

      <Band labelledBy="also">
        <div className="max-w-2xl">
          <p className="text-[13px] font-medium text-accent">Also included</p>
          <h2 id="also" className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink">
            The details that make monitoring trustworthy.
          </h2>
        </div>
        <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {ALSO.map((a, i) => (
            <Reveal
              as="li"
              key={a.title}
              delay={(i % 3) * 0.04}
              className="rounded-[10px] border border-line bg-surface p-5 transition-transform hover:-translate-y-0.5 motion-reduce:transform-none"
            >
              <IconTile>
                <a.Icon className="size-4" aria-hidden />
              </IconTile>
              <h3 className="mt-3 text-[15px] font-semibold text-ink">{a.title}</h3>
              <p className="mt-1 text-[14px] leading-relaxed text-muted">{a.body}</p>
            </Reveal>
          ))}
        </ul>

        <section
          aria-labelledby="limits"
          className="mt-12 flex gap-4 rounded-[12px] border border-[#cfdcf1] bg-info-soft p-5 sm:p-6"
        >
          <Info className="mt-0.5 size-5 shrink-0 text-info" aria-hidden />
          <div>
            <h2 id="limits" className="text-[16px] font-semibold text-ink">
              Honest limitations
            </h2>
            <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-[14px] leading-relaxed text-ink">
              <li>Checks currently run from a single monitoring region. A network problem between that region and your server can look like an outage.</li>
              <li>Only publicly reachable endpoints can be monitored. Private and internal network addresses are blocked.</li>
              <li>We do not offer an uptime SLA for the service itself.</li>
            </ul>
            <p className="mt-2 text-[14px] text-muted">
              More in the <Link href="/docs" className="text-accent underline underline-offset-2">documentation</Link> and on the{" "}
              <Link href="/security" className="text-accent underline underline-offset-2">security page</Link>.
            </p>
          </div>
        </section>
      </Band>

      <CtaBand secondary={{ href: "/pricing", label: "View pricing" }} />
    </>
  );
}
