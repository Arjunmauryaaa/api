import Link from "next/link";
import { LegalPage } from "@/components/marketing/docs/legal-page";
import { pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Cookie Policy",
  description: `${SITE.name} uses only strictly necessary cookies for sign-in and security. No advertising or cross-site tracking cookies.`,
  path: "/cookies",
});

const TOC = [
  { id: "what-we-use", label: "Cookies we use" },
  { id: "what-we-dont", label: "What we don't use" },
  { id: "consent", label: "Why there is no cookie banner" },
  { id: "control", label: "Controlling cookies" },
  { id: "contact", label: "Contact" },
];

const SUMMARY = [
    "We use only strictly necessary cookies: to keep you signed in and to protect forms.",
    "No advertising cookies, no cross-site tracking and no social media pixels.",
    "Some free-tool preferences may live in your browser's local storage and never reach us.",
    "Blocking cookies only affects signing in; public pages and free tools keep working.",
];

export default function CookiesPage() {
  return (
    <LegalPage
      path="/cookies"
      title="Cookie policy"
      lead="Which cookies we set, why, and why you will not see a cookie banner here."
      updated="2026-12-17"
      updatedLabel="17 December 2026"
      notice="Template: to be reviewed by legal counsel before launch. Cookie names below are descriptive and will be replaced with the exact names used in production."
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
              If we ever add optional analytics or other non-essential cookies, we will update this policy first and ask
              for your consent where the law requires it.
            </p>

            <h2 id="consent">Why there is no cookie banner</h2>
            <p>
              Strictly necessary cookies do not require consent under most cookie laws, because the service cannot work
              without them. Since we do not use any other cookies, we do not show a consent banner.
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
