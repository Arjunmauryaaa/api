import Link from "next/link";
import { LegalPage } from "@/components/marketing/docs/legal-page";
import { pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Privacy Policy",
  description: `How ${SITE.name} collects, uses, stores and protects personal data, including data from monitored APIs and the free developer tools.`,
  path: "/privacy",
});

const TOC = [
  { id: "data-we-collect", label: "Data we collect" },
  { id: "free-tools", label: "The free tools" },
  { id: "how-we-use", label: "How we use data" },
  { id: "processors", label: "Service providers" },
  { id: "retention", label: "Retention" },
  { id: "rights", label: "Your rights" },
  { id: "security", label: "Security" },
  { id: "transfers", label: "International transfers" },
  { id: "children", label: "Children" },
  { id: "changes", label: "Changes to this policy" },
  { id: "contact", label: "Contact" },
];

const SUMMARY = [
    "We collect only what we need to run the service: your account, your workspace configuration and check results.",
    "Credentials you add to monitors are encrypted at rest, never shown again and never written to logs.",
    "Browser-only free tools never send your input to us; the two checker tools do not store request or response contents.",
    "No advertising cookies, no selling of personal data.",
    "You can ask to access, correct, export or delete your personal data at any time.",
];

export default function PrivacyPage() {
  return (
    <LegalPage
      path="/privacy"
      title="Privacy policy"
      lead="What personal data we collect when you use the website, the free tools and the monitoring service, why, and the choices you have."
      updated="2026-12-17"
      updatedLabel="17 December 2026"
      reviewNote="Template: to be reviewed by legal counsel before launch. This document describes our intended practices in plain language and is not yet a final legal text."
      summary={SUMMARY}
      toc={TOC}
    >

            <p>
              This policy explains what personal data {SITE.name} (&ldquo;we&rdquo;, &ldquo;us&rdquo;) collects when
              you use our website, free tools and monitoring service, why we collect it, and the choices you have. We
              aim to collect as little as we need to run the service.
            </p>

            <h2 id="data-we-collect">Data we collect</h2>
            <h3>Account data</h3>
            <p>
              Your name, email address, a hashed password, your workspace name, team membership and role, and records of
              sign-ins (time and IP address) used for security.
            </p>
            <h3>Workspace data</h3>
            <p>
              The clients, projects and monitors you create: names, monitored URLs, request methods, headers, bodies,
              intervals and assertions; notification settings; webhook endpoints; and reports you generate or share.
            </p>
            <h3>Monitoring results</h3>
            <p>
              For each check we store metadata such as time, status code, response time and timing breakdown, response
              size, pass or fail, and the failure reason. Where an assertion fails, we may store the part of the
              response needed to explain the failure (for example, the path and value that did not match). Incidents and
              their timelines are stored as well.
            </p>
            <h3>Credentials</h3>
            <p>
              API keys, tokens and passwords you add to monitors are encrypted at rest. They are used only to perform
              your checks, are never displayed again after you save them, and are never written to logs.
            </p>
            <h3>Contact form messages</h3>
            <p>
              If you contact us, we receive your name, email, optional company name and your message, and use them only
              to reply.
            </p>
            <h3>Billing</h3>
            <p>
              Payments are handled by a payment processor. We receive billing contact details, plan, and payment status,
              but not your full card number.
            </p>
            <h3>Cookies</h3>
            <p>
              We use a small number of strictly necessary cookies to keep you signed in and protect forms. We do not use
              advertising cookies. See the <Link href="/cookies">cookie policy</Link>.
            </p>

            <h2 id="free-tools">The free tools</h2>
            <p>
              Tools labelled &ldquo;Runs in your browser&rdquo; (for example the JSON formatter, JSON diff, JWT decoder
              and cron parser) process your input locally in your browser. The input is not sent to our servers.
            </p>
            <p>
              Tools labelled &ldquo;Sent through our secure checker&rdquo; (the API status checker and response time
              checker) send the request you configure to our server, which performs it and returns the result. We do not
              store the request or response contents. Like any web server, our infrastructure processes your IP address
              and basic request metadata, which we use for rate limiting and abuse prevention. Do not paste production
              secrets into any online tool, including ours.
            </p>

            <h2 id="how-we-use">How we use data</h2>
            <ul>
              <li>To provide the service: run checks, open incidents, send notifications and produce reports.</li>
              <li>To secure the service: authenticate users, prevent abuse, rate limit, and investigate incidents.</li>
              <li>To communicate with you: service emails such as verification, password resets and alerts, and replies to your messages.</li>
              <li>To bill you for paid plans.</li>
              <li>To comply with legal obligations.</li>
            </ul>
            <p>
              We do not sell personal data, and we do not use your monitored data or responses to train AI models.
            </p>

            <h2 id="processors">Service providers</h2>
            <p>
              We use a limited number of providers to run the service, such as hosting and database infrastructure, email
              delivery and payment processing. They process data on our behalf, under contracts that restrict its use to
              providing their service to us. The current list is on our <Link href="/subprocessors">subprocessors</Link>{" "}
              page, and our <Link href="/dpa">data processing agreement</Link> covers data you put into the service.
            </p>

            <h2 id="retention">Retention</h2>
            <ul>
              <li>Check history is retained for the period included in your plan, then deleted or aggregated.</li>
              <li>Account and workspace data is kept while your account is active.</li>
              <li>
                When you delete your account or workspace (Settings → Security &amp; data), it is hidden and its checks stop
                immediately, and it is permanently erased after 7 days, except where we must keep records (for example
                invoices) by law.
              </li>
              <li>Contact form messages are kept as long as needed to handle your request.</li>
            </ul>

            <h2 id="rights">Your rights</h2>
            <p>
              Depending on where you live, data protection laws such as the EU and UK General Data Protection Regulation
              (GDPR) and India&apos;s Digital Personal Data Protection Act, 2023 may give you rights to access, correct,
              delete or export your personal data, to object to or restrict certain processing, to withdraw consent, and
              to complain to a data protection authority. Workspace owners can download a copy of their workspace data
              and delete their account themselves under Settings → Security &amp; data. For anything else, email{" "}
              <a href={`mailto:${SITE.supportEmail}`}>{SITE.supportEmail}</a>. We may need to verify your identity
              before acting on a request.
            </p>
            <p>
              If you are a client of an agency that uses {SITE.name}, the agency decides what is monitored and shared.
              Please contact the agency first; we will assist them in responding.
            </p>

            <h2 id="security">Security</h2>
            <p>
              We use encryption in transit (TLS), encrypt stored credentials, restrict access to production systems, and
              apply rate limiting and other safeguards. No system is perfectly secure; read more on our{" "}
              <Link href="/security">security page</Link>.
            </p>

            <h2 id="transfers">International transfers</h2>
            <p>
              Our infrastructure and providers may process data in countries other than yours. Where required, we use
              appropriate safeguards for such transfers.
            </p>

            <h2 id="children">Children</h2>
            <p>The service is intended for businesses and professionals and is not directed at children.</p>

            <h2 id="changes">Changes to this policy</h2>
            <p>
              We will update this page when our practices change and, for material changes, notify account owners by
              email before they take effect.
            </p>

            <h2 id="contact">Contact</h2>
            <p>
              Questions about privacy: <a href={`mailto:${SITE.supportEmail}`}>{SITE.supportEmail}</a> or our{" "}
              <Link href="/contact">contact form</Link>.
            </p>
    </LegalPage>
  );
}
