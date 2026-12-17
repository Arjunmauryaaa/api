import Link from "next/link";
import { CodeBlock } from "@/components/marketing/code-block";
import { OpenApiViewer } from "@/components/tools/openapi-viewer";
import { ToolPage, toolMetadata } from "@/components/tools/tool-page";

export const metadata = toolMetadata("openapi-viewer");

export default function Page() {
  return (
    <ToolPage
      slug="openapi-viewer"
      intro={
        <p>
          Paste or upload an OpenAPI 3.0 or 3.1 document in JSON or YAML and browse it as a readable reference: endpoints
          grouped by tag, parameters, request bodies, responses by status code and the component schemas they use. The
          document is parsed in your browser; nothing is uploaded, no remote references are fetched and nothing in the
          spec is executed.
        </p>
      }
      cta="Reviewing a client's API spec? Monitor its endpoints and validate every response against these schemas with a free workspace."
      explanation={
        <>
          <p>
            The viewer first checks the basic structure: an <code>openapi</code> field starting with <code>3.</code>, an{" "}
            <code>info</code> object with <code>title</code> and <code>version</code>, and a <code>paths</code> object.
            Errors stop rendering and tell you what is missing; smaller issues (for example a path that does not start with{" "}
            <code>/</code> or an operation without <code>responses</code>) are listed as warnings while the rest of the
            document is still shown. This is not a full validator against the OpenAPI meta-schema.
          </p>
          <ul>
            <li>
              <strong>Tags.</strong> Operations are grouped by their tags, in the order declared in the top-level{" "}
              <code>tags</code> list. An operation with several tags appears in each group; untagged operations are listed
              under <em>Untagged</em>.
            </li>
            <li>
              <strong>Parameters.</strong> Path-level parameters are merged with operation-level ones; an operation
              parameter with the same name and location overrides the path-level one, as the specification requires. Path
              parameters are always required.
            </li>
            <li>
              <strong>References.</strong> Local references such as <code>#/components/schemas/Order</code> are resolved
              and linked to the schema&apos;s section. Circular references (a <code>Customer</code> that refers to another{" "}
              <code>Customer</code>) are detected and shown as links instead of being expanded forever. References to
              other files or URLs are shown as unresolved text.
            </li>
            <li>
              <strong>Deep links.</strong> Every operation and schema has an anchor. Use the link button to copy a URL that
              opens this page at that item (paste the same spec again to view it).
            </li>
          </ul>
          <p>
            Swagger 2.0 documents (<code>swagger: &quot;2.0&quot;</code>) are detected and rejected with a message, because
            their structure differs from OpenAPI 3. Convert them first, for example with the open-source{" "}
            <code>swagger2openapi</code> tool.
          </p>
        </>
      }
      examples={
        <>
          <p>The smallest valid OpenAPI 3.1 document with one endpoint looks like this:</p>
          <CodeBlock
            language="yaml"
            code={`openapi: 3.1.0
info:
  title: Status API
  version: 1.0.0
paths:
  /health:
    get:
      summary: Health check
      responses:
        "200":
          description: Service is healthy`}
          />
          <p>
            Load the sample spec in the tool to see tags, a shared <code>$ref</code> parameter, a reusable error response
            and a self-referencing schema. To compare two versions of a spec or of a response, use{" "}
            <Link href="/tools/json-diff">JSON Diff</Link>, and read{" "}
            <Link href="/resources/guides/how-to-detect-breaking-api-changes">how to detect breaking API changes</Link>.
          </p>
        </>
      }
    >
      <OpenApiViewer />
    </ToolPage>
  );
}
