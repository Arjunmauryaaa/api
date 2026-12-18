// LEGAL TEMPLATE: not legal advice. Have this reviewed by a lawyer before launch.
import Link from "next/link";
import { LegalPage } from "@/components/marketing/docs/legal-page";
import { pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Acceptable Use Policy",
  description: `What you may and may not monitor or do with ${SITE.name}, and what happens if the rules are broken.`,
  path: "/acceptable-use",
});

const TOC = [
  { id: "authorised", label: "Only monitor what you may" },
  { id: "not-allowed", label: "Not allowed" },
  { id: "fair-use", label: "Fair use of resources" },
  { id: "credentials", label: "Credentials and client data" },
  { id: "enforcement", label: "Enforcement" },
  { id: "report", label: "Reporting abuse" },
];

const SUMMARY = [
  "Only monitor APIs and sites you own or have permission to test.",
  "Never use the service to attack, overload, scan or break into anything.",
  "Don't try to get around plan limits, rate limits or our security controls.",
  "Store client credentials only with your client's permission.",
  "We may pause monitors or accounts that put others at risk.",
];

export default function AcceptableUsePage() {
  return (
    <LegalPage
      path="/acceptable-use"
      title="Acceptable use policy"
      lead="The rules that keep the service safe for you, your clients and everyone whose systems we check."
      updated="2026-12-18"
      updatedLabel="18 December 2026"
      reviewNote="Template. Check enforcement wording and notice periods against the terms of service."
      summary={SUMMARY}
      toc={TOC}
    >
      <p>
        This policy is part of our <Link href="/terms">terms of service</Link>. It applies to everyone who uses{" "}
        {SITE.name}, including team members and the free tools.
      </p>

      <h2 id="authorised">Only monitor what you may</h2>
      <p>
        You may only monitor endpoints that you own, or that the owner has authorised you to test (for example a
        client who has hired your agency). You are responsible for keeping that permission for as long as the monitor
        runs.
      </p>

      <h2 id="not-allowed">Not allowed</h2>
      <ul>
        <li>Load testing, stress testing or sending traffic intended to slow down, disrupt or take down any system.</li>
        <li>Port scanning, vulnerability scanning, brute-forcing logins or probing for weaknesses.</li>
        <li>Trying to reach private, internal or cloud-metadata addresses through monitors or the free tools.</li>
        <li>Using monitors to send spam, scrape content you have no right to, or trigger actions on third-party systems you don&apos;t control.</li>
        <li>Monitoring or storing unlawful content, or content that infringes others&apos; rights.</li>
        <li>Reselling or sharing accounts to get around plan limits, or creating many free accounts for the same purpose.</li>
        <li>Interfering with, reverse-engineering or testing the security of {SITE.name} itself, except under our responsible disclosure process on the <Link href="/security">security page</Link>.</li>
      </ul>

      <h2 id="fair-use">Fair use of resources</h2>
      <p>
        Plan limits describe normal use. Checks are run at the interval you choose, with timeouts and response-size
        limits. If an account&apos;s use harms the service for others, we will contact you first where we can.
      </p>

      <h2 id="credentials">Credentials and client data</h2>
      <ul>
        <li>Add API keys, tokens and passwords only with the permission of the system&apos;s owner. We encrypt them and never show them again.</li>
        <li>Prefer read-only, least-privilege credentials created for monitoring.</li>
        <li>Turn on response-body retention only if you are allowed to store what the API returns.</li>
      </ul>

      <h2 id="enforcement">Enforcement</h2>
      <p>
        If we believe this policy has been broken, we may pause the monitors involved, limit features, or suspend the
        account. Where the risk allows, we tell you first and give you a chance to fix the problem. Serious or repeated
        abuse can lead to account termination under the terms of service.
      </p>

      <h2 id="report">Reporting abuse</h2>
      <p>
        If you think {SITE.name} is being used against your systems, email{" "}
        <a href={`mailto:${SITE.supportEmail}`}>{SITE.supportEmail}</a> with the source details, times and target
        addresses. We investigate every report.
      </p>
    </LegalPage>
  );
}
