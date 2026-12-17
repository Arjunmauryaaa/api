import Link from "next/link";
import {
  CheckCircle2,
  EyeOff,
  FileSignature,
  Gauge,
  Globe,
  KeyRound,
  Lock,
  Mail,
  Network,
  ShieldCheck,
  Users,
  XCircle,
} from "lucide-react";
import { PageHero } from "@/components/marketing/page-hero";
import { Band, IconTile, PreviewFrame } from "@/components/marketing/section";
import { CtaBand } from "@/components/marketing/cta-band";
import { Reveal } from "@/components/marketing/reveal";
import { ButtonLink } from "@/components/ui/button";
import { pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Security",
  description: `How ${SITE.name} protects monitor credentials, blocks private network access, signs webhooks, limits abuse and handles vulnerability reports.`,
  path: "/security",
});

const PRACTICES = [
  {
    Icon: KeyRound,
    title: "Credentials encrypted at rest",
    body: "API keys, tokens and passwords you add to monitors are encrypted before they are stored. After saving, they are never displayed again (only replaced) and never written to logs.",
  },
  {
    Icon: Lock,
    title: "Encryption in transit",
    body: "The website, dashboard and API are served over HTTPS (TLS). Monitors can check both HTTP and HTTPS endpoints; we recommend HTTPS for anything that carries credentials.",
  },
  {
    Icon: Network,
    title: "Private network protection",
    body: "Monitors and the free request tools refuse private and internal destinations, such as localhost, private IP ranges, link-local and cloud metadata addresses. Destinations are checked after DNS resolution, not just by hostname.",
  },
  {
    Icon: Gauge,
    title: "Rate limiting",
    body: "Sign-in, signup, the contact form and the public request checker are rate limited to slow down brute-force attempts and prevent the service being used to flood other sites.",
  },
  {
    Icon: FileSignature,
    title: "Signed webhooks",
    body: `Every webhook delivery carries an X-${SITE.name}-Signature header: an HMAC-SHA256 signature over a timestamp and the raw body, so you can verify it came from us and reject replays.`,
  },
  {
    Icon: Users,
    title: "Workspace access control",
    body: "Data is scoped to workspaces. Members have roles that control who can view, edit and administer monitors, credentials and billing. Shared report links are read-only.",
  },
];

const DESTINATIONS = [
  { host: "api.client.example", ip: "203.0.113.24", ok: true, note: "Public address" },
  { host: "localhost", ip: "127.0.0.1", ok: false, note: "Loopback" },
  { host: "intranet.local", ip: "10.0.4.12", ok: false, note: "Private range" },
  { host: "metadata (cloud)", ip: "169.254.169.254", ok: false, note: "Link-local" },
];

function SecurityVisual() {
  return (
    <PreviewFrame title="Monitor · Northwind orders API">
      <p className="text-[11.5px] font-medium uppercase tracking-wide text-muted">Request headers</p>
      <div className="mt-2 grid grid-cols-[110px_1fr] gap-2 text-[12.5px]">
        <span className="rounded-[7px] border border-line bg-bg px-2.5 py-1.5 font-mono text-ink">Authorization</span>
        <span className="flex items-center justify-between gap-2 rounded-[7px] border border-line bg-bg px-2.5 py-1.5">
          <span className="font-mono tracking-widest text-muted">••••••••••••</span>
          <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-ok">
            <Lock className="size-3" aria-hidden /> Encrypted
          </span>
        </span>
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-[12px] text-muted">
        <EyeOff className="size-3.5" aria-hidden /> Saved values cannot be viewed again, only replaced.
      </p>

      <p className="mt-5 text-[11.5px] font-medium uppercase tracking-wide text-muted">Destination check (after DNS)</p>
      <ul className="mt-2 divide-y divide-line rounded-[9px] border border-line">
        {DESTINATIONS.map((d) => (
          <li key={d.host} className="flex items-center justify-between gap-3 px-3 py-2 text-[12.5px]">
            <span className="min-w-0">
              <span className="block truncate font-medium text-ink">{d.host}</span>
              <span className="block font-mono text-[11px] text-muted">
                {d.ip} · {d.note}
              </span>
            </span>
            {d.ok ? (
              <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-ok">
                <CheckCircle2 className="size-3.5" aria-hidden /> Allowed
              </span>
            ) : (
              <span className="inline-flex shrink-0 items-center gap-1 text-[12px] font-medium text-bad">
                <XCircle className="size-3.5" aria-hidden /> Blocked
              </span>
            )}
          </li>
        ))}
      </ul>
    </PreviewFrame>
  );
}

const RULES = [
  "Test only against your own account and data.",
  "Do not access, modify or delete other users' data.",
  "Do not run denial-of-service tests or automated scans that degrade the service.",
  "Give us reasonable time to fix the issue before disclosing it publicly.",
];

export default function SecurityPage() {
  return (
    <>
      <PageHero
        eyebrow={
          <>
            <ShieldCheck className="size-3.5" aria-hidden /> Security
          </>
        }
        title="How we protect your clients' APIs and credentials"
        lead={`Agencies trust ${SITE.name} with credentials for systems they don't own. This page describes the safeguards in place today, without marketing language.`}
        actions={
          <>
            <ButtonLink href="#disclosure" size="lg">
              Report a vulnerability
            </ButtonLink>
            <ButtonLink href="/docs" size="lg" variant="secondary">
              Read the docs
            </ButtonLink>
          </>
        }
        visual={<SecurityVisual />}
      />

      <Band tone="surface" labelledBy="practices">
        <p className="text-[13px] font-medium text-accent">Safeguards</p>
        <h2 id="practices" className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink">
          Controls in place today
        </h2>
        <ul className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {PRACTICES.map(({ Icon, title, body }, i) => (
            <Reveal
              as="li"
              key={title}
              delay={(i % 3) * 0.05}
              className="rounded-[12px] border border-line bg-bg p-5 transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_28px_-18px_rgb(23_26_34/0.3)] motion-reduce:transform-none"
            >
              <IconTile>
                <Icon className="size-4" aria-hidden />
              </IconTile>
              <h3 className="mt-4 text-[15.5px] font-semibold text-ink">{title}</h3>
              <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{body}</p>
            </Reveal>
          ))}
        </ul>
      </Band>

      <Band labelledBy="free-tools-sec">
        <div className="grid gap-4 lg:grid-cols-2">
          <section className="rounded-[12px] border border-line bg-surface p-6">
            <IconTile tone="teal">
              <Globe className="size-4" aria-hidden />
            </IconTile>
            <h2 id="free-tools-sec" className="mt-4 text-[19px] font-semibold tracking-tight text-ink">
              The free tools
            </h2>
            <p className="mt-2 text-[14.5px] leading-relaxed text-muted">
              Most free tools run entirely in your browser; their input never reaches our servers. The API status checker
              and response time checker send the request you configure through our server, from a single region. We do
              not store the request or response data from those tools.
            </p>
            <p className="mt-2 text-[14.5px] leading-relaxed text-muted">
              Even so, treat any online tool as untrusted for secrets: use test credentials rather than production keys.
            </p>
            <Link href="/tools" className="mt-3 inline-block text-[14px] font-medium text-accent hover:text-accent-hover">
              Browse the free tools
            </Link>
          </section>
          <section aria-labelledby="what-we-dont-claim" className="rounded-[12px] border border-line bg-surface p-6">
            <IconTile tone="muted">
              <ShieldCheck className="size-4" aria-hidden />
            </IconTile>
            <h2 id="what-we-dont-claim" className="mt-4 text-[19px] font-semibold tracking-tight text-ink">
              What we don&apos;t claim
            </h2>
            <p className="mt-2 text-[14.5px] leading-relaxed text-muted">
              We do not currently hold third-party security certifications such as SOC 2 or ISO 27001, and we will not
              imply otherwise. If your clients require specific assurances,{" "}
              <Link href="/contact" className="text-accent underline underline-offset-2">
                contact us
              </Link>{" "}
              and we will answer questionnaires honestly.
            </p>
            <p className="mt-2 text-[14.5px] leading-relaxed text-muted">
              Monitoring runs from a single region today, and we do not offer an SLA. See the{" "}
              <Link href="/docs#limits" className="text-accent underline underline-offset-2">
                current limitations
              </Link>
              .
            </p>
          </section>
        </div>
      </Band>

      <Band tone="surface" labelledBy="disclosure-title" id="disclosure" className="scroll-mt-16">
        <div className="grid gap-10 lg:grid-cols-[1fr_1.1fr]">
          <div>
            <p className="text-[13px] font-medium text-accent">Responsible disclosure</p>
            <h2 id="disclosure-title" className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink">
              Found a vulnerability? Tell us privately.
            </h2>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">
              Email a description, steps to reproduce and the potential impact. We will acknowledge your report, keep you
              informed while we investigate, and credit you if you wish. We will not take legal action against
              good-faith research that follows these guidelines.
            </p>
            <a
              href={`mailto:${SITE.securityEmail}`}
              className="mt-5 inline-flex h-10 items-center gap-2 rounded-[8px] border border-line bg-bg px-4 text-[14px] font-medium text-ink hover:border-line-strong"
            >
              <Mail className="size-4 text-accent" aria-hidden />
              {SITE.securityEmail}
            </a>
          </div>
          <ol className="flex flex-col gap-3">
            {RULES.map((r, i) => (
              <li key={r} className="flex items-start gap-3 rounded-[10px] border border-line bg-bg px-4 py-3 text-[14.5px] text-ink">
                <span className="grid size-6 shrink-0 place-items-center rounded-full border border-line-strong bg-surface font-mono text-[12px]">
                  {i + 1}
                </span>
                {r}
              </li>
            ))}
          </ol>
        </div>
      </Band>

      <CtaBand
        title="Monitor client APIs without handing out admin keys."
        body="Use a dedicated read-only token per monitor. It is encrypted at rest and never shown again."
      />
    </>
  );
}
