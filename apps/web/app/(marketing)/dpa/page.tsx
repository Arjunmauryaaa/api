// LEGAL TEMPLATE: not legal advice. A DPA is a contract: the owner must have it reviewed by a lawyer,
// attach the right Standard Contractual Clauses / UK addendum, and decide how customers sign it.
import Link from "next/link";
import { LegalPage } from "@/components/marketing/docs/legal-page";
import { pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Data Processing Agreement",
  description: `The data processing agreement (DPA) for customers who use ${SITE.name} to process personal data, including GDPR and DPDP Act terms.`,
  path: "/dpa",
});

const TOC = [
  { id: "scope", label: "1. Scope and roles" },
  { id: "instructions", label: "2. Processing on your instructions" },
  { id: "details", label: "3. Details of processing" },
  { id: "security", label: "4. Security measures" },
  { id: "subprocessors", label: "5. Subprocessors" },
  { id: "assistance", label: "6. Assistance and data subject requests" },
  { id: "breach", label: "7. Personal data breaches" },
  { id: "transfers", label: "8. International transfers" },
  { id: "deletion", label: "9. Return and deletion" },
  { id: "audits", label: "10. Audits" },
  { id: "signing", label: "11. Signing this DPA" },
];

const SUMMARY = [
  "You decide what data goes into the service; we process it only to run the service for you.",
  "Our staff and subprocessors are bound to confidentiality and security obligations.",
  "We tell you without undue delay, and within 72 hours, if a breach affects your data.",
  "You can export your data any time and delete it; deleted data is erased within 7 days.",
  "This DPA forms part of the terms of service for paid and free accounts.",
];

export default function DpaPage() {
  return (
    <LegalPage
      path="/dpa"
      title="Data processing agreement"
      lead="How we process personal data on behalf of customers, in line with the GDPR, UK GDPR and India's DPDP Act."
      updated="2026-12-18"
      updatedLabel="18 December 2026"
      reviewNote="Template. Attach EU SCCs (Module 2/3) and the UK IDTA addendum, confirm liability caps match the terms, set the governing law, and decide on click-through vs countersigned execution."
      summary={SUMMARY}
      toc={TOC}
    >
      <p>
        This data processing agreement (&quot;DPA&quot;) applies when you (the &quot;customer&quot;) use {SITE.name}
        to process personal data. It forms part of our <Link href="/terms">terms of service</Link>. If they conflict on
        data protection, this DPA wins.
      </p>

      <h2 id="scope">1. Scope and roles</h2>
      <p>
        For personal data inside your workspace (for example client contact details, team member emails, and API
        responses you choose to retain), you are the controller (or &quot;data fiduciary&quot; under India&apos;s
        Digital Personal Data Protection Act, 2023) and we are your processor. For account, billing and website data,
        we are an independent controller as described in our <Link href="/privacy">privacy policy</Link>.
      </p>

      <h2 id="instructions">2. Processing on your instructions</h2>
      <p>
        We process customer personal data only to provide, secure and support the service, following your documented
        instructions: the terms, this DPA and your use and configuration of the service. If we believe an instruction
        breaks data protection law, we will tell you.
      </p>

      <h2 id="details">3. Details of processing</h2>
      <table>
        <tbody>
          <tr>
            <th scope="row">Subject matter</th>
            <td>API and uptime monitoring, alerting and reporting.</td>
          </tr>
          <tr>
            <th scope="row">Duration</th>
            <td>For as long as you use the service, plus up to 7 days after deletion.</td>
          </tr>
          <tr>
            <th scope="row">Data subjects</th>
            <td>Your team members, your clients&apos; contacts, and any individuals whose data appears in monitored API responses you choose to retain.</td>
          </tr>
          <tr>
            <th scope="row">Categories of data</th>
            <td>Names, email addresses, IP addresses in sign-in logs, and contents of monitored responses where retention is turned on.</td>
          </tr>
          <tr>
            <th scope="row">Special categories</th>
            <td>None intended. Do not monitor endpoints that return special-category data with body retention turned on.</td>
          </tr>
        </tbody>
      </table>

      <h2 id="security">4. Security measures</h2>
      <ul>
        <li>Encryption in transit (TLS) and encryption at rest for stored API credentials and two-step verification secrets.</li>
        <li>Response bodies are not stored unless you turn on retention for the workspace.</li>
        <li>Role-based access, client-scoped permissions, audit logs, optional two-step verification and session management.</li>
        <li>Access by our staff is limited to what is needed to run and support the service, and is logged.</li>
        <li>Backups, monitoring and a documented incident response process. See our <Link href="/security">security page</Link>.</li>
      </ul>

      <h2 id="subprocessors">5. Subprocessors</h2>
      <p>
        You authorise the subprocessors listed on our <Link href="/subprocessors">subprocessors page</Link>. We bind each
        one to data protection terms at least as protective as this DPA, remain responsible for them, and give at least
        30 days&apos; notice of changes so you can object on reasonable grounds.
      </p>

      <h2 id="assistance">6. Assistance and data subject requests</h2>
      <p>
        The service lets you access, correct, export and delete data yourself. If we receive a request from one of your
        data subjects, we will pass it to you and not answer it ourselves unless you ask us to. We will reasonably help
        with data protection impact assessments and consultations with authorities.
      </p>

      <h2 id="breach">7. Personal data breaches</h2>
      <p>
        We notify you without undue delay, and in any case within 72 hours, after becoming aware of a breach affecting
        your personal data, with the information you need to meet your own obligations, and we take reasonable steps to
        contain it.
      </p>

      <h2 id="transfers">8. International transfers</h2>
      <p>
        Where personal data from the EEA, UK or Switzerland is transferred to a country without an adequacy decision,
        the EU Standard Contractual Clauses (and the UK addendum where relevant) apply and are incorporated by
        reference.
      </p>

      <h2 id="deletion">9. Return and deletion</h2>
      <p>
        You can export workspace data at any time from Settings → Security &amp; data. When you delete a workspace or
        account, the data is hidden and processing stops immediately, and it is permanently erased within 7 days,
        except records we must keep by law (such as invoices). Backups are overwritten on their normal cycle.
      </p>

      <h2 id="audits">10. Audits</h2>
      <p>
        On reasonable written request, no more than once a year, we will provide information needed to show compliance
        with this DPA, such as security documentation and answers to a reasonable questionnaire.
      </p>

      <h2 id="signing">11. Signing this DPA</h2>
      <p>
        This DPA applies automatically when you accept the terms of service. If you need a countersigned copy, email{" "}
        <a href={`mailto:${SITE.supportEmail}`}>{SITE.supportEmail}</a> with your company&apos;s legal name and address.
      </p>
    </LegalPage>
  );
}
