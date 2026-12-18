// LEGAL TEMPLATE: not legal advice. The owner must replace the hosting/email rows with the providers
// actually used in production, confirm each provider's processing location, and have this reviewed.
import Link from "next/link";
import { LegalPage } from "@/components/marketing/docs/legal-page";
import { pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Subprocessors",
  description: `The third-party service providers ${SITE.name} uses to run the service, what they do and where.`,
  path: "/subprocessors",
});

const TOC = [
  { id: "list", label: "Current subprocessors" },
  { id: "changes", label: "Changes to this list" },
  { id: "contact", label: "Questions" },
];

const SUMMARY = [
  "These are the companies that process data on our behalf to run the service.",
  "Each one is bound by a contract that limits use of the data to providing their service to us.",
  "Payment card details go straight to Stripe or Razorpay; we never see or store them.",
  "We update this page before adding a new subprocessor.",
];

// Owner: keep this list in sync with production. Rows marked "configure" depend on your deployment.
const ROWS: { name: string; purpose: string; data: string; location: string }[] = [
  { name: "Hosting and database provider (configure)", purpose: "Runs the application, worker and PostgreSQL database", data: "All service data", location: "Region of your deployment" },
  { name: "Stripe, Inc.", purpose: "Card payments, subscriptions and tax invoices outside India", data: "Billing contact, plan, payment status", location: "United States / EU" },
  { name: "Razorpay Software Pvt. Ltd.", purpose: "Payments and subscriptions in India", data: "Billing contact, plan, payment status", location: "India" },
  { name: "Email delivery provider (configure: Resend, Postmark or SMTP host)", purpose: "Sign-in, alert and report emails", data: "Recipient email addresses and email content", location: "Provider's region" },
  { name: "Sentry (if enabled)", purpose: "Error monitoring", data: "Technical error details; no API credentials", location: "United States / EU" },
];

export default function SubprocessorsPage() {
  return (
    <LegalPage
      path="/subprocessors"
      title="Subprocessors"
      lead="The service providers that help us run the service, and what they do with data."
      updated="2026-12-18"
      updatedLabel="18 December 2026"
      reviewNote="Template. Replace the 'configure' rows with real providers, entities and regions; confirm transfer mechanisms (SCCs) for each."
      summary={SUMMARY}
      toc={TOC}
    >
      <p>
        A subprocessor is a third party that processes personal data on our behalf. This list supports our{" "}
        <Link href="/dpa">data processing agreement</Link> and <Link href="/privacy">privacy policy</Link>.
      </p>

      <h2 id="list">Current subprocessors</h2>
      <table>
        <thead>
          <tr>
            <th scope="col">Provider</th>
            <th scope="col">Purpose</th>
            <th scope="col">Data</th>
            <th scope="col">Location</th>
          </tr>
        </thead>
        <tbody>
          {ROWS.map((r) => (
            <tr key={r.name}>
              <td>{r.name}</td>
              <td>{r.purpose}</td>
              <td>{r.data}</td>
              <td>{r.location}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2 id="changes">Changes to this list</h2>
      <p>
        We update this page at least 30 days before a new subprocessor starts processing customer data. Customers who
        have signed our DPA can object to a new subprocessor on reasonable data protection grounds by emailing us
        within that period.
      </p>

      <h2 id="contact">Questions</h2>
      <p>
        Email <a href={`mailto:${SITE.supportEmail}`}>{SITE.supportEmail}</a>.
      </p>
    </LegalPage>
  );
}
