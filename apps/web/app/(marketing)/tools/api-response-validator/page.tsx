import Link from "next/link";
import { ToolPage, toolMetadata } from "@/components/tools/tool-page";
import { ApiResponseValidator } from "@/components/tools/api-response-validator";
import { CodeBlock } from "@/components/marketing/code-block";

export const metadata = toolMetadata("api-response-validator");

export default function Page() {
  return (
    <ToolPage
      slug="api-response-validator"
      intro={
        <p>
          Paste an API response body and the JSON Schema it should satisfy. You get a clear pass or fail, and every
          missing field, type mismatch and unexpected field with its exact path, ready to copy into a bug report or export
          as JSON. Validation runs in your browser.
        </p>
      }
      cta="Want to validate API responses automatically on every scheduled check? Create a free monitoring workspace."
      explanation={
        <>
          <p>
            A status code of <code>200</code> only says the server answered. It does not say the body is what your client
            expects. Response validation closes that gap by checking the body against a schema, the same way a contract
            test would.
          </p>
          <ul>
            <li>
              <strong>PASS</strong> means no schema rule failed. It does not prove the values are correct, only that they
              have the expected shape, types and formats.
            </li>
            <li>
              <strong>Missing field</strong>: a property listed in <code>required</code> is absent. The path points to
              where the field should be, for example <code>$.created_at</code>.
            </li>
            <li>
              <strong>Type mismatch</strong>: the value has the wrong JSON type, such as <code>&quot;1499.00&quot;</code>{" "}
              (a string) where the schema expects a number. Clients that parse strictly will fail on this.
            </li>
            <li>
              <strong>Unexpected field</strong>: the response contains a field the schema does not define. Schemas only
              reject these when they set <code>additionalProperties: false</code>; with{" "}
              <em>Flag fields not in schema</em> on, the tool reports them anyway so you can spot leaked internal fields or
              undocumented additions.
            </li>
            <li>
              <strong>Invalid format</strong>, <strong>Value not allowed</strong> and <strong>Constraint failed</strong>{" "}
              cover <code>format</code>, <code>enum</code>/<code>const</code> and limits such as <code>minimum</code>,{" "}
              <code>pattern</code> or <code>minItems</code>.
            </li>
          </ul>
          <p>
            Each problem shows a dot path (<code>$.items[1].qty</code>) and a JSON Pointer (<code>/items/1/qty</code>).
            All problems are collected in one pass, so you can fix them together instead of one at a time.
          </p>
        </>
      }
      examples={
        <>
          <p>The sample response contains several realistic problems:</p>
          <CodeBlock
            language="text"
            code={`[Missing field]    $.created_at        Required field "created_at" is missing.
[Missing field]    $.items[1].qty      Required field "qty" is missing.
[Type mismatch]    $.total             Expected number but got string.
[Unexpected field] $.internal_notes    Field "internal_notes" is not defined in the schema.
[Invalid format]   $.customer.email    Value does not match format "email".`}
          />
          <p>
            In JavaScript you can run the same check in a test with Ajv:
          </p>
          <CodeBlock
            language="ts"
            code={`import Ajv2020 from "ajv/dist/2020";
import addFormats from "ajv-formats";

const ajv = new Ajv2020({ allErrors: true });
addFormats(ajv);
const validate = ajv.compile(schema);

const res = await fetch("https://api.example.com/orders/5531");
const body = await res.json();
if (!validate(body)) console.error(validate.errors);`}
          />
          <p>
            No schema yet? Create one from a known-good response with the{" "}
            <Link href="/tools/json-schema-generator">JSON Schema Generator</Link>.
          </p>
        </>
      }
    >
      <ApiResponseValidator />
    </ToolPage>
  );
}
