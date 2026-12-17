import { AlertTriangle } from "lucide-react";
import Link from "next/link";
import { getPlans, type Plan } from "@/lib/plans";
import { PricingCards } from "./pricing-cards";

export function PricingUnavailable() {
  return (
    <div role="status" className="mx-auto flex max-w-xl items-start gap-3 rounded-[10px] border border-[#f0d6b2] bg-warn-soft p-4">
      <AlertTriangle className="mt-0.5 size-4 shrink-0 text-[#a86513]" aria-hidden />
      <div className="text-[14px] leading-relaxed text-ink">
        <p className="font-semibold">Pricing is temporarily unavailable</p>
        <p className="mt-0.5 text-muted">
          We could not load current plans right now. Please try again in a few minutes, start with the{" "}
          <Link href="/signup" className="text-accent underline underline-offset-2">
            free plan
          </Link>
          , or{" "}
          <Link href="/contact" className="text-accent underline underline-offset-2">
            contact us
          </Link>{" "}
          for a quote.
        </p>
      </div>
    </div>
  );
}

function toPublic(p: Plan) {
  return {
    code: p.code,
    name: p.name,
    price_monthly: p.price_monthly,
    price_annual: p.price_annual,
    description: p.description,
    highlights: p.highlights,
    limits: p.limits,
  };
}

/** Server component: loads plans from the backend and renders cards or an honest unavailable state. */
export async function PricingSection({
  compact = false,
  plans: given,
  recommended,
}: {
  compact?: boolean;
  plans?: Plan[] | null;
  recommended?: string;
}) {
  const plans = given === undefined ? await getPlans() : given;
  if (!plans) return <PricingUnavailable />;
  return <PricingCards plans={plans.map(toPublic)} compact={compact} recommended={recommended} />;
}
