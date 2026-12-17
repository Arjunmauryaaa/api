import Link from "next/link";
import { ToolPage, toolMetadata } from "@/components/tools/tool-page";
import { CurlConverter } from "@/components/tools/curl-converter";
import { CodeBlock } from "@/components/marketing/code-block";

export const metadata = toolMetadata("curl-to-fetch");

export default function Page() {
  return (
    <ToolPage
      slug="curl-to-fetch"
      intro={
        <p>
          Paste a cURL command, for example one copied from your browser&apos;s developer tools or an API&apos;s documentation, and get equivalent
          JavaScript <code className="font-mono text-[0.92em]">fetch</code> code with async/await. The converter understands shell quoting, line
          continuations from bash and Windows cmd, headers, JSON and form bodies, multipart uploads and basic auth, and it tells you exactly which
          options it could not convert. Everything runs in your browser.
        </p>
      }
      cta="Want this request checked every few minutes, with alerts when it fails or returns the wrong data? Monitor it with a free workspace."
      explanation={
        <>
          <p>
            The output is a single <code>fetch()</code> call followed by code that reads the response. The converter maps curl options to fetch
            options as follows:
          </p>
          <table>
            <thead>
              <tr>
                <th>curl</th>
                <th>fetch</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><code>-X, --request</code></td>
                <td><code>method</code> (GET is omitted because it is the default)</td>
              </tr>
              <tr>
                <td><code>-H, --header</code>, <code>-A</code>, <code>-e</code>, <code>-b</code></td>
                <td><code>headers</code> object (User-Agent, Referer and Cookie for the last three)</td>
              </tr>
              <tr>
                <td><code>-d, --data-raw, --data-binary, --json</code></td>
                <td><code>body</code>: <code>JSON.stringify(...)</code> for JSON, <code>URLSearchParams</code> for form data, otherwise a string</td>
              </tr>
              <tr>
                <td><code>-F, --form</code></td>
                <td>a <code>FormData</code> object; file fields get a placeholder <code>Blob</code> you replace with real file contents</td>
              </tr>
              <tr>
                <td><code>-u, --user</code></td>
                <td>an <code>Authorization: Basic</code> header built with <code>btoa()</code></td>
              </tr>
              <tr>
                <td><code>-G, --get</code></td>
                <td>data is appended to the URL as a query string</td>
              </tr>
              <tr>
                <td><code>-m, --max-time</code></td>
                <td><code>signal: AbortSignal.timeout(ms)</code></td>
              </tr>
              <tr>
                <td><code>-I, --head</code></td>
                <td><code>method: &quot;HEAD&quot;</code></td>
              </tr>
            </tbody>
          </table>
          <h3>Unsupported, ignored and notes</h3>
          <p>
            <strong>Unsupported options</strong> change the request in curl but have no fetch equivalent (for example <code>--proxy</code>,{" "}
            <code>--cert</code> or <code>--retry</code>); they are listed so you know the generated code behaves differently.{" "}
            <strong>Ignored options</strong> such as <code>-s</code>, <code>-v</code> or <code>-o</code> only affect curl&apos;s terminal output.{" "}
            <strong>Notes</strong> explain behavioural differences, for instance that fetch follows redirects by default while curl only does with{" "}
            <code>-L</code>, and that browsers refuse to let scripts set headers such as <code>Cookie</code> or <code>Referer</code>.
          </p>
          <h3>Browser vs Node.js</h3>
          <p>
            The generated code runs in modern browsers and in Node.js 18 and later, which include <code>fetch</code>, <code>FormData</code> and{" "}
            <code>AbortSignal.timeout</code>. In a browser, the target API must also allow your origin through CORS; curl has no such restriction, so a
            request that works in curl can still be blocked in the browser. If you need to check whether an endpoint responds at all, try the{" "}
            <Link href="/tools/api-status-checker">API Status Checker</Link>.
          </p>
        </>
      }
      examples={
        <>
          <p>A JSON POST with a bearer token and a 10 second timeout:</p>
          <CodeBlock
            language="bash"
            code={`curl -X POST https://api.example.com/v1/projects \\
  -H 'Authorization: Bearer YOUR_TOKEN' \\
  -H 'Content-Type: application/json' \\
  -d '{"name": "Client portal"}' -m 10`}
          />
          <p>becomes:</p>
          <CodeBlock
            language="javascript"
            code={`const response = await fetch("https://api.example.com/v1/projects", {
  method: "POST",
  headers: {
    "Authorization": "Bearer YOUR_TOKEN",
    "Content-Type": "application/json",
  },
  body: JSON.stringify({
    "name": "Client portal"
  }),
  signal: AbortSignal.timeout(10000),
});

const text = await response.text();
console.log(response.status, text);`}
          />
          <p>
            Converting the same command for a Python service? Use <Link href="/tools/curl-to-python">cURL to Python</Link>. To check the JSON the
            endpoint returns, paste it into the <Link href="/tools/json-formatter">JSON Formatter</Link>.
          </p>
        </>
      }
    >
      <CurlConverter target="fetch" />
    </ToolPage>
  );
}
