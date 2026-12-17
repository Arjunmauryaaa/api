"use client";
import { Building2, Check, Sparkles } from "lucide-react";
import { useState } from "react";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { annualSaving } from "./pricing/saving";
import { GlowRing } from "./motion/glow-border";

/** Client copy of the plan shape (lib/plans.ts is server-side). */
export type PublicPlan = {
  code: string;
  name: string;
  price_monthly: number;
  price_annual: number;
  description: string;
  highlights: string[];
  limits: {
    workspaces: number;
    clients: number;
    projects: number;
    monitors: number;
    team_members: number;
    history_days: number;
    min_interval_seconds: number;
  };
};

const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const rupees = (n: number) => `₹${inr.format(n)}`;
const limit = (n: number) => (n < 0 || n >= 1_000_000 ? "Unlimited" : inr.format(n));
function interval(s: number) {
  if (s < 60) return `${s} s`;
  if (s % 3600 === 0) return `${s / 3600} h`;
  return `${Math.round(s / 60)} min`;
}
export function PricingCards({
  plans,
  compact = false,
  recommended = "agency",
}: {
  plans: PublicPlan[];
  compact?: boolean;
  recommended?: string;
}) {
  const [annual, setAnnual] = useState(false);
  const maxSaving = plans.reduce((m, p) => Math.max(m, annualSaving(p)), 0);
  const featured = plans.some((p) => p.code === recommended) ? recommended : null;

  return (
    <div>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <div role="radiogroup" aria-label="Billing period" className="inline-flex rounded-[10px] border border-line bg-surface p-1 shadow-[0_1px_2px_rgb(23_26_34/0.04)]">
          {[
            { v: false, label: "Monthly" },
            { v: true, label: "Annual" },
          ].map((o) => (
            <button
              key={o.label}
              type="button"
              role="radio"
              aria-checked={annual === o.v}
              onClick={() => setAnnual(o.v)}
              className={cn(
                "inline-flex h-8 items-center gap-1.5 rounded-[7px] px-4 text-[13.5px] font-medium transition-colors duration-150",
                annual === o.v ? "bg-ink text-white" : "text-muted hover:text-ink",
              )}
            >
              {o.label}
              {o.v && maxSaving >= 0.01 && (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-px text-[11px] font-semibold",
                    annual ? "bg-white/15 text-white" : "bg-ok-soft text-ok",
                  )}
                >
                  Save up to {Math.round(maxSaving * 100)}%
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      <ul className={cn("mt-10 grid gap-4 sm:grid-cols-2", plans.length >= 4 ? "lg:grid-cols-4" : "lg:grid-cols-3")}>
        {plans.map((p) => {
          const free = p.price_monthly === 0 && p.price_annual === 0;
          const perMonth = annual ? p.price_annual / 12 : p.price_monthly;
          const isFeatured = p.code === featured;
          const saving = annualSaving(p);
          return (
            <li
              key={p.code}
              className={cn(
                "relative flex flex-col rounded-[12px] border bg-surface p-5 transition-transform duration-150 hover:-translate-y-0.5 motion-reduce:transform-none",
                isFeatured
                  ? "isolate border-transparent shadow-[0_20px_40px_-24px_rgb(56_89_214/0.45)]"
                  : "border-line hover:border-line-strong",
              )}
            >
              {isFeatured && <GlowRing />}
              {isFeatured && (
                <span className="absolute -top-3 left-5 inline-flex items-center gap-1 rounded-full bg-accent px-2.5 py-0.5 text-[11.5px] font-medium text-white">
                  <Sparkles className="size-3" aria-hidden /> Recommended for agencies
                </span>
              )}
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[16px] font-semibold text-ink">{p.name}</h3>
                {annual && saving >= 0.01 && (
                  <span className="rounded-full bg-ok-soft px-2 py-0.5 text-[11.5px] font-semibold text-ok">
                    Save {Math.round(saving * 100)}%
                  </span>
                )}
              </div>
              <p className="mt-1 min-h-[40px] text-[13px] leading-snug text-muted">{p.description}</p>
              <p className="mt-5 flex items-baseline gap-1">
                <span className="text-[34px] font-semibold tracking-tight text-ink">{rupees(Math.round(perMonth))}</span>
                <span className="text-[13px] text-muted">/ month</span>
              </p>
              <p className="mt-0.5 h-5 text-[12.5px] text-muted">
                {free ? "Free forever" : annual ? `${rupees(p.price_annual)} billed yearly` : "Billed monthly"}
              </p>
              <ButtonLink
                href={`/signup?plan=${encodeURIComponent(p.code)}${annual && !free ? "&billing=annual" : ""}`}
                variant={isFeatured ? "primary" : "secondary"}
                className="mt-5 w-full"
              >
                {free ? "Start for free" : `Choose ${p.name}`}
              </ButtonLink>
              <dl className="mt-5 grid grid-cols-2 gap-x-3 gap-y-2.5 border-t border-line pt-4 text-[12.5px]">
                <div>
                  <dt className="text-muted">Monitors</dt>
                  <dd className="font-medium text-ink">{limit(p.limits.monitors)}</dd>
                </div>
                <div>
                  <dt className="text-muted">Clients</dt>
                  <dd className="font-medium text-ink">{limit(p.limits.clients)}</dd>
                </div>
                <div>
                  <dt className="text-muted">Check interval</dt>
                  <dd className="font-medium text-ink">Every {interval(p.limits.min_interval_seconds)}</dd>
                </div>
                <div>
                  <dt className="text-muted">History</dt>
                  <dd className="font-medium text-ink">{limit(p.limits.history_days)} days</dd>
                </div>
              </dl>
              {!compact && p.highlights.length > 0 && (
                <ul className="mt-4 flex flex-col gap-2 border-t border-line pt-4 text-[13px] text-ink">
                  {p.highlights.map((h) => (
                    <li key={h} className="flex gap-2">
                      <Check className="mt-0.5 size-3.5 shrink-0 text-ok" aria-hidden />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>

      {!compact && (
        <div className="mt-4 flex flex-col gap-5 rounded-[12px] border border-line bg-surface p-5 sm:p-6 md:flex-row md:items-center md:justify-between">
          <div className="flex gap-4">
            <span className="grid size-10 shrink-0 place-items-center rounded-[10px] border border-line bg-bg text-ink">
              <Building2 className="size-5" aria-hidden />
            </span>
            <div>
              <h3 className="text-[16px] font-semibold text-ink">Enterprise</h3>
              <p className="mt-1 max-w-xl text-[13.5px] leading-relaxed text-muted">
                Higher monitor and client limits, annual invoicing and help onboarding many clients. Pricing is tailored to
                your volume.
              </p>
            </div>
          </div>
          <ButtonLink href="/contact" variant="secondary" className="shrink-0">
            Contact us
          </ButtonLink>
        </div>
      )}
    </div>
  );
}
