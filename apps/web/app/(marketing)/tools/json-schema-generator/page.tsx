import Link from "next/link";
import { ToolPage, toolMetadata } from "@/components/tools/tool-page";
import { JsonSchemaGenerator } from "@/components/tools/json-schema-generator";
import { CodeBlock } from "@/components/marketing/code-block";

export const metadata = toolMetadata("json-schema-generator");

export default function Page() {
  return (
    <ToolPage
      slug="json-schema-generator"
      intro={
        <p>
          Paste an example JSON document, such as a real API response, and get a JSON Schema (draft 2020-12) that
          describes it: types, nested objects, array items, required fields and common string formats. Use it as the
          first draft of an API contract. Generation happens in your browser.
        </p>
      }
      cta="Turn this schema into a check: a free workspace validates every scheduled response against it and alerts you when it fails."
      explanation={
        <>
          <p>The generator walks your example and applies these rules:</p>
          <ul>
            <li>
              <strong>Types.</strong> Whole numbers become <code>integer</code>, numbers with a fraction become{" "}
              <code>number</code>. If an array mixes both, the item type widens to <code>number</code>.
            </li>
            <li>
              <strong>Objects.</strong> Every key becomes an entry in <code>properties</code>. At the top level every
              observed key is listed in <code>required</code>.
            </li>
            <li>
              <strong>Arrays.</strong> All items are merged into one <code>items</code> schema. A key that appears in only
              some array items becomes optional (it is not added to <code>required</code>), unless you enable{" "}
              <em>Mark all fields required</em>. Items of different types produce a type list such as{" "}
              <code>{`["string", "null"]`}</code>. An empty array produces <code>{`"items": {}`}</code>, which allows
              anything.
            </li>
            <li>
              <strong>null.</strong> A value that is <code>null</code> in the example gets <code>{`"type": "null"`}</code>.
              That is almost never what you want; change it to the real type plus null, for example{" "}
              <code>{`["string", "null"]`}</code>.
            </li>
            <li>
              <strong>Formats.</strong> Strings that look like an email, RFC 3339 date-time, date, http(s) URI, UUID or IPv4
              address get a <code>format</code> keyword. Turn detection off if a value only looks like a format by
              coincidence.
            </li>
          </ul>
          <p>
            The &quot;Things to review&quot; list points at every place where the example was ambiguous. Treat the output as
            a starting point: add <code>enum</code> for fixed sets of values, <code>minimum</code> or{" "}
            <code>maxLength</code> where limits matter, and decide whether unknown fields should be rejected with{" "}
            <code>additionalProperties: false</code>. Strict schemas catch more changes but also fail when a provider adds a
            harmless new field.
          </p>
        </>
      }
      examples={
        <>
          <CodeBlock language="json" title="Example" code={`{"id": 7, "email": "ops@example.com", "tags": ["a"], "items": [{"sku": "A", "qty": 1}, {"sku": "B", "qty": 2.5, "gift": true}]}`} />
          <CodeBlock
            language="json"
            title="Generated schema"
            code={`{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "properties": {
    "id": { "type": "integer" },
    "email": { "type": "string", "format": "email" },
    "tags": { "type": "array", "items": { "type": "string" } },
    "items": {
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "sku": { "type": "string" },
          "qty": { "type": "number" },
          "gift": { "type": "boolean" }
        },
        "required": ["sku", "qty"]
      }
    }
  },
  "required": ["id", "email", "tags", "items"]
}`}
          />
          <p>
            Note how <code>qty</code> widened to <code>number</code> and <code>gift</code> became optional. Next, test real
            responses against the schema with the <Link href="/tools/api-response-validator">API Response Validator</Link>.
          </p>
        </>
      }
    >
      <JsonSchemaGenerator />
    </ToolPage>
  );
}
