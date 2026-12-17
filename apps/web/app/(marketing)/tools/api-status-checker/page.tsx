import Link from "next/link";
import { CodeBlock } from "@/components/marketing/code-block";
import { ApiStatusChecker } from "@/components/tools/api-status-checker";
import { ToolPage, toolMetadata } from "@/components/tools/tool-page";

export const metadata = toolMetadata("api-status-checker");

export default function Page() {
  return (
    <ToolPage
      slug="api-status-checker"
      intro={
        <p>
          Send a single request to a public API endpoint and see exactly what came back: the status code, how long each
          phase of the connection took, the response headers and the body. The request is made by our server, so it shows
          how the endpoint behaves from outside your network, and you can copy it as a cURL command to reproduce it.
        </p>
      }
      cta="Checking this endpoint by hand? Monitor it every five minutes with a free workspace and get alerted when it fails."
      explanation={
        <>
          <p>
            <strong>Reachable / Failed.</strong> A check is marked reachable when the server returned a response with a
            2xx or 3xx status within the timeout. A 4xx or 5xx response is marked failed even though the server answered,
            because a client calling this endpoint would receive an error. If no response arrived at all (DNS failure,
            refused connection, TLS error or timeout), there is no status code and the error type explains where the
            request stopped.
          </p>
          <h3>Timing breakdown</h3>
          <ul>
            <li>
              <strong>DNS lookup</strong>: resolving the host name to an IP address.
            </li>
            <li>
              <strong>TCP connect</strong>: opening the connection to the server.
            </li>
            <li>
              <strong>TLS handshake</strong>: negotiating HTTPS. Not applicable to plain http:// URLs.
            </li>
            <li>
              <strong>Time to first byte</strong>: from sending the request until the first byte of the response. This is
              usually dominated by the server&apos;s own processing time.
            </li>
            <li>
              <strong>Total</strong>: the whole request including downloading the body.
            </li>
          </ul>
          <p>
            A phase shows <em>not available</em> when the checker could not measure it, for example when a connection was
            reused or the request failed before that phase. We never estimate missing values.
          </p>
          <h3>How the checker works and what it does not do</h3>
          <ul>
            <li>Requests run from our server in a single region, shown with each result. Latency from other parts of the world will differ.</li>
            <li>
              Private and internal destinations are blocked: localhost, private IP ranges, link-local and cloud metadata
              addresses are refused.
            </li>
            <li>Requests are rate-limited per visitor to prevent abuse. If you hit the limit, wait a minute.</li>
            <li>We do not store the request or the response. Large bodies are truncated before they are returned to you.</li>
            <li>
              Header values you type (including Authorization) are sent only to our checker, which uses them to make this one request.
              Still, use test credentials, not production secrets.
            </li>
          </ul>
        </>
      }
      examples={
        <>
          <p>
            <strong>Health endpoint.</strong> <code>GET https://api.example.com/health</code> returning <code>200</code>{" "}
            with a small JSON body is the classic uptime check. If it returns <code>503</code>, the service is up but
            reporting itself unhealthy, which is different from a timeout where nothing answered.
          </p>
          <p>
            <strong>Authenticated endpoint.</strong> Add an <code>Authorization: Bearer &lt;test token&gt;</code> header.
            A <code>401</code> means the token was missing or invalid; a <code>403</code> means it was valid but lacks
            permission. The JWT Decoder can show when a token expires.
          </p>
          <p>
            <strong>Reproduce it locally.</strong> Use <em>Copy as cURL</em> to get the equivalent command:
          </p>
          <CodeBlock
            language="bash"
            code={`curl -H 'Accept: application/json' \\\n  --max-time 10 \\\n  https://httpbin.org/get`}
          />
          <p>
            If you need to see how the endpoint behaves over several requests rather than one, use the{" "}
            <Link href="/tools/response-time-checker">API Response Time Checker</Link>.
          </p>
        </>
      }
    >
      <ApiStatusChecker />
    </ToolPage>
  );
}
