/** Fraction saved by annual billing vs 12 × monthly, from real plan data (0 when not applicable). Server + client safe. */
export function annualSaving(p: { price_monthly: number; price_annual: number }): number {
  if (p.price_monthly <= 0 || p.price_annual <= 0) return 0;
  return Math.max(0, 1 - p.price_annual / (p.price_monthly * 12));
}
