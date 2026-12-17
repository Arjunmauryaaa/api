"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { AlertTriangle, Check, FlaskConical, Minus, Receipt } from "lucide-react";
import { api, ApiError, useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtDate, fmtINR } from "@/lib/format";
import type { Plan, Subscription } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { StatusBadge } from "@/components/ui/status";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { Card, ConfirmDialog, EmptyState, ErrorState, FormError, PageHeader, SkeletonBlock, SkeletonRows, TableWrap, Td, Th } from "@/components/app/ui";
import { useSubscription } from "./hooks";
import { Meter } from "./shared";

type Invoice = { id: string; number: string; plan_code: string; amount: number; currency: string; status: string; period_start: string; period_end: string; created_at: string };
type Overage = { resource: string; current: number; limit: number };

const ORDER = ["free", "developer", "agency", "agency_pro"];
const USAGE_KEYS: [string, string][] = [
  ["clients", "Clients"],
  ["projects", "Projects"],
  ["monitors", "Monitors"],
  ["team_members", "Team members"],
  ["notification_channels", "Notification channels"],
];
const LIMIT_ROWS: [string, string, (v: number) => string][] = [
  ["monitors", "Monitors", (v) => String(v)],
  ["clients", "Clients", (v) => String(v)],
  ["projects", "Projects", (v) => String(v)],
  ["team_members", "Team members", (v) => String(v)],
  ["notification_channels", "Alert channels", (v) => String(v)],
  ["workspaces", "Workspaces", (v) => String(v)],
  ["min_interval_seconds", "Fastest check", (v) => (v >= 60 ? `${v / 60} min` : `${v}s`)],
  ["history_days", "History", (v) => (v >= 365 ? `${Math.round(v / 365)} year` : `${v} days`)],
];
const FEATURE_ROWS: [string, string][] = [
  ["response_validation", "Response validation"],
  ["schema_validation", "JSON Schema validation"],
  ["response_comparison", "Breaking-change detection"],
  ["webhooks", "Webhook alerts"],
  ["client_reports", "Client reports"],
  ["branded_reports", "Branded reports"],
  ["report_sharing", "Shareable report links"],
  ["audit_logs", "Audit logs"],
];

const paise = (n: number) => fmtINR(n / 100);

export function BillingPage() {
  const { can, refresh } = useSession();
  const owner = can("billing");
  const toast = useToast();
  const router = useRouter();
  const sub = useSubscription();
  const plans = useApi<Plan[]>("/billing/plans");
  const invoices = useApi<Invoice[]>(owner ? "/billing/invoices" : null);
  const [cycle, setCycle] = useState<"monthly" | "annual">("monthly");
  const [busy, setBusy] = useState<string | null>(null);
  const [downgrade, setDowngrade] = useState<Plan | null>(null);
  const [overage, setOverage] = useState<{ message: string; items: Overage[] } | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const s = sub.data;
  const effective = s?.effective_plan ?? "free";
  const currentIdx = ORDER.indexOf(effective);

  const setSub = (d: Subscription) => {
    sub.setData(d);
    refresh();
  };

  const upgrade = async (p: Plan) => {
    setBusy(p.code);
    setError(null);
    try {
      const r = await api<{ checkout_id: string; checkout_url: string }>("/billing/checkout", { body: { plan_code: p.code, billing_cycle: cycle } });
      let path = `/app/billing/checkout/${r.data.checkout_id}`;
      try {
        path = new URL(r.data.checkout_url, window.location.origin).pathname;
      } catch {
        /* keep default */
      }
      router.push(path);
    } catch (e) {
      setError(e);
      setBusy(null);
    }
  };

  const changePlan = async (p: Plan) => {
    setError(null);
    try {
      const r = await api<Subscription & { checkout_url?: string; checkout_id?: string }>("/billing/change-plan", { body: { plan_code: p.code, billing_cycle: cycle } });
      if (r.data.checkout_id) {
        router.push(`/app/billing/checkout/${r.data.checkout_id}`);
        return;
      }
      setSub(r.data);
      toast({ kind: "success", title: r.message ?? "Plan changed" });
    } catch (e) {
      if (e instanceof ApiError && e.code === "USAGE_EXCEEDS_PLAN") {
        setOverage({ message: e.message, items: Array.isArray(e.details) ? (e.details as Overage[]) : [] });
        return;
      }
      toast({ kind: "error", title: "Couldn't change plan", description: e instanceof Error ? e.message : undefined });
    }
  };

  const resume = async () => {
    setBusy("resume");
    try {
      const r = await api<Subscription>("/billing/resume", { method: "POST" });
      setSub(r.data);
      toast({ kind: "success", title: r.message ?? "Subscription will renew" });
    } catch (e) {
      toast({ kind: "error", title: "Couldn't resume", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <PageHeader title="Billing" description={owner ? "Your plan, usage and invoices." : "Your plan and usage. Only workspace owners can change billing."} />

      {sub.loading && !s ? (
        <SkeletonBlock className="h-40" />
      ) : sub.error || !s ? (
        <Card>
          <ErrorState error={sub.error} onRetry={sub.reload} />
        </Card>
      ) : (
        <div className="flex flex-col gap-6">
          {/* Current plan */}
          <Card pad={false}>
            <div className="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)] lg:divide-x lg:divide-line">
              <div className="p-5">
                <p className="text-[12px] font-medium text-muted">Current plan</p>
                <div className="mt-1 flex flex-wrap items-center gap-2.5">
                  <h2 className="text-[22px] font-semibold tracking-tight text-ink">{s.plan_name}</h2>
                  <SubStatus s={s} />
                </div>
                <dl className="mt-4 grid grid-cols-2 gap-x-6 gap-y-3 text-[13px]">
                  <div>
                    <dt className="text-muted">Billing cycle</dt>
                    <dd className="mt-0.5 capitalize text-ink">{effective === "free" ? "—" : s.billing_cycle}</dd>
                  </div>
                  <div>
                    <dt className="text-muted">{s.cancel_at_period_end || s.status === "canceled" ? "Ends" : "Renews"}</dt>
                    <dd className="mt-0.5 font-mono tabular-nums text-ink">{effective === "free" ? "—" : fmtDate(s.current_period_end)}</dd>
                  </div>
                  {s.provider && (
                    <div>
                      <dt className="text-muted">Payment provider</dt>
                      <dd className="mt-0.5 capitalize text-ink">{s.provider}</dd>
                    </div>
                  )}
                </dl>
                {s.status === "past_due" && (
                  <Callout tone="bad">
                    Your last payment failed. Paid features stay on until <span className="font-medium">{fmtDate(s.grace_until)}</span>; after that the workspace moves to the Free plan.
                  </Callout>
                )}
                {s.plan_code !== s.effective_plan && s.status !== "past_due" && (
                  <Callout tone="warn">
                    Your {s.plan_code.replace("_", " ")} subscription is no longer active, so Free plan limits apply.
                  </Callout>
                )}
                {s.cancel_at_period_end && (
                  <Callout tone="warn">
                    Your subscription is set to cancel on <span className="font-medium">{fmtDate(s.current_period_end)}</span>. You keep {s.plan_name} until then.
                    {owner && (
                      <Button size="sm" variant="secondary" className="mt-2" onClick={resume} loading={busy === "resume"}>
                        Resume subscription
                      </Button>
                    )}
                  </Callout>
                )}
                {owner && effective !== "free" && !s.cancel_at_period_end && s.status !== "canceled" && (
                  <button onClick={() => setCancelOpen(true)} className="mt-5 text-[12.5px] font-medium text-muted hover:text-bad">
                    Cancel subscription
                  </button>
                )}
              </div>
              <div className="border-t border-line p-5 lg:border-t-0">
                <p className="text-[12px] font-medium text-muted">Usage this workspace</p>
                <div className="mt-3 grid gap-4 sm:grid-cols-2">
                  {USAGE_KEYS.map(([k, l]) => (
                    <Meter key={k} label={l} used={s.usage[k] ?? 0} limit={s.limits[k] ?? 0} />
                  ))}
                </div>
              </div>
            </div>
          </Card>

          {/* Plans */}
          <Card
            pad={false}
            title="Plans"
            action={
              <div role="radiogroup" aria-label="Billing cycle" className="inline-flex rounded-[8px] border border-line bg-surface p-0.5">
                {(["monthly", "annual"] as const).map((c) => (
                  <button
                    key={c}
                    role="radio"
                    aria-checked={cycle === c}
                    onClick={() => setCycle(c)}
                    className={cn("h-7 rounded-[6px] px-2.5 text-[12.5px] font-medium", cycle === c ? "bg-ink text-white" : "text-muted hover:text-ink")}
                  >
                    {c === "monthly" ? "Monthly" : "Annual"}
                  </button>
                ))}
              </div>
            }
          >
            {error ? (
              <div className="border-b border-line px-4 py-3">
                <FormError error={error} />
              </div>
            ) : null}
            {plans.loading && !plans.data ? (
              <SkeletonRows rows={6} cols={5} />
            ) : plans.error || !plans.data ? (
              <ErrorState error={plans.error} onRetry={plans.reload} />
            ) : (
              <PlanTable
                plans={plans.data}
                cycle={cycle}
                effective={effective}
                currentCycle={s.billing_cycle}
                owner={owner}
                busy={busy}
                onUpgrade={upgrade}
                onDowngrade={(p) => setDowngrade(p)}
                currentIdx={currentIdx}
              />
            )}
          </Card>

          {owner && s.provider === "sandbox" && <SandboxTools onDone={setSub} />}

          {owner && (
            <Card pad={false} title="Invoices">
              {invoices.loading && !invoices.data ? (
                <SkeletonRows rows={3} cols={5} />
              ) : invoices.error ? (
                <ErrorState error={invoices.error} onRetry={invoices.reload} />
              ) : !invoices.data?.length ? (
                <EmptyState icon={Receipt} title="No invoices yet" description="Invoices appear here after your first payment." />
              ) : (
                <TableWrap>
                  <thead className="border-b border-line bg-[#fbfbfc]">
                    <tr>
                      <Th>Invoice</Th>
                      <Th>Date</Th>
                      <Th>Plan</Th>
                      <Th>Period</Th>
                      <Th className="text-right">Amount</Th>
                      <Th>Status</Th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {invoices.data.map((i) => (
                      <tr key={i.id}>
                        <Td className="font-mono text-[12.5px]">{i.number}</Td>
                        <Td className="whitespace-nowrap font-mono text-[12.5px] tabular-nums text-muted">{fmtDate(i.created_at)}</Td>
                        <Td className="capitalize">{i.plan_code.replace("_", " ")}</Td>
                        <Td className="whitespace-nowrap font-mono text-[12.5px] tabular-nums text-muted">
                          {fmtDate(i.period_start)} – {fmtDate(i.period_end)}
                        </Td>
                        <Td className="text-right font-mono text-[12.5px] tabular-nums">{paise(i.amount)}</Td>
                        <Td>
                          {i.status === "paid" ? (
                            <StatusBadge status="operational" label="Paid" />
                          ) : i.status === "failed" ? (
                            <StatusBadge status="down" label="Failed" />
                          ) : (
                            <StatusBadge status="pending" label={i.status} />
                          )}
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </TableWrap>
              )}
            </Card>
          )}
        </div>
      )}

      <ConfirmDialog
        open={!!downgrade}
        onClose={() => setDowngrade(null)}
        title={downgrade?.code === "free" ? "Move to the Free plan?" : `Switch to ${downgrade?.name}?`}
        description={
          downgrade?.code === "free"
            ? "Your subscription will cancel at the end of the current period and the workspace will move to Free limits."
            : `Lower limits apply immediately. If you're using more than ${downgrade?.name} allows, we'll tell you what to reduce first.`
        }
        confirmLabel={downgrade?.code === "free" ? "Cancel at period end" : `Switch to ${downgrade?.name}`}
        danger
        onConfirm={async () => {
          if (downgrade) await changePlan(downgrade);
        }}
      />
      <ConfirmDialog
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel subscription?"
        description={
          <>
            You keep {s?.plan_name} until <span className="font-medium text-ink">{fmtDate(s?.current_period_end)}</span>. After that the workspace moves to Free limits:
            monitors over the limit are paused and paid features switch off. You can resume any time before then.
          </>
        }
        confirmLabel="Cancel subscription"
        danger
        onConfirm={async () => {
          try {
            const r = await api<Subscription>("/billing/cancel", { method: "POST" });
            setSub(r.data);
            toast({ kind: "success", title: "Subscription canceled", description: r.message });
          } catch (e) {
            toast({ kind: "error", title: "Couldn't cancel", description: e instanceof Error ? e.message : undefined });
          }
        }}
      />
      <Modal
        open={!!overage}
        onClose={() => setOverage(null)}
        title="Reduce usage before downgrading"
        description="This plan's limits are lower than what the workspace uses today."
        footer={<Button onClick={() => setOverage(null)}>Got it</Button>}
      >
        <TableWrap>
          <thead className="border-b border-line">
            <tr>
              <Th className="px-0">Resource</Th>
              <Th className="text-right">In use</Th>
              <Th className="text-right">Plan limit</Th>
              <Th className="pr-0 text-right">Remove</Th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {overage?.items.map((o) => (
              <tr key={o.resource}>
                <Td className="px-0 capitalize">{o.resource.replace(/_/g, " ")}</Td>
                <Td className="text-right font-mono tabular-nums">{o.current}</Td>
                <Td className="text-right font-mono tabular-nums">{o.limit}</Td>
                <Td className="pr-0 text-right font-mono tabular-nums text-bad">{o.current - o.limit}</Td>
              </tr>
            ))}
          </tbody>
        </TableWrap>
        {!overage?.items.length && <p className="text-[13px] text-muted">{overage?.message}</p>}
      </Modal>
    </div>
  );
}

function SubStatus({ s }: { s: Subscription }) {
  if (s.status === "past_due") return <StatusBadge status="down" label="Past due" />;
  if (s.status === "canceled") return <StatusBadge status="paused" label="Canceled" />;
  if (s.cancel_at_period_end) return <StatusBadge status="degraded" label="Cancels at period end" />;
  return <StatusBadge status="operational" label="Active" />;
}

function Callout({ tone, children }: { tone: "bad" | "warn"; children: React.ReactNode }) {
  return (
    <div
      role="status"
      className={cn(
        "mt-4 flex items-start gap-2.5 rounded-[8px] border px-3 py-2.5 text-[13px] leading-relaxed",
        tone === "bad" ? "border-[#f3c9c9] bg-bad-soft text-[#a23636]" : "border-[#f0d9b5] bg-warn-soft text-[#8a5410]",
      )}
    >
      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
      <div className="flex flex-col items-start">{children}</div>
    </div>
  );
}

function PlanTable({
  plans,
  cycle,
  effective,
  currentCycle,
  owner,
  busy,
  onUpgrade,
  onDowngrade,
  currentIdx,
}: {
  plans: Plan[];
  cycle: "monthly" | "annual";
  effective: string;
  currentCycle: string;
  owner: boolean;
  busy: string | null;
  onUpgrade: (p: Plan) => void;
  onDowngrade: (p: Plan) => void;
  currentIdx: number;
}) {
  const sorted = [...plans].sort((a, b) => ORDER.indexOf(a.code) - ORDER.indexOf(b.code));
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] border-collapse text-[13px]">
        <caption className="sr-only">Plan comparison</caption>
        <thead>
          <tr className="border-b border-line align-top">
            <th scope="col" className="w-[22%] px-4 py-4 text-left">
              <span className="sr-only">Feature</span>
            </th>
            {sorted.map((p) => {
              const current = p.code === effective;
              const price = cycle === "annual" ? p.price_annual : p.price_monthly;
              return (
                <th key={p.code} scope="col" className={cn("px-4 py-4 text-left font-normal", current && "bg-accent-soft/60")}>
                  <p className="flex items-center gap-2 text-[14px] font-semibold text-ink">
                    {p.name}
                    {current && <span className="rounded-full bg-accent px-1.5 py-px text-[10.5px] font-semibold uppercase tracking-wide text-white">Current</span>}
                  </p>
                  <p className="mt-1.5">
                    <span className="font-mono text-[20px] font-semibold tabular-nums text-ink">{price === 0 ? fmtINR(0) : fmtINR(price)}</span>
                    <span className="text-[12px] text-muted"> / {cycle === "annual" ? "year" : "month"}</span>
                  </p>
                  {cycle === "annual" && price > 0 && <p className="text-[11.5px] text-muted">≈ {fmtINR(Math.round(price / 12))} per month</p>}
                  <p className="mt-2 text-[12px] leading-snug text-muted">{p.description}</p>
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {LIMIT_ROWS.map(([k, label, f]) => (
            <tr key={k}>
              <th scope="row" className="px-4 py-2.5 text-left font-normal text-muted">
                {label}
              </th>
              {sorted.map((p) => (
                <td key={p.code} className={cn("px-4 py-2.5 font-mono tabular-nums text-ink", p.code === effective && "bg-accent-soft/60")}>
                  {p.limits[k] != null ? f(p.limits[k]) : "—"}
                </td>
              ))}
            </tr>
          ))}
          {FEATURE_ROWS.map(([k, label]) => (
            <tr key={k}>
              <th scope="row" className="px-4 py-2.5 text-left font-normal text-muted">
                {label}
              </th>
              {sorted.map((p) => (
                <td key={p.code} className={cn("px-4 py-2.5", p.code === effective && "bg-accent-soft/60")}>
                  {p.features[k] ? (
                    <Check className="size-4 text-ok" aria-label="Included" />
                  ) : (
                    <Minus className="size-4 text-[#c3c8d2]" aria-label="Not included" />
                  )}
                </td>
              ))}
            </tr>
          ))}
          {owner && (
            <tr>
              <td className="px-4 py-4" />
              {sorted.map((p) => {
                const idx = ORDER.indexOf(p.code);
                const current = p.code === effective;
                let action: React.ReactNode = null;
                if (current) {
                  action =
                    p.code !== "free" && cycle !== currentCycle ? (
                      <Button size="sm" variant="secondary" onClick={() => (cycle === "annual" ? onUpgrade(p) : onDowngrade(p))} loading={busy === p.code}>
                        Switch to {cycle}
                      </Button>
                    ) : (
                      <span className="text-[12.5px] text-muted">Your plan</span>
                    );
                } else if (idx > currentIdx) {
                  action = (
                    <Button size="sm" onClick={() => onUpgrade(p)} loading={busy === p.code} disabled={!!busy}>
                      Upgrade
                    </Button>
                  );
                } else {
                  action = (
                    <Button size="sm" variant="secondary" onClick={() => onDowngrade(p)} disabled={!!busy}>
                      Downgrade
                    </Button>
                  );
                }
                return (
                  <td key={p.code} className={cn("px-4 py-4", current && "bg-accent-soft/60")}>
                    {action}
                  </td>
                );
              })}
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function SandboxTools({ onDone }: { onDone: (s: Subscription) => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const run = async (event: string, label: string) => {
    setBusy(event);
    setError(null);
    try {
      const r = await api<{ subscription: Subscription }>("/billing/sandbox/simulate", { body: { event } });
      onDone(r.data.subscription);
      toast({ kind: "success", title: `Simulated: ${label}` });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  };
  return (
    <section className="rounded-[10px] border border-dashed border-line-strong bg-surface">
      <div className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <FlaskConical className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
          <div>
            <p className="text-[13.5px] font-medium text-ink">Sandbox tools · test only</p>
            <p className="text-[12.5px] text-muted">Send a signed provider webhook to test the subscription lifecycle. No money moves.</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" loading={busy === "invoice.paid"} disabled={!!busy} onClick={() => run("invoice.paid", "renewal paid")}>
            Renewal paid
          </Button>
          <Button size="sm" variant="secondary" loading={busy === "invoice.payment_failed"} disabled={!!busy} onClick={() => run("invoice.payment_failed", "payment failed")}>
            Payment failed
          </Button>
          <Button size="sm" variant="secondary" loading={busy === "subscription.canceled"} disabled={!!busy} onClick={() => run("subscription.canceled", "provider canceled")}>
            Provider cancels
          </Button>
        </div>
      </div>
      {error ? (
        <div className="border-t border-line px-4 py-3">
          <FormError error={error} />
        </div>
      ) : null}
    </section>
  );
}
