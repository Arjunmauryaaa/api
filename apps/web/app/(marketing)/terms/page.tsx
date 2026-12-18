import Link from "next/link";
import { LegalPage } from "@/components/marketing/docs/legal-page";
import { pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Terms of Service",
  description: `The terms that govern use of ${SITE.name}, including accounts, acceptable use, plans and billing, availability, and liability.`,
  path: "/terms",
});

const TOC = [
  { id: "accounts", label: "1. Accounts" },
  { id: "acceptable-use", label: "2. Acceptable use" },
  { id: "your-data", label: "3. Your data" },
  { id: "plans", label: "4. Plans, billing and cancellation" },
  { id: "availability", label: "5. Availability and measurements" },
  { id: "free-tools", label: "6. Free tools" },
  { id: "ip", label: "7. Our intellectual property" },
  { id: "liability", label: "8. Disclaimers and limitation of liability" },
  { id: "termination", label: "9. Termination" },
  { id: "changes", label: "10. Changes" },
  { id: "law", label: "11. Governing law" },
  { id: "contact", label: "12. Contact" },
];

const SUMMARY = [
    "Use the service only for APIs you own or are authorised to monitor, and do not use it to attack or overload anyone.",
    "Your data stays yours; we process it only to run the service for you.",
    "You can cancel at any time; a paid plan stays active until the end of the period you paid for.",
    "Uptime figures are measurements from our checks, not a guarantee, and we offer no SLA.",
    "The free tools are provided as-is.",
];

export default function TermsPage() {
  return (
    <LegalPage
      path="/terms"
      title="Terms of service"
      lead="The rules for using the website, the free tools and the monitoring service, written in plain language."
      updated="2026-12-17"
      updatedLabel="17 December 2026"
      reviewNote="Template: to be reviewed by legal counsel before launch. This document summarises intended terms in plain language and is not yet a final legal text."
      summary={SUMMARY}
      toc={TOC}
    >

            <p>
              These terms apply to your use of {SITE.name}: the website, the free tools and the monitoring service. By
              creating an account or using the service, you agree to them. If you use the service on behalf of a
              company, you confirm you are authorised to accept these terms for it.
            </p>

            <h2 id="accounts">1. Accounts</h2>
            <ul>
              <li>Provide accurate information and keep your credentials secure.</li>
              <li>You are responsible for activity in your workspace, including by members you invite.</li>
              <li>Tell us promptly if you suspect unauthorised access.</li>
            </ul>

            <h2 id="acceptable-use">2. Acceptable use</h2>
            <p>You may only monitor endpoints you own or are authorised to test. You must not use the service to:</p>
            <ul>
              <li>Send traffic intended to overload, disrupt or attack any system.</li>
              <li>Probe or scan systems without permission, or attempt to reach private or internal networks.</li>
              <li>Circumvent rate limits, plan limits or security controls.</li>
              <li>Store or transmit unlawful content, or infringe others&apos; rights.</li>
            </ul>
            <p>
              We may suspend monitors or accounts that violate these rules or put the service or others at risk. The full
              rules are in our <Link href="/acceptable-use">acceptable use policy</Link>.
            </p>

            <h2 id="your-data">3. Your data</h2>
            <p>
              You keep all rights to the data you put into the service. You give us permission to process it only as
              needed to provide, secure and support the service, as described in the{" "}
              <Link href="/privacy">privacy policy</Link>. You are responsible for having the right to share data and
              credentials with us, including your clients&apos; API credentials.
            </p>

            <h2 id="plans">4. Plans, billing and cancellation</h2>
            <ul>
              <li>The free plan is free of charge, with the limits shown on the pricing page. We may change free plan limits with notice.</li>
              <li>
                Paid plans are billed in advance, monthly or annually, in the currency shown at checkout (INR through
                Razorpay in India, USD through Stripe elsewhere). Taxes may apply.
              </li>
              <li>
                Upgrades take effect once payment is confirmed, with credit for unused time on your current plan.
                Downgrades take effect at the end of the period you have paid for.
              </li>
              <li>
                You can cancel at any time. Your plan stays active until the end of the paid period and then moves to the
                free plan; data beyond free plan limits may become read-only or be removed after notice.
              </li>
              <li>
                Refunds follow our <Link href="/refund-policy">refund policy</Link>. Where we process personal data on
                your behalf, our <Link href="/dpa">data processing agreement</Link> applies.
              </li>
              <li>We will give at least 30 days&apos; notice before changing the price of an existing subscription.</li>
            </ul>

            <h2 id="availability">5. Availability and measurements</h2>
            <p>
              We work to keep the service available and accurate, but we do not guarantee uninterrupted operation, and
              no service level agreement (SLA) applies unless agreed in a separate written contract. Checks currently
              run from a single monitoring region. Uptime figures, response times and reports are measurements from that
              location and may differ from what your users experience. Do not rely on the service as your only safety
              mechanism for critical systems.
            </p>

            <h2 id="free-tools">6. Free tools</h2>
            <p>
              The free tools are provided &ldquo;as is&rdquo; for convenience. Tools that send requests through our
              checker are rate limited and refuse private or internal destinations. Do not submit production secrets.
            </p>

            <h2 id="ip">7. Our intellectual property</h2>
            <p>
              The service, software, and content we provide remain ours or our licensors&apos;. You may not copy, resell
              or reverse engineer the service except as permitted by law.
            </p>

            <h2 id="liability">8. Disclaimers and limitation of liability</h2>
            <p>
              To the extent permitted by law, the service is provided without warranties of any kind, and our total
              liability for any claim relating to the service is limited to the amount you paid us in the twelve months
              before the claim. We are not liable for indirect or consequential losses, such as lost profits or lost
              data. Nothing in these terms limits liability that cannot be limited by law.
            </p>

            <h2 id="termination">9. Termination</h2>
            <p>
              You may stop using the service and delete your account at any time. We may suspend or terminate access for
              a material breach of these terms, with notice where reasonable. On termination, we delete your data as
              described in the privacy policy.
            </p>

            <h2 id="changes">10. Changes</h2>
            <p>
              We may update these terms. For material changes we will notify account owners by email in advance. Continued
              use after the effective date means you accept the updated terms.
            </p>

            <h2 id="law">11. Governing law</h2>
            <p>
              The governing law and venue for disputes will be specified in the final version of these terms.
            </p>

            <h2 id="contact">12. Contact</h2>
            <p>
              Questions about these terms: <a href={`mailto:${SITE.supportEmail}`}>{SITE.supportEmail}</a>.
            </p>
    </LegalPage>
  );
}
