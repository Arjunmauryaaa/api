/** Plans come from the backend; nothing here is hardcoded pricing. */
export type PlanCode = "free" | "developer" | "agency" | "agency_pro";

export type Plan = {
  code: PlanCode;
  name: string;
  /** INR rupees per month when billed monthly. */
  price_monthly: number;
  /** INR rupees per year when billed annually. */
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
    /** Optional: returned by newer backends. */
    notification_channels?: number;
  };
  features: Record<string, boolean>;
};

const ORDER: PlanCode[] = ["free", "developer", "agency", "agency_pro"];

function isPlan(p: unknown): p is Plan {
  if (!p || typeof p !== "object") return false;
  const x = p as Record<string, unknown>;
  return (
    typeof x.code === "string" &&
    typeof x.name === "string" &&
    typeof x.price_monthly === "number" &&
    typeof x.price_annual === "number" &&
    typeof x.limits === "object" &&
    x.limits !== null &&
    Array.isArray(x.highlights)
  );
}

/**
 * Fetch public plans server-side (revalidated every 5 minutes).
 * Returns null when the backend is unreachable or the payload is malformed, so pages can render
 * an honest "temporarily unavailable" state instead of invented numbers. Never throws (build-safe).
 */
export async function getPlans(): Promise<Plan[] | null> {
  const origin = process.env.API_ORIGIN ?? "http://127.0.0.1:8000";
  try {
    const res = await fetch(`${origin}/api/v1/billing/plans`, {
      next: { revalidate: 300 },
      signal: AbortSignal.timeout(5000),
      headers: { Accept: "application/json" },
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { success?: boolean; data?: unknown };
    if (!body?.success || !Array.isArray(body.data)) return null;
    const plans = body.data.filter(isPlan);
    if (!plans.length) return null;
    return plans.sort((a, b) => {
      const ia = ORDER.indexOf(a.code);
      const ib = ORDER.indexOf(b.code);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });
  } catch {
    return null;
  }
}

const inr = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });

export function formatInr(amount: number): string {
  return `₹${inr.format(amount)}`;
}

export function formatInterval(seconds: number): string {
  if (seconds < 60) return `${seconds} s`;
  if (seconds % 3600 === 0) return `${seconds / 3600} h`;
  if (seconds % 60 === 0) return `${seconds / 60} min`;
  return `${Math.round(seconds / 60)} min`;
}

/** Limits use -1 or very large numbers for "unlimited" in many backends; treat both as unlimited. */
export function formatLimit(n: number): string {
  if (n < 0 || n >= 1_000_000) return "Unlimited";
  return inr.format(n);
}
