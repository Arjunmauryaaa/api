// LEGAL TEMPLATE: not legal advice. Have this reviewed by a lawyer before launch (consumer-law
// refund rights differ by country, e.g. EU 14-day withdrawal rules for consumers, Indian consumer law).
import Link from "next/link";
import { LegalPage } from "@/components/marketing/docs/legal-page";
import { pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Refund Policy",
  description: `How cancellations, plan changes and refunds work for ${SITE.name} subscriptions paid through Stripe or Razorpay.`,
  path: "/refund-policy",
});

const TOC = [
  { id: "cancel", label: "Cancelling" },
  { id: "changes", label: "Upgrades and downgrades" },
  { id: "refunds", label: "When we refund" },
  { id: "failed", label: "Failed payments" },
  { id: "how", label: "How refunds are paid" },
  { id: "contact", label: "Asking for a refund" },
];

const SUMMARY = [
  "Cancel any time from the billing page; you keep your plan until the end of the period you paid for.",
  "Upgrades are charged right away, minus credit for the unused part of your current plan.",
  "Downgrades start at your next renewal, so you never pay twice for the same period.",
  "New annual plans can be refunded in full within 14 days if you change your mind.",
  "Duplicate or mistaken charges are always refunded.",
];

export default function RefundPolicyPage() {
  return (
    <LegalPage
      path="/refund-policy"
      title="Refund policy"
      lead="How cancellations, plan changes and refunds work for paid plans."
      updated="2026-12-18"
      updatedLabel="18 December 2026"
      reviewNote="Template. Confirm the 14-day annual refund window, statutory consumer withdrawal rights per market, and tax-invoice/credit-note handling for GST/VAT."
      summary={SUMMARY}
      toc={TOC}
    >
      <p>
        This policy applies to paid {SITE.name} subscriptions. Payments are processed by Stripe (outside India, in US
        dollars) or Razorpay (in India, in Indian rupees). It forms part of our <Link href="/terms">terms of service</Link>.
      </p>

      <h2 id="cancel">Cancelling</h2>
      <ul>
        <li>Workspace owners can cancel at any time from Billing, or from Stripe&apos;s billing page via Manage billing.</li>
        <li>Your plan stays active until the end of the period you have paid for. After that the workspace moves to the free plan.</li>
        <li>You can resume a cancelled Stripe subscription before the period ends. A cancelled Razorpay subscription can&apos;t be resumed; subscribe again instead.</li>
        <li>Cancelling does not delete your data. To delete it, use Settings → Security &amp; data.</li>
      </ul>

      <h2 id="changes">Upgrades and downgrades</h2>
      <ul>
        <li>
          <strong>Upgrades</strong> (a higher plan, or monthly to annual billing) are charged when you confirm, minus a
          credit for the unused time on your current plan. The new plan starts once the payment is confirmed.
        </li>
        <li>
          <strong>Downgrades</strong> (a lower plan, or annual to monthly billing) take effect at your next renewal. You
          keep what you paid for until then, so no refund is due.
        </li>
      </ul>

      <h2 id="refunds">When we refund</h2>
      <ul>
        <li>
          <strong>New annual plans:</strong> a full refund if you ask within 14 days of your first annual payment.
        </li>
        <li>
          <strong>Monthly plans and renewals:</strong> not refunded for partial periods, because you can cancel before
          any renewal and keep access until the period ends.
        </li>
        <li>
          <strong>Charged by mistake:</strong> duplicate charges, charges after a cancellation we failed to apply, or a
          charge for a plan you could not use because of an outage on our side are refunded in full.
        </li>
        <li>Nothing in this policy limits refund rights you have under the consumer laws of your country.</li>
      </ul>

      <h2 id="failed">Failed payments</h2>
      <p>
        If a renewal payment fails, paid features stay on for a grace period of 7 days while the payment provider
        retries. If payment still fails, the workspace moves to the free plan. No refund or charge is due for the grace
        period.
      </p>

      <h2 id="how">How refunds are paid</h2>
      <p>
        Refunds go back to the original payment method through the same provider. Stripe refunds usually arrive in 5 to
        10 business days; Razorpay refunds usually arrive in 5 to 7 business days, depending on your bank. Where tax was
        charged, we issue a matching credit note.
      </p>

      <h2 id="contact">Asking for a refund</h2>
      <p>
        Email <a href={`mailto:${SITE.supportEmail}`}>{SITE.supportEmail}</a> from the workspace owner&apos;s address
        with the invoice number shown on your billing page. We reply within two business days.
      </p>
    </LegalPage>
  );
}
