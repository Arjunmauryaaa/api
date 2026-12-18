import Link from "next/link";
import { ArrowRight, Check, Clock, Minus, Sparkles } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { getPlans, formatInterval, formatLimit, type PlanCode } from "@/lib/plans";
import { getTool, type ToolSlug } from "@/lib/tools/registry";
import { SITE } from "@/lib/site";
import { absUrl } from "@/lib/seo";
import { JsonLd } from "./json-ld";
import { cn } from "@/lib/cn";
import { PageHero } from "./page-hero";
import { ApiExchange, type ApiExchangeProps } from "./motion/api-exchange";
import { CtaBand } from "./cta-band";
import { Band, IconTile } from "./section";
import { Reveal } from "./reveal";
import { SOLUTIONS } from "./nav-data";
import { HERO_VISUALS } from "./solutions/hero-visuals";

export type SolutionContent = {
  href: string;
  eyebrow: string;
  title: string;
  lead: string;
  visual: keyof typeof HERO_VISUALS;
  pains: { title: string; body: string }[];
  day: { time: string; title: string; body: string }[];
  before: string[];
  after: string[];
  outcomes: { title: string; body: string }[];
  plan: { code: PlanCode; why: string };
  tools: { slug: ToolSlug; why: string }[];
  closing: string;
};

async function PlanRecommendation({ code, why }: { code: PlanCode; why: string }) {
  const plans = await getPlans();
  const plan = plans?.find((p) => p.code === code);
  if (!plan) {
    return (
      <div className="rounded-[12px] border border-line bg-surface p-6">
        <p className="text-[13px] font-medium text-accent">Recommended plan</p>
        <p className="mt-2 text-[15px] leading-relaxed text-ink">{why}</p>
        <p className="mt-3 text-[14px] text-muted">
          Current prices are listed on the <Link href="/pricing" className="text-accent underline underline-offset-2">pricing page</Link>.
        </p>
      </div>
    );
  }
  const inr = new Intl.NumberFormat("en-IN");
  const free = plan.price_monthly === 0;
  return (
    <div className="relative rounded-[12px] border border-accent bg-surface p-6 shadow-[0_0_0_1px_var(--color-accent),0_20px_40px_-28px_rgb(56_89_214/0.5)]">
      <span className="absolute -top-3 left-6 inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-[11.5px] font-medium text-white">
        <Sparkles className="size-3" aria-hidden /> Recommended plan
      </span>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h3 className="text-[20px] font-semibold text-ink">{plan.name}</h3>
          <p className="mt-1 max-w-md text-[14px] leading-relaxed text-muted">{why}</p>
        </div>
        <p className="flex items-baseline gap-1">
          <span className="text-[32px] font-semibold tracking-tight text-ink">₹{inr.format(plan.price_monthly)}</span>
          <span className="text-[13px] text-muted">/ month</span>
        </p>
      </div>
      <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-line pt-4 text-[13px] sm:grid-cols-4">
        {[
          ["Clients", formatLimit(plan.limits.clients)],
          ["Monitors", formatLimit(plan.limits.monitors)],
          ["Check interval", `Every ${formatInterval(plan.limits.min_interval_seconds)}`],
          ["History", `${formatLimit(plan.limits.history_days)} days`],
        ].map(([k, v]) => (
          <div key={k}>
            <dt className="text-muted">{k}</dt>
            <dd className="font-medium text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      <div className="mt-5 flex flex-col gap-3 sm:flex-row">
        <ButtonLink href={`/signup?plan=${plan.code}`}>{free ? "Start for free" : `Start with ${plan.name}`}</ButtonLink>
        <ButtonLink href="/pricing" variant="secondary">
          Compare all plans
        </ButtonLink>
      </div>
    </div>
  );
}

const EXCHANGES: Record<string, ApiExchangeProps> = {
  "/solutions/software-agencies": {
    path: "/v2/orders?limit=1",
    host: "api.northwind.example",
  },
  "/solutions/freelancers": {
    path: "/api/bookings/today",
    host: "studio-client.example",
    latency: "241 ms",
    json: ['{', '  "date": "2026-12-17",', '  "bookings": [', '    { "id": 88, "slot": "10:30", "confirmed": true }', '  ]', '}'],
    assertions: ["Status code is 200", "Response time < 1000 ms", "$.bookings is an array", "$.bookings[*].confirmed is boolean"],
  },
  "/solutions/saas-startups": {
    method: "POST",
    path: "/v1/payments/intent",
    host: "api.yourapp.example",
    status: "201 Created",
    latency: "318 ms",
    json: ['{', '  "id": "pi_7Hc2",', '  "amount": 49900,', '  "currency": "INR",', '  "status": "requires_confirmation"', '}'],
    assertions: ["Status code is 201", "Response time < 800 ms", "$.amount is an integer", "Matches the payment intent schema"],
  },
};

export function SolutionPage({ c }: { c: SolutionContent }) {
  const others = SOLUTIONS.filter((s) => s.href !== c.href);
  const self = SOLUTIONS.find((s) => s.href === c.href);
  const Visual = HERO_VISUALS[c.visual];
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "SoftwareApplication",
          name: SITE.name,
          applicationCategory: "DeveloperApplication",
          operatingSystem: "Web",
          url: absUrl(c.href),
          description: c.lead,
          audience: { "@type": "Audience", audienceType: c.eyebrow },
        }}
      />
      <PageHero
        breadcrumb={[
          { label: "Home", href: "/" },
          { label: "Solutions", href: "/solutions" },
          { label: c.eyebrow, href: c.href },
        ]}
        eyebrow={
          <>
            {self && <self.Icon className="size-3.5" aria-hidden />} For {/^[A-Z][a-z]*(\s|$)/.test(c.eyebrow) ? c.eyebrow.charAt(0).toLowerCase() + c.eyebrow.slice(1) : c.eyebrow}
          </>
        }
        title={c.title}
        lead={c.lead}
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
        visual={<Visual />}
      />

      <Band tone="surface" labelledBy="pains">
        <p className="text-[13px] font-medium text-accent">Sound familiar?</p>
        <h2 id="pains" className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink">
          The problems we hear most often.
        </h2>
        <ul className="mt-8 grid gap-4 md:grid-cols-3">
          {c.pains.map((p, i) => (
            <Reveal as="li" key={p.title} delay={i * 0.04} className="rounded-[10px] border border-line bg-bg p-5">
              <span className="font-mono text-[12px] text-muted">{String(i + 1).padStart(2, "0")}</span>
              <h3 className="mt-2 text-[15.5px] font-semibold text-ink">{p.title}</h3>
              <p className="mt-1.5 text-[14px] leading-relaxed text-muted">{p.body}</p>
            </Reveal>
          ))}
        </ul>
      </Band>

      <Band labelledBy="exchange">
        <div className="grid items-center gap-10 lg:grid-cols-[1fr_1.15fr]">
          <div>
            <p className="text-[13px] font-medium text-accent">Under the hood</p>
            <h2 id="exchange" className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink">
              Every check is a real request, judged on what comes back.
            </h2>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">
              On each interval a request leaves our monitoring region, the response returns, and your assertions run
              against the status, the timing and the JSON body. Only when several checks in a row fail does an incident open.
            </p>
          </div>
          <ApiExchange {...(EXCHANGES[c.href] ?? {})} />
        </div>
      </Band>

      <Band labelledBy="day">
        <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr]">
          <div>
            <p className="text-[13px] font-medium text-accent">A day with {SITE.name}</p>
            <h2 id="day" className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink">
              What it looks like in practice.
            </h2>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">
              An illustrative day. Times and events are examples of how the product behaves, not recorded data.
            </p>
          </div>
          <ol className="relative border-l border-line-strong pl-6">
            {c.day.map((d) => (
              <Reveal as="li" key={d.time} className="relative pb-7 last:pb-0">
                <span className="absolute -left-[33px] grid size-[18px] place-items-center rounded-full border border-line-strong bg-surface">
                  <span className="size-1.5 rounded-full bg-accent" />
                </span>
                <p className="inline-flex items-center gap-1.5 font-mono text-[12.5px] text-muted">
                  <Clock className="size-3.5" aria-hidden /> {d.time}
                </p>
                <h3 className="mt-1 text-[15.5px] font-semibold text-ink">{d.title}</h3>
                <p className="mt-1 text-[14px] leading-relaxed text-muted">{d.body}</p>
              </Reveal>
            ))}
          </ol>
        </div>
      </Band>

      <Band tone="surface" labelledBy="before-after">
        <p className="text-[13px] font-medium text-accent">Before and after</p>
        <h2 id="before-after" className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink">
          What changes when every API is in one place.
        </h2>
        <div className="mt-8 grid gap-4 md:grid-cols-2">
          <div className="rounded-[12px] border border-line bg-bg p-6">
            <h3 className="text-[15px] font-semibold text-muted">Without {SITE.name}</h3>
            <ul className="mt-4 flex flex-col gap-3">
              {c.before.map((b) => (
                <li key={b} className="flex gap-2.5 text-[14.5px] leading-relaxed text-ink">
                  <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-bad-soft text-bad">
                    <Minus className="size-3.5" aria-hidden />
                  </span>
                  <span>
                    <span className="sr-only">Before: </span>
                    {b}
                  </span>
                </li>
              ))}
            </ul>
          </div>
          <div className="rounded-[12px] border border-[#cde8dc] bg-surface p-6">
            <h3 className="text-[15px] font-semibold text-ok">With {SITE.name}</h3>
            <ul className="mt-4 flex flex-col gap-3">
              {c.after.map((a) => (
                <li key={a} className="flex gap-2.5 text-[14.5px] leading-relaxed text-ink">
                  <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-ok-soft text-ok">
                    <Check className="size-3.5" aria-hidden />
                  </span>
                  <span>
                    <span className="sr-only">After: </span>
                    {a}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <ul className="mt-10 grid gap-x-10 gap-y-6 md:grid-cols-2">
          {c.outcomes.map((o) => (
            <li key={o.title} className="flex gap-3">
              <IconTile>
                <Check className="size-4" aria-hidden />
              </IconTile>
              <div>
                <h3 className="text-[15px] font-semibold text-ink">{o.title}</h3>
                <p className="mt-1 text-[14px] leading-relaxed text-muted">{o.body}</p>
              </div>
            </li>
          ))}
        </ul>
      </Band>

      <Band labelledBy="plan">
        <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:items-center">
          <div>
            <p className="text-[13px] font-medium text-accent">Where to start</p>
            <h2 id="plan" className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink">
              The plan most {c.eyebrow.toLowerCase()} pick.
            </h2>
            <p className="mt-3 text-[15px] leading-relaxed text-muted">
              Every plan starts from the free tier, so you can try it on one client before you commit.
            </p>
          </div>
          <PlanRecommendation code={c.plan.code} why={c.plan.why} />
        </div>
      </Band>

      <Band tone="surface" labelledBy="free-tools">
        <p className="text-[13px] font-medium text-accent">Free tools</p>
        <h2 id="free-tools" className="mt-1.5 text-[24px] font-semibold tracking-tight text-ink">
          Tools you will use along the way.
        </h2>
        <ul className="mt-8 grid gap-4 md:grid-cols-3">
          {c.tools.map((t) => {
            const tool = getTool(t.slug);
            return (
              <li key={t.slug}>
                <Link
                  href={`/tools/${t.slug}`}
                  className="group flex h-full flex-col rounded-[10px] border border-line bg-bg p-5 transition-transform duration-150 hover:-translate-y-0.5 hover:border-line-strong hover:bg-surface motion-reduce:transform-none"
                >
                  <span className="flex items-center justify-between text-[15px] font-semibold text-ink">
                    {tool.name}
                    <ArrowRight className="size-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden />
                  </span>
                  <span className="mt-1.5 text-[14px] leading-relaxed text-muted">{t.why}</span>
                </Link>
              </li>
            );
          })}
        </ul>
        <nav aria-label="Other solutions" className="mt-10 flex flex-wrap items-center gap-x-6 gap-y-2 text-[14px]">
          <span className="text-muted">Also built for:</span>
          {others.map((o) => (
            <Link key={o.href} href={o.href} className={cn("inline-flex items-center gap-1.5 font-medium text-accent hover:text-accent-hover")}>
              <o.Icon className="size-4" aria-hidden /> {o.label}
            </Link>
          ))}
        </nav>
      </Band>

      <CtaBand title={c.closing} secondary={{ href: "/features", label: "See features" }} />
    </>
  );
}
