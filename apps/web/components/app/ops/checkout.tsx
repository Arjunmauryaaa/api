"use client";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { ArrowLeft, CheckCircle2, FlaskConical, Loader2, Lock, ShieldCheck, XCircle } from "lucide-react";
import { api, ApiError, useApi } from "@/lib/api";
import { fmtINR } from "@/lib/format";
import type { Subscription } from "@/lib/types";
import { Button, ButtonLink } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { Logo } from "@/components/app/shell";
import { FormError, SkeletonBlock } from "@/components/app/ui";

type Checkout = {
  id: string;
  plan_code: string;
  plan_name: string;
  billing_cycle: "monthly" | "annual";
  amount: number;
  currency: string;
  status: "open" | "completed" | "failed" | string;
  provider: string;
  credit_amount?: number;
  /** cycle_change = same plan, switching monthly <-> annual */
  kind?: "new" | "change" | "cycle_change";
  created_at: string;
};

const fmtMoney = (minor: number, currency: string) =>
  currency === "INR" ? fmtINR(minor / 100) : new Intl.NumberFormat("en-US", { style: "currency", currency }).format(minor / 100);

export function CheckoutPage() {
  const { checkoutId } = useParams<{ checkoutId: string }>();
  const { workspace, can, refresh } = useSession();
  const toast = useToast();
  const res = useApi<Checkout>(can("billing") ? `/billing/checkout/${checkoutId}` : null);
  const [busy, setBusy] = useState<"success" | "failure" | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [result, setResult] = useState<{ outcome: "success" | "failure"; sub?: Subscription } | null>(null);
  const sp = useSearchParams();
  const returned = sp.get("returned") === "1";
  const [waitedOut, setWaitedOut] = useState(false);
  const status = res.data?.status;
  const reload = res.reload;

  // Back from Stripe/Razorpay: the plan changes only when the provider's verified webhook arrives,
  // so poll the checkout until it closes (or give up after ~2 minutes).
  useEffect(() => {
    if (!returned || status !== "open") return;
    let n = 0;
    const t = setInterval(() => {
      n += 1;
      if (n > 40) {
        clearInterval(t);
        setWaitedOut(true);
        return;
      }
      reload();
    }, 3000);
    return () => clearInterval(t);
  }, [returned, status, reload]);
  useEffect(() => {
    if (returned && status === "completed") refresh();
  }, [returned, status, refresh]);

  const pay = async (outcome: "success" | "failure") => {
    setBusy(outcome);
    setError(null);
    try {
      const r = await api<{ subscription: Subscription }>(`/billing/sandbox/checkout/${checkoutId}/complete`, { body: { outcome } });
      setResult({ outcome, sub: r.data.subscription });
      if (outcome === "success") {
        await refresh();
        toast({ kind: "success", title: `${r.data.subscription.plan_name} plan active` });
      }
      res.reload();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  };

  const c = res.data;
  const sandbox = c?.provider === "sandbox";
  const cycleChange = c?.kind === "cycle_change";

  let body: React.ReactNode;
  if (!can("billing")) {
    body = <Message icon="bad" title="Only workspace owners can make payments" text="Ask an owner of this workspace to upgrade the plan." />;
  } else if (res.loading && !c) {
    body = (
      <div aria-busy className="grid gap-4">
        <SkeletonBlock className="h-6 w-40" />
        <SkeletonBlock className="h-24" />
        <SkeletonBlock className="h-10" />
      </div>
    );
  } else if (res.error || !c) {
    body =
      res.error instanceof ApiError && res.error.status === 404 ? (
        <Message icon="bad" title="Checkout not found" text="This checkout session doesn't exist in the current workspace." />
      ) : (
        <>
          <FormError error={res.error} />
          <Button variant="secondary" size="sm" className="mt-3" onClick={res.reload}>
            Retry
          </Button>
        </>
      );
  } else if (result?.outcome === "success" || c.status === "completed") {
    body = (
      <Message
        icon="ok"
        title={`You're on ${result?.sub?.plan_name ?? c.plan_name}`}
        text={
          result?.sub
            ? `Payment confirmed by a verified provider webhook. ${result.sub.plan_name} limits and features are active for ${workspace.name}.`
            : `This checkout is complete. ${c.plan_name} was activated for ${workspace.name}.`
        }
      />
    );
  } else if (result?.outcome === "failure" || c.status === "failed") {
    body = <Message icon="bad" title="Payment failed" text="No plan change was made. Start a new checkout from the billing page to try again." />;
  } else {
    body = (
      <>
        <dl className="divide-y divide-line rounded-[8px] border border-line text-[13.5px]">
          <Row label="Plan" value={c.plan_name} />
          <Row label="Billing cycle" value={<span className="capitalize">{c.billing_cycle}</span>} />
          <Row label="Workspace" value={workspace.name} />
          {!!c.credit_amount && (
            <Row label="Credit for unused time on your current plan" value={<span className="font-mono tabular-nums text-ok">−{fmtMoney(c.credit_amount, c.currency)}</span>} />
          )}
          <Row label="Total due today" value={<span className="font-mono text-[16px] font-semibold tabular-nums">{fmtMoney(c.amount, c.currency)}</span>} />
        </dl>
        {sandbox ? (
          <>
            <div className="mt-5 flex items-start gap-2.5 rounded-[8px] border border-dashed border-line-strong bg-bg px-3.5 py-3 text-[12.5px] leading-relaxed text-muted">
              <FlaskConical className="mt-0.5 size-4 shrink-0" aria-hidden />
              <p>
                <span className="font-medium text-ink">Sandbox payment: no real card is charged.</span> Clicking Pay makes the sandbox provider send a signed{" "}
                <span className="font-mono">checkout.completed</span> webhook. Your plan is activated only after that webhook&apos;s signature is verified, exactly as
                with a live provider.
              </p>
            </div>
            <FormError error={error} />
            <div className="mt-5 flex flex-col gap-2 sm:flex-row-reverse">
              <Button className="sm:flex-1" onClick={() => pay("success")} loading={busy === "success"} disabled={!!busy}>
                <Lock className="size-3.5" aria-hidden /> Pay {fmtMoney(c.amount, c.currency)}
              </Button>
              <Button variant="secondary" onClick={() => pay("failure")} loading={busy === "failure"} disabled={!!busy}>
                Simulate failure
              </Button>
            </div>
          </>
        ) : returned && !waitedOut ? (
          <div role="status" className="mt-5 flex items-start gap-2.5 rounded-[8px] border border-line bg-bg px-3.5 py-3 text-[13px] leading-relaxed text-muted">
            <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin" aria-hidden />
            <p>
              <span className="font-medium text-ink">Confirming your payment…</span> We switch your plan as soon as the payment provider confirms it. This usually
              takes a few seconds; you can leave this page.
            </p>
          </div>
        ) : (
          <p className="mt-5 rounded-[8px] border border-line bg-bg px-3.5 py-3 text-[13px] text-muted">
            {returned
              ? "We haven't heard back from the payment provider yet. If you were charged, your plan will switch automatically within a few minutes."
              : "This checkout was started but not paid. Go back to billing to start a new one."}
          </p>
        )}
      </>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-bg">
      <header className="flex items-center justify-between border-b border-line bg-surface px-5 py-3.5 sm:px-8">
        <Logo />
        <Link href="/app/billing" className="inline-flex items-center gap-1 text-[13px] font-medium text-muted hover:text-ink">
          <ArrowLeft className="size-3.5" aria-hidden /> Back to billing
        </Link>
      </header>
      <main className="mx-auto w-full max-w-[480px] flex-1 px-4 py-10 sm:py-16">
        <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">{sandbox ? "Sandbox checkout" : "Checkout"}</p>
        <h1 className="mt-1.5 text-[24px] font-semibold tracking-[-0.015em] text-ink">
          {!c ? "Upgrade" : cycleChange ? `Switch ${c.plan_name} to ${c.billing_cycle} billing` : `Upgrade to ${c.plan_name}`}
        </h1>
        <div className="mt-6 surface-elevated rounded-[12px] border border-line p-5 sm:p-6">{body}</div>
        {(result || c?.status === "completed" || c?.status === "failed") && (
          <ButtonLink href="/app/billing" variant="secondary" className="mt-4 w-full">
            Back to billing
          </ButtonLink>
        )}
        <p className="mt-6 flex items-center justify-center gap-1.5 text-[12px] text-muted">
          <ShieldCheck className="size-3.5" aria-hidden /> Plans change only after a verified payment webhook.
        </p>
      </main>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-4 px-3.5 py-2.5">
      <dt className="text-muted">{label}</dt>
      <dd className="text-right text-ink">{value}</dd>
    </div>
  );
}

function Message({ icon, title, text }: { icon: "ok" | "bad"; title: string; text: string }) {
  return (
    <div role="status" className="text-center">
      {icon === "ok" ? <CheckCircle2 className="mx-auto size-8 text-ok" aria-hidden /> : <XCircle className="mx-auto size-8 text-bad" aria-hidden />}
      <p className="mt-3 text-[15px] font-semibold text-ink">{title}</p>
      <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{text}</p>
    </div>
  );
}
