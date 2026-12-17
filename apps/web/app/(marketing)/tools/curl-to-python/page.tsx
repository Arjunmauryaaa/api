import Link from "next/link";
import { ToolPage, toolMetadata } from "@/components/tools/tool-page";
import { CurlConverter } from "@/components/tools/curl-converter";
import { CodeBlock } from "@/components/marketing/code-block";

export const metadata = toolMetadata("curl-to-python");

export default function Page() {
  return (
    <ToolPage
      slug="curl-to-python"
      intro={
        <p>
          Paste a cURL command and get Python code that makes the same request with the{" "}
          <code className="font-mono text-[0.92em]">requests</code> library: a headers dictionary, <code className="font-mono text-[0.92em]">json=</code>{" "}
          for JSON bodies, <code className="font-mono text-[0.92em]">data=</code> for form data, <code className="font-mono text-[0.92em]">files=</code>{" "}
          for multipart uploads, <code className="font-mono text-[0.92em]">auth=</code> for basic auth and a timeout. Options that cannot be converted
          are listed explicitly. Conversion happens in your browser.
        </p>
      }
      cta="Running this request from a cron job to see if the API is up? A free workspace checks it on a schedule and alerts you when it fails."
      explanation={
        <>
          <p>The converter maps curl options to <code>requests</code> arguments:</p>
          <table>
            <thead>
              <tr>
                <th>curl</th>
                <th>Python requests</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><code>-X</code></td>
                <td><code>requests.post(...)</code>, <code>requests.put(...)</code> and so on, or <code>requests.request(&quot;METHOD&quot;, ...)</code></td>
              </tr>
              <tr>
                <td><code>-H</code>, <code>-A</code>, <code>-e</code>, <code>-b</code></td>
                <td><code>headers=</code> dictionary</td>
              </tr>
              <tr>
                <td><code>-d</code> / <code>--json</code> with a JSON body</td>
                <td><code>json=payload</code>, with <code>true</code>/<code>false</code>/<code>null</code> rendered as <code>True</code>/<code>False</code>/<code>None</code></td>
              </tr>
              <tr>
                <td><code>-d</code> with form fields</td>
                <td><code>data=</code> dictionary (values are URL-decoded; requests encodes them again)</td>
              </tr>
              <tr>
                <td><code>-F name=value</code>, <code>-F file=@path</code></td>
                <td><code>files=</code>: plain fields as <code>(None, value)</code>, files as <code>open(path, &quot;rb&quot;)</code></td>
              </tr>
              <tr>
                <td><code>-u user:pass</code></td>
                <td><code>auth=(&quot;user&quot;, &quot;pass&quot;)</code></td>
              </tr>
              <tr>
                <td><code>-m</code></td>
                <td><code>timeout=</code> in seconds</td>
              </tr>
              <tr>
                <td><code>-k</code></td>
                <td><code>verify=False</code> (local testing only)</td>
              </tr>
            </tbody>
          </table>
          <h3>Why a timeout is always added</h3>
          <p>
            Neither curl nor requests has a default timeout, so a server that accepts the connection and never answers can block your program forever.
            When the command has no <code>-m</code>, the generated code uses <code>timeout=30</code> and a note says so. Change it to suit your API.
          </p>
          <h3>Unsupported and ignored options</h3>
          <p>
            Options such as <code>--proxy</code>, <code>--cert</code> or <code>--retry</code> change the request but are not converted, so they are
            listed under unsupported options. Output-only options such as <code>-s</code>, <code>-v</code> and <code>-o</code> are listed as ignored.
          </p>
        </>
      }
      examples={
        <>
          <p>A multipart upload with basic auth:</p>
          <CodeBlock
            language="bash"
            code={`curl -u reporter:YOUR_PASSWORD \\
  -F 'file=@report.pdf;type=application/pdf' \\
  -F 'client_id=42' \\
  https://api.example.com/v1/reports/upload`}
          />
          <p>becomes:</p>
          <CodeBlock
            language="python"
            code={`import requests

url = "https://api.example.com/v1/reports/upload"
files = {
    "file": ("report.pdf", open("report.pdf", "rb"), "application/pdf"),
    "client_id": (None, "42"),
}

response = requests.post(url, files=files, auth=("reporter", "YOUR_PASSWORD"), timeout=30)

print(response.status_code)
print(response.text)`}
          />
          <p>
            Need the same request in JavaScript? Use <Link href="/tools/curl-to-fetch">cURL to Fetch</Link>. If the call starts failing with status
            429, read <Link href="/resources/guides/what-is-http-429-error">what an HTTP 429 error means</Link> and how to retry with backoff.
          </p>
        </>
      }
    >
      <CurlConverter target="python" />
    </ToolPage>
  );
}
