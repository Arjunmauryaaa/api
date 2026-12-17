import Link from "next/link";
import { ToolPage, toolMetadata } from "@/components/tools/tool-page";
import { JsonValidator } from "@/components/tools/json-validator";
import { CodeBlock } from "@/components/marketing/code-block";

export const metadata = toolMetadata("json-validator");

export default function Page() {
  return (
    <ToolPage
      slug="json-validator"
      intro={
        <p>
          Check that JSON is well formed, validate it against a JSON Schema (draft 2020-12, with formats such as email
          and date-time), or compare it with an expected example to see which keys are missing, unexpected or matching.
          Validation runs locally in your browser.
        </p>
      }
      cta="Want this check to run on your API every few minutes? Add the schema to a monitor in a free workspace."
      explanation={
        <>
          <p>The validator has three modes, each answering a different question:</p>
          <ul>
            <li>
              <strong>Syntax</strong>: is this valid JSON? Errors report the line and column of the first problem.
            </li>
            <li>
              <strong>JSON Schema</strong>: does the data satisfy a contract? Validation uses Ajv with the draft
              2020-12 dialect and reports every problem, not only the first.
            </li>
            <li>
              <strong>Expected example</strong>: does the data have the same shape as a known-good sample? No schema
              needed; values are ignored and only keys and JSON types are compared.
            </li>
          </ul>
          <p>Each schema problem is reported with its location in two notations:</p>
          <ul>
            <li>
              A <strong>dot path</strong> such as <code>$.data[1].created_at</code>, easy to read and to use in JavaScript.
            </li>
            <li>
              A <strong>JSON Pointer</strong> (RFC 6901) such as <code>/data/1/created_at</code>, the notation JSON
              Schema tools and JSON Patch use.
            </li>
          </ul>
          <p>
            Problem types: <strong>Missing field</strong> (a <code>required</code> property is absent),{" "}
            <strong>Type mismatch</strong> (for example a string where the schema expects an integer),{" "}
            <strong>Unexpected field</strong> (rejected by <code>additionalProperties: false</code>, or flagged because the
            schema does not define it when &quot;Flag fields not in schema&quot; is on), <strong>Invalid format</strong>{" "}
            (email, date-time, uri, uuid and others), <strong>Value not allowed</strong> (<code>enum</code> or{" "}
            <code>const</code>) and <strong>Constraint failed</strong> for everything else, such as <code>minimum</code>,{" "}
            <code>pattern</code> or <code>minItems</code>.
          </p>
          <p>
            Schemas that reference remote URLs with <code>$ref</code> are not fetched; inline the referenced definitions
            under <code>$defs</code> instead. Local references such as <code>#/$defs/User</code> work.
          </p>
        </>
      }
      examples={
        <>
          <p>Comparing an expected example with an actual response:</p>
          <CodeBlock language="json" title="Expected" code={`{"userId": 101, "name": "Arjun"}`} />
          <CodeBlock language="json" title="Actual" code={`{"id": 101, "name": "Arjun"}`} />
          <p>
            Result: <strong>Missing</strong> <code>$.userId</code>, <strong>Unexpected</strong> <code>$.id</code>,{" "}
            <strong>Matching</strong> <code>$.name</code>. This is the classic sign of a renamed field, one of the most
            common breaking API changes.
          </p>
          <p>A minimal schema that would catch the same problem permanently:</p>
          <CodeBlock
            language="json"
            code={`{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "required": ["userId", "name"],
  "properties": {
    "userId": { "type": "integer" },
    "name": { "type": "string" }
  }
}`}
          />
          <p>
            Don&apos;t have a schema? Generate a first draft from a real response with the{" "}
            <Link href="/tools/json-schema-generator">JSON Schema Generator</Link>, then tighten it by hand.
          </p>
        </>
      }
    >
      <JsonValidator />
    </ToolPage>
  );
}
