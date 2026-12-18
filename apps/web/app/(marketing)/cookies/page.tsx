import Link from "next/link";
import { LegalPage } from "@/components/marketing/docs/legal-page";
import { pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Cookie Policy",
  description: `${SITE.name} uses strictly necessary cookies for sign-in and security, and optional analytics only with your consent. No advertising or cross-site tracking.`,
  path: "/cookies",
});

const TOC = [
  { id: "what-we-use", label: "Cookies we use" },
  { id: "what-we-dont", label: "What we don't use" },
  { id: "consent", label: "Your choice" },
  { id: "control", label: "Controlling cookies" },
  { id: "contact", label: "Contact" },
];

const SUMMARY = [
    "Strictly necessary cookies keep you signed in and protect forms; they are always on.",
    "Optional analytics run only if you choose \"Allow analytics\", and you can change your mind any time.",
    "No advertising cookies, no cross-site tracking and no social media pixels.",
    "Some free-tool preferences may live in your browser's local storage and never reach us.",
    "Blocking cookies only affects signing in; public pages and free tools keep working.",
];

export default function CookiesPage() {
  return (
    <LegalPage
      path="/cookies"
      title="Cookie policy"
      lead="Which cookies we set, why, and how to change your choice."
      updated="2026-12-17"
      updatedLabel="17 December 2026"
      reviewNote="Template: to be reviewed by legal counsel before launch. Cookie names below are descriptive and will be replaced with the exact names used in production."
      summary={SUMMARY}
      toc={TOC}
    >

            <p>
              Cookies are small text files a website stores in your browser. {SITE.name} uses as few as possible: only
              those needed to sign you in and keep your account secure.
            </p>

            <h2 id="what-we-use">Cookies we use</h2>
            <table>
              <thead>
                <tr>
                  <th scope="col">Cookie</th>
                  <th scope="col">Purpose</th>
                  <th scope="col">Type</th>
                  <th scope="col">Duration</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td>Session cookie</td>
                  <td>Keeps you signed in to the dashboard. Set only after you sign in; HTTP-only and secure.</td>
                  <td>Strictly necessary</td>
                  <td>Until you sign out or the session expires</td>
                </tr>
                <tr>
                  <td>pb_consent</td>
                  <td>Remembers whether you allowed optional analytics, so we don&apos;t ask on every visit.</td>
                  <td>Strictly necessary</td>
                  <td>1 year</td>
                </tr>
                <tr>
                  <td>Analytics (only if you allow it)</td>
                  <td>Counts page views and the free tools used, without identifying you or tracking you across sites.</td>
                  <td>Optional</td>
                  <td>Up to 1 year</td>
                </tr>
                <tr>
                  <td>Security token</td>
                  <td>Protects forms and account actions against cross-site request forgery, where used.</td>
                  <td>Strictly necessary</td>
                  <td>Session</td>
                </tr>
              </tbody>
            </table>
            <p>
              Some preferences in the free tools (such as editor theme) may be kept in your browser&apos;s local storage.
              That data stays on your device and is not sent to us.
            </p>

            <h2 id="what-we-dont">What we don&apos;t use</h2>
            <ul>
              <li>No advertising cookies.</li>
              <li>No cross-site tracking or social media pixels.</li>
              <li>No selling or sharing of cookie data with third parties.</li>
            </ul>
            <p>
              If we add any other non-essential cookies, we will update this policy first and ask for your consent.
            </p>

            <h2 id="consent">Your choice</h2>
            <p>
              Strictly necessary cookies don&apos;t need consent, because the service can&apos;t work without them. Optional
              analytics are off until you choose &quot;Allow analytics&quot; in the cookie banner. To change your choice,
              use <strong>Cookie settings</strong> at the bottom of any page.
            </p>

            <h2 id="control">Controlling cookies</h2>
            <p>
              You can delete or block cookies in your browser settings. If you block the session cookie, you will not be
              able to sign in, but the public pages and free tools will continue to work.
            </p>

            <h2 id="contact">Contact</h2>
            <p>
              Questions: <a href={`mailto:${SITE.supportEmail}`}>{SITE.supportEmail}</a>. See also our{" "}
              <Link href="/privacy">privacy policy</Link>.
            </p>
    </LegalPage>
  );
}
