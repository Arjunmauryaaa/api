"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, Building2, Check, Crown, Gauge, History, Rocket, Sparkles, Timer, Users, Zap } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { annualSaving } from "./pricing/saving";
import "./pricing-cards.css";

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

const PLAN_ICON: Record<string, typeof Zap> = {
  free: Zap,
  developer: Rocket,
  agency: Sparkles,
  agency_pro: Crown,
};

const EASE = [0.16, 1, 0.3, 1] as const;

function BillingToggle({ annual, setAnnual, maxSaving }: { annual: boolean; setAnnual: (v: boolean) => void; maxSaving: number }) {
  return (
    <div
      role="radiogroup"
      aria-label="Billing period"
      className="relative inline-flex rounded-full border border-line bg-surface p-1 shadow-[0_1px_2px_rgb(23_26_34/0.04),0_8px_24px_-12px_rgb(30_45_110/0.18)]"
    >
      {[
        { v: false, label: "Monthly" },
        { v: true, label: "Annual" },
      ].map((o) => {
        const on = annual === o.v;
        return (
          <button
            key={o.label}
            type="button"
            role="radio"
            aria-checked={on}
            onClick={() => setAnnual(o.v)}
            className={cn(
              "relative isolate inline-flex h-9 items-center gap-2 rounded-full px-5 text-[13.5px] font-medium transition-colors duration-300",
              on ? "text-white" : "text-muted hover:text-ink",
            )}
          >
            {on && (
              <motion.span
                layoutId="billing-pill"
                aria-hidden
                className="absolute inset-0 -z-10 rounded-full bg-[#0f1528] shadow-[inset_0_1px_0_rgb(255_255_255/0.12),0_6px_16px_-6px_rgb(7_11_24/0.6)]"
                transition={{ type: "spring", stiffness: 420, damping: 34 }}
              />
            )}
            {o.label}
            {o.v && maxSaving >= 0.01 && (
              <span
                className={cn(
                  "rounded-full px-2 py-px text-[11px] font-semibold transition-colors duration-300",
                  on ? "bg-[#33d9a6]/20 text-[#7ef0cb]" : "bg-ok-soft text-ok",
                )}
              >
                Save up to {Math.round(maxSaving * 100)}%
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function Price({ value, dark }: { value: number; dark: boolean }) {
  const reduce = useReducedMotion();
  return (
    <span className="relative inline-flex overflow-hidden">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={value}
          initial={reduce ? { opacity: 0 } : { y: "70%", opacity: 0, filter: "blur(4px)" }}
          animate={{ y: 0, opacity: 1, filter: "blur(0px)" }}
          exit={reduce ? { opacity: 0 } : { y: "-70%", opacity: 0, filter: "blur(4px)" }}
          transition={{ duration: 0.45, ease: EASE }}
          className={cn("block text-[40px] font-semibold leading-none tracking-[-0.03em] tabular-nums", dark ? "text-white" : "text-ink")}
        >
          {rupees(value)}
        </motion.span>
      </AnimatePresence>
    </span>
  );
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
      <div className="flex justify-center">
        <BillingToggle annual={annual} setAnnual={setAnnual} maxSaving={maxSaving} />
      </div>

      <ul className={cn("mt-12 grid items-stretch gap-5 sm:grid-cols-2", plans.length >= 4 ? "xl:grid-cols-4" : "lg:grid-cols-3")}>
        {plans.map((p, i) => {
          const free = p.price_monthly === 0 && p.price_annual === 0;
          const perMonth = Math.round(annual ? p.price_annual / 12 : p.price_monthly);
          const dark = p.code === featured;
          const saving = annualSaving(p);
          const Icon = PLAN_ICON[p.code] ?? Zap;
          const stats = [
            { Icon: Gauge, label: "Monitors", value: limit(p.limits.monitors) },
            { Icon: Users, label: "Clients", value: limit(p.limits.clients) },
            { Icon: Timer, label: "Checks", value: `Every ${interval(p.limits.min_interval_seconds)}` },
            { Icon: History, label: "History", value: `${limit(p.limits.history_days)} days` },
          ];
          return (
            <motion.li
              key={p.code}
              initial={{ opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "0px 0px -60px 0px" }}
              transition={{ duration: 0.6, delay: i * 0.07, ease: EASE }}
              className="flex"
            >
              <div className={cn("price-card group relative flex w-full flex-col rounded-[20px] p-6", dark ? "price-card-featured text-white" : "price-card-plain")}>
              {dark && (
                <>
                  <span aria-hidden className="price-featured-aurora pointer-events-none absolute inset-0 rounded-[20px]" />
                  <span className="absolute -top-3.5 left-1/2 z-10 inline-flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-full bg-gradient-to-r from-[#5b7cff] to-[#17a78b] px-3 py-1 text-[11.5px] font-semibold text-white shadow-[0_6px_18px_-6px_rgb(91_124_255/0.8)]">
                    <Sparkles className="size-3.5" aria-hidden /> Recommended for agencies
                  </span>
                </>
              )}

              <div className="relative flex items-center justify-between gap-2">
                <span className="flex items-center gap-2.5">
                  <span
                    className={cn(
                      "grid size-9 place-items-center rounded-[11px]",
                      dark ? "price-icon-featured text-white" : "bg-[#eef1fb] text-accent ring-1 ring-[#dfe5f8]",
                    )}
                  >
                    <Icon className="size-[18px]" aria-hidden />
                  </span>
                  <h3 className={cn("text-[17px] font-semibold", dark ? "text-white" : "text-ink")}>{p.name}</h3>
                </span>
                <AnimatePresence>
                  {annual && saving >= 0.01 && (
                    <motion.span
                      initial={{ opacity: 0, scale: 0.8 }}
                      animate={{ opacity: 1, scale: 1 }}
                      exit={{ opacity: 0, scale: 0.8 }}
                      transition={{ type: "spring", stiffness: 500, damping: 26 }}
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[11.5px] font-semibold",
                        dark ? "bg-[#33d9a6]/18 text-[#7ef0cb]" : "bg-ok-soft text-ok",
                      )}
                    >
                      Save {Math.round(saving * 100)}%
                    </motion.span>
                  )}
                </AnimatePresence>
              </div>
              <p className={cn("relative mt-3 min-h-[42px] text-[13.5px] leading-snug", dark ? "text-white/65" : "text-muted")}>{p.description}</p>

              <div className="relative mt-6 flex items-end gap-1.5">
                <Price value={perMonth} dark={dark} />
                <span className={cn("pb-1 text-[13px]", dark ? "text-white/55" : "text-muted")}>/ month</span>
              </div>
              <p className={cn("relative mt-2 h-5 text-[12.5px]", dark ? "text-white/55" : "text-muted")}>
                {free ? "Free forever, no card needed" : annual ? `${rupees(p.price_annual)} billed yearly` : "Billed monthly · cancel anytime"}
              </p>

              <Link
                href={`/signup?plan=${encodeURIComponent(p.code)}${annual && !free ? "&billing=annual" : ""}`}
                className={cn(
                  "price-btn relative mt-6 inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-[12px] text-[14px] font-semibold",
                  dark ? "price-btn-featured text-white" : "price-btn-plain text-ink",
                )}
              >
                {free ? "Start for free" : `Choose ${p.name}`}
                <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-0.5" aria-hidden />
              </Link>

              <dl className={cn("relative mt-6 grid grid-cols-2 gap-2", dark ? "" : "")}>
                {stats.map((s) => (
                  <div
                    key={s.label}
                    className={cn(
                      "rounded-[12px] px-3 py-2.5",
                      dark ? "bg-white/[0.06] ring-1 ring-white/[0.08]" : "bg-[#f6f7fb] ring-1 ring-[#eceef4]",
                    )}
                  >
                    <dt className={cn("flex items-center gap-1.5 text-[11.5px]", dark ? "text-white/55" : "text-muted")}>
                      <s.Icon className="size-3.5" aria-hidden />
                      {s.label}
                    </dt>
                    <dd className={cn("mt-0.5 text-[14px] font-semibold tabular-nums", dark ? "text-white" : "text-ink")}>{s.value}</dd>
                  </div>
                ))}
              </dl>

              {!compact && p.highlights.length > 0 && (
                <ul className={cn("relative mt-5 flex flex-col gap-2.5 border-t pt-5 text-[13px]", dark ? "border-white/10 text-white/85" : "border-line text-ink")}>
                  {p.highlights.map((h) => (
                    <li key={h} className="flex gap-2.5">
                      <span
                        className={cn(
                          "mt-px grid size-4 shrink-0 place-items-center rounded-full",
                          dark ? "bg-[#33d9a6]/20 text-[#7ef0cb]" : "bg-ok-soft text-ok",
                        )}
                      >
                        <Check className="size-2.5" strokeWidth={3} aria-hidden />
                      </span>
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              )}
              </div>
            </motion.li>
          );
        })}
      </ul>

      {!compact && (
        <div className="price-enterprise relative mt-5 flex flex-col gap-5 overflow-hidden rounded-[20px] p-6 text-white sm:p-7 md:flex-row md:items-center md:justify-between">
          <span aria-hidden className="price-featured-aurora pointer-events-none absolute inset-0" />
          <div className="relative flex gap-4">
            <span className="price-icon-featured grid size-11 shrink-0 place-items-center rounded-[12px] text-white">
              <Building2 className="size-5" aria-hidden />
            </span>
            <div>
              <h3 className="text-[17px] font-semibold">Enterprise</h3>
              <p className="mt-1 max-w-xl text-[13.5px] leading-relaxed text-white/65">
                Higher monitor and client limits, annual invoicing and help onboarding many clients. Pricing is tailored to
                your volume.
              </p>
            </div>
          </div>
          <Link href="/contact" className="price-btn price-btn-glass relative inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-[12px] px-5 text-[14px] font-semibold text-white">
            Contact us
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        </div>
      )}
    </div>
  );
}
