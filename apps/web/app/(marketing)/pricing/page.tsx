import type { Metadata } from "next";
import Link from "next/link";
import { Check, Globe, IndianRupee, KeyRound, Minus, ShieldOff, Sparkles } from "lucide-react";
import { Container } from "@/components/marketing/container";
import { PageHero } from "@/components/marketing/page-hero";
import { PricingSection } from "@/components/marketing/pricing-section";
import { annualSaving } from "@/components/marketing/pricing/saving";
import { CtaBand } from "@/components/marketing/cta-band";
import { Band } from "@/components/marketing/section";
import { Faq } from "@/components/marketing/faq";
import { formatInterval, formatLimit, getPlans, type Plan } from "@/lib/plans";
import { absUrl, pageMetadata } from "@/lib/seo";
import { JsonLd } from "@/components/marketing/json-ld";
import { SITE } from "@/lib/site";
import { cn } from "@/lib/cn";

export const metadata: Metadata = pageMetadata({
  title: "Pricing",
  description: `${SITE.name} pricing in Indian rupees: a free plan for getting started and paid plans for developers and agencies, billed monthly or annually. Enterprise on request.`,
  path: "/pricing",
});

const RECOMMENDED = "agency";

const LIMIT_ROWS: { key: keyof Plan["limits"]; label: string; fmt: (n: number) => string }[] = [
  { key: "workspaces", label: "Workspaces", fmt: formatLimit },
  { key: "clients", label: "Clients", fmt: formatLimit },
  { key: "projects", label: "Projects", fmt: formatLimit },
  { key: "monitors", label: "Monitors", fmt: formatLimit },
  { key: "team_members", label: "Team members", fmt: formatLimit },
  { key: "history_days", label: "Check history", fmt: (n) => (formatLimit(n) === "Unlimited" ? "Unlimited" : `${formatLimit(n)} days`) },
  { key: "min_interval_seconds", label: "Fastest check interval", fmt: (n) => `Every ${formatInterval(n)}` },
  { key: "notification_channels", label: "Notification channels", fmt: formatLimit },
];

const ACRONYMS: Record<string, string> = { api: "API", ai: "AI", json: "JSON", sso: "SSO", sla: "SLA" };

function humanize(key: string) {
  const words = key.split(/[_-]+/).filter(Boolean).map((w) => ACRONYMS[w.toLowerCase()] ?? w.toLowerCase());
  const s = words.join(" ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

function Matrix({ plans }: { plans: Plan[] }) {
  // Features no plan includes are left out (they would only add rows of "Not included").
  const featureKeys = Array.from(new Set(plans.flatMap((p) => Object.keys(p.features ?? {})))).filter((k) =>
    plans.some((p) => p.features?.[k]),
  );
  const limitRows = LIMIT_ROWS.filter((r) => plans.some((p) => typeof p.limits[r.key] === "number"));
  const col = (code: string) => (code === RECOMMENDED ? "bg-accent-soft/60" : "");
  return (
    <div className="overflow-x-auto rounded-[12px] border border-line bg-surface">
      <table className="w-full min-w-[760px] text-left text-[14px]">
        <caption className="sr-only">Plan limits and features</caption>
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className="w-[28%] px-5 py-4 text-[13px] font-medium text-muted">
              Compare plans
            </th>
            {plans.map((p) => (
              <th key={p.code} scope="col" className={cn("px-4 py-4 align-bottom", col(p.code))}>
                {p.code === RECOMMENDED && (
                  <span className="mb-1 inline-flex items-center gap-1 text-[11.5px] font-medium text-accent">
                    <Sparkles className="size-3" aria-hidden /> Recommended
                  </span>
                )}
                <span className="block text-[15px] font-semibold text-ink">{p.name}</span>
                <span className="block text-[12.5px] font-normal text-muted">
                  {p.price_monthly === 0 ? "Free" : `₹${new Intl.NumberFormat("en-IN").format(p.price_monthly)} / month`}
                </span>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr className="bg-[#fbfbfc]">
            <th scope="colgroup" colSpan={plans.length + 1} className="px-5 py-2 text-[12px] font-semibold uppercase tracking-wide text-muted">
              Limits
            </th>
          </tr>
          {limitRows.map((r) => (
            <tr key={r.key} className="border-t border-line">
              <th scope="row" className="px-5 py-3 font-medium text-ink">
                {r.label}
              </th>
              {plans.map((p) => (
                <td key={p.code} className={cn("px-4 py-3 font-mono text-[13px] text-ink", col(p.code))}>
                  {typeof p.limits[r.key] === "number" ? r.fmt(p.limits[r.key] as number) : "—"}
                </td>
              ))}
            </tr>
          ))}
          {featureKeys.length > 0 && (
            <tr className="border-t border-line bg-[#fbfbfc]">
              <th scope="colgroup" colSpan={plans.length + 1} className="px-5 py-2 text-[12px] font-semibold uppercase tracking-wide text-muted">
                Features
              </th>
            </tr>
          )}
          {featureKeys.map((k) => (
            <tr key={k} className="border-t border-line">
              <th scope="row" className="px-5 py-3 font-medium text-ink">
                {humanize(k)}
              </th>
              {plans.map((p) => (
                <td key={p.code} className={cn("px-4 py-3", col(p.code))}>
                  {p.features?.[k] ? (
                    <span className="inline-flex items-center gap-1.5 text-ok">
                      <span className="grid size-5 place-items-center rounded-full bg-ok-soft">
                        <Check className="size-3.5" aria-hidden />
                      </span>
                      <span className="text-[13px]">Included</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-muted">
                      <span className="grid size-5 place-items-center rounded-full bg-bg">
                        <Minus className="size-3.5" aria-hidden />
                      </span>
                      <span className="text-[13px]">Not included</span>
                    </span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

const TRUST = [
  { Icon: IndianRupee, title: "Prices in rupees", body: "Billed in INR. Taxes may apply depending on your billing details." },
  { Icon: KeyRound, title: "Encrypted credentials", body: "Monitor auth headers are encrypted at rest and never shown again." },
  { Icon: Globe, title: "Single monitoring region", body: "Checks currently run from one region. We say so up front." },
  { Icon: ShieldOff, title: "No SLA promises", body: "We do not offer an uptime SLA today. Contact us if you need one." },
];

const PRICING_FAQ = [
  {
    q: "Which currency are prices in?",
    a: "All prices are in Indian rupees (₹). Taxes may apply depending on your billing details.",
  },
  {
    q: "How does annual billing work?",
    a: "With annual billing you pay for twelve months up front at the annual price shown, which works out cheaper per month than monthly billing. The per-month figure on each card is the annual price divided by twelve.",
  },
  {
    q: "What happens if I go over a plan limit?",
    a: "You will not be able to add more monitors or clients than your plan allows until you upgrade or remove some.",
  },
  {
    q: "Can I change or cancel my plan?",
    a: "Yes. You can upgrade, downgrade or cancel from the billing settings. A cancelled paid plan stays active until the end of the period you paid for, after which the workspace moves to the free plan.",
  },
  {
    q: "Is there an uptime SLA?",
    a: "No. We do not currently offer a service-level agreement. Checks run from a single monitoring region. If you need contractual commitments, contact us to discuss Enterprise.",
  },
];

export default async function PricingPage() {
  const plans = await getPlans();
  const maxSaving = plans ? plans.reduce((m, p) => Math.max(m, annualSaving(p)), 0) : 0;
  return (
    <>
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "SoftwareApplication",
            name: SITE.name,
            applicationCategory: "DeveloperApplication",
            operatingSystem: "Web",
            url: absUrl("/pricing"),
            ...(plans
              ? { offers: plans.map((p) => ({ "@type": "Offer", name: p.name, price: String(p.price_monthly), priceCurrency: "INR", description: p.description })) }
              : {}),
          },
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: PRICING_FAQ.map((f) => ({ "@type": "Question", name: f.q, acceptedAnswer: { "@type": "Answer", text: f.a } })),
          },
        ]}
      />
      <PageHero
        align="center"
        size="lg"
        eyebrow={
          <>
            <IndianRupee className="size-3.5" aria-hidden /> Pricing
          </>
        }
        title="Simple pricing that grows with your client list."
        lead="Start on the free plan. Upgrade when you need more monitors, more clients or faster check intervals."
        meta={
          <>
            <span className="inline-flex items-center gap-1.5">
              <Check className="size-4 text-ok" aria-hidden /> Free plan, no card required
            </span>
            {maxSaving >= 0.01 && (
              <span className="inline-flex items-center gap-1.5">
                <Check className="size-4 text-ok" aria-hidden /> Save up to {Math.round(maxSaving * 100)}% with annual billing
              </span>
            )}
            <span className="inline-flex items-center gap-1.5">
              <Check className="size-4 text-ok" aria-hidden /> Cancel any time
            </span>
          </>
        }
      />

      <section aria-label="Plans" className="border-b border-line bg-bg">
        <Container className="py-12 sm:py-16">
          <PricingSection plans={plans} recommended={RECOMMENDED} />
        </Container>
      </section>

      <section aria-label="What to expect" className="border-b border-line bg-surface">
        <Container className="py-10">
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {TRUST.map((t) => (
              <li key={t.title} className="flex gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-[9px] border border-line bg-bg text-ink">
                  <t.Icon className="size-4" aria-hidden />
                </span>
                <div>
                  <p className="text-[14px] font-semibold text-ink">{t.title}</p>
                  <p className="mt-0.5 text-[13px] leading-relaxed text-muted">{t.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </Container>
      </section>

      {plans && (
        <Band labelledBy="compare">
          <div className="max-w-2xl">
            <p className="text-[13px] font-medium text-accent">Plan comparison</p>
            <h2 id="compare" className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink">
              Every limit and feature, side by side.
            </h2>
          </div>
          <div className="mt-8">
            <Matrix plans={plans} />
          </div>
        </Band>
      )}

      <Band tone="surface" labelledBy="pricing-faq">
        <div className="grid gap-8 lg:grid-cols-[1fr_2fr]">
          <div>
            <p className="text-[13px] font-medium text-accent">FAQ</p>
            <h2 id="pricing-faq" className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink">
              Billing questions
            </h2>
            <p className="mt-2 text-[14px] text-muted">
              Need something different? <Link href="/contact" className="text-accent underline underline-offset-2">Contact us</Link>.
            </p>
          </div>
          <Faq items={PRICING_FAQ} />
        </div>
      </Band>

      <CtaBand title="Start free, upgrade when you add clients." secondary={{ href: "/features", label: "See features" }} />
    </>
  );
}
