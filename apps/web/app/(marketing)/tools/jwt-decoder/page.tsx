import Link from "next/link";
import { ToolPage, toolMetadata } from "@/components/tools/tool-page";
import { JwtDecoderTool } from "@/components/tools/jwt-decoder";
import { CodeBlock } from "@/components/marketing/code-block";

export const metadata = toolMetadata("jwt-decoder");

export default function Page() {
  return (
    <ToolPage
      slug="jwt-decoder"
      intro={
        <p>
          Paste a JSON Web Token to read its header and payload, see the <code className="font-mono text-[0.92em]">exp</code>,{" "}
          <code className="font-mono text-[0.92em]">iat</code> and <code className="font-mono text-[0.92em]">nbf</code> claims as readable dates, and
          check whether it has expired. Decoding happens entirely in your browser; the token is never sent to a server. This tool does not verify the
          signature.
        </p>
      }
      cta="Monitoring an API that needs a bearer token? Store the credential encrypted in a free workspace and get alerted when checks start returning 401."
      explanation={
        <>
          <p>
            A signed JWT (a JWS in compact form) has three base64url-encoded parts separated by dots: <strong>header.payload.signature</strong>.
          </p>
          <ul>
            <li>
              The <strong>header</strong> is JSON that names the signing algorithm (<code>alg</code>, such as <code>HS256</code> or{" "}
              <code>RS256</code>) and often a key ID (<code>kid</code>).
            </li>
            <li>
              The <strong>payload</strong> is JSON containing claims: registered ones such as <code>iss</code>, <code>sub</code>, <code>aud</code>{" "}
              and <code>exp</code>, plus any custom claims the issuer adds.
            </li>
            <li>
              The <strong>signature</strong> proves the header and payload were produced by someone holding the signing key and have not been
              altered.
            </li>
          </ul>
          <h3>Decoding is not verifying</h3>
          <p>
            Base64url is an encoding, not encryption: anyone with the token can read its payload, which is why tokens should never contain secrets.
            Reading the payload tells you nothing about whether the token is genuine. A server must verify the signature with the correct key, check
            that <code>alg</code> is one it expects (never <code>none</code>), and validate <code>exp</code>, <code>nbf</code>, <code>iss</code> and{" "}
            <code>aud</code> before trusting any claim.
          </p>
          <h3>Expiry status</h3>
          <p>
            Time claims are numbers of seconds since 1970-01-01 UTC. The status compares <code>exp</code> and <code>nbf</code> with your device&apos;s
            clock: <em>expired</em>, <em>not valid yet</em>, <em>valid for</em> a remaining duration, or <em>no exp claim</em>. Servers often allow a
            small clock skew of a minute or two, so a token that just expired here may still be accepted briefly elsewhere.
          </p>
          <h3>Common decode errors</h3>
          <ul>
            <li>
              <strong>Wrong number of parts</strong>: a signed JWT has exactly two dots. Five parts means an encrypted JWE, which cannot be read
              without the key.
            </li>
            <li>
              <strong>Invalid base64url</strong>: the token was truncated or contains characters such as spaces or quotes from copying.
            </li>
            <li>
              <strong>Not JSON</strong>: the part decodes but is not a JSON object, so it is not a standard JWT.
            </li>
          </ul>
        </>
      }
      examples={
        <>
          <p>A typical access-token payload looks like this:</p>
          <CodeBlock
            language="json"
            code={`{
  "iss": "https://auth.example.com",
  "sub": "user_8421",
  "aud": "api.example.com",
  "iat": 1765843200,
  "exp": 1765846800,
  "scope": "projects:read monitors:write"
}`}
          />
          <p>
            Here <code>exp − iat = 3600</code>, so the token is valid for one hour after it was issued. If requests using it fail with{" "}
            <Link href="/tools/http-status-code-lookup">401 Unauthorized</Link>, an expired <code>exp</code> is the first thing to check. To send the
            token in a test request, use the <Link href="/tools/api-status-checker">API Status Checker</Link> with a test credential, not a
            production one.
          </p>
        </>
      }
    >
      <JwtDecoderTool />
    </ToolPage>
  );
}
