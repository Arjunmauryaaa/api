import Link from "next/link";
import { CodeBlock } from "@/components/marketing/code-block";
import { Callout } from "@/components/marketing/prose";
import { SITE } from "@/lib/site";

export const toc = [
  { id: "why-validate", label: "Why parsing is not validating" },
  { id: "json-schema-basics", label: "JSON Schema in five minutes" },
  { id: "example-schema", label: "A complete example schema" },
  { id: "nullable-optional", label: "Optional vs nullable fields" },
  { id: "additional-properties", label: "Unexpected fields" },
  { id: "node-ajv", label: "Validating in Node.js with Ajv" },
  { id: "python", label: "Validating in Python" },
  { id: "tests-vs-monitoring", label: "Contract tests vs runtime monitoring" },
  { id: "pitfalls", label: "Common pitfalls" },
];

const sampleResponse = `{
  "id": 4821,
  "email": "arjun@example.com",
  "status": "active",
  "plan": { "code": "agency", "seats": 5 },
  "tags": ["beta", "billing"],
  "last_login_at": "2026-12-16T08:42:10Z",
  "manager_id": null
}`;

const schema = `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "https://api.example.com/schemas/user.json",
  "type": "object",
  "required": ["id", "email", "status", "plan", "tags", "last_login_at"],
  "properties": {
    "id": { "type": "integer", "minimum": 1 },
    "email": { "type": "string", "format": "email" },
    "status": { "enum": ["active", "suspended", "invited"] },
    "plan": {
      "type": "object",
      "required": ["code", "seats"],
      "properties": {
        "code": { "type": "string" },
        "seats": { "type": "integer", "minimum": 1 }
      }
    },
    "tags": {
      "type": "array",
      "items": { "type": "string" },
      "uniqueItems": true
    },
    "last_login_at": { "type": ["string", "null"], "format": "date-time" },
    "manager_id": { "type": ["integer", "null"] }
  },
  "additionalProperties": false
}`;

const ajvCode = `// npm install ajv ajv-formats
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import userSchema from "./user.schema.json" with { type: "json" };

const ajv = new Ajv2020({ allErrors: true, strict: false });
addFormats(ajv); // "email", "date-time", "uri"... are not checked without this
const validateUser = ajv.compile(userSchema); // compile once, reuse

const res = await fetch("https://api.example.com/v1/users/4821", {
  headers: { Accept: "application/json" },
});
if (!res.ok) throw new Error(\`Unexpected status \${res.status}\`);

const body = await res.json();
if (!validateUser(body)) {
  for (const err of validateUser.errors) {
    // instancePath is a JSON Pointer such as "/plan/seats"
    console.error(\`\${err.instancePath || "(root)"} \${err.message}\`, err.params);
  }
  process.exitCode = 1;
}`;

const ajvOutput = `/plan/seats must be integer { type: 'integer' }
(root) must have required property 'tags' { missingProperty: 'tags' }
(root) must NOT have additional properties { additionalProperty: 'nickname' }`;

const pyCode = `# pip install requests jsonschema
import json
import requests
from jsonschema import Draft202012Validator, FormatChecker

with open("user.schema.json") as f:
    schema = json.load(f)

validator = Draft202012Validator(schema, format_checker=FormatChecker())

res = requests.get("https://api.example.com/v1/users/4821", timeout=10)
res.raise_for_status()

errors = sorted(validator.iter_errors(res.json()), key=lambda e: list(e.path))
for err in errors:
    path = "/" + "/".join(str(p) for p in err.absolute_path)
    print(f"{path}: {err.message}")`;

export default function Guide() {
  return (
    <>
      <p>
        Most API clients trust the response they get. They parse the JSON, read <code>user.plan.seats</code>, and only
        find out the field was renamed when a customer reports a blank screen. Validating responses against an explicit
        contract turns those silent failures into precise, early errors: &ldquo;<code>/plan/seats</code> must be
        integer&rdquo; instead of <code>Cannot read properties of undefined</code>. This guide shows how to do that with
        JSON Schema, in tests and in production monitoring.
      </p>

      <h2 id="why-validate">Why parsing is not validating</h2>
      <p>
        <code>JSON.parse</code> only checks syntax. The string <code>{`{"id":"4821"}`}</code> parses perfectly, even
        though your code expects <code>id</code> to be a number. Validation checks the <em>shape</em> of the data: which
        fields must exist, what type each one has, which values are allowed, and whether anything unexpected appeared.
      </p>
      <p>
        If the JSON does not even parse, start with the <Link href="/tools/json-formatter">JSON formatter</Link>, which
        reports the exact line and column of syntax errors.
      </p>

      <h2 id="json-schema-basics">JSON Schema in five minutes</h2>
      <p>
        JSON Schema is a vocabulary for describing JSON documents, written in JSON itself. The current version is draft
        2020-12, which OpenAPI 3.1 also uses. The keywords you will use most:
      </p>
      <table>
        <thead>
          <tr>
            <th scope="col">Keyword</th>
            <th scope="col">What it checks</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <code>type</code>
            </td>
            <td>
              One of <code>object</code>, <code>array</code>, <code>string</code>, <code>number</code>,{" "}
              <code>integer</code>, <code>boolean</code>, <code>null</code>, or an array of these.
            </td>
          </tr>
          <tr>
            <td>
              <code>required</code>
            </td>
            <td>Property names that must be present on an object.</td>
          </tr>
          <tr>
            <td>
              <code>properties</code>
            </td>
            <td>A schema for each named property.</td>
          </tr>
          <tr>
            <td>
              <code>additionalProperties</code>
            </td>
            <td>
              What to do with properties not listed; <code>false</code> rejects them.
            </td>
          </tr>
          <tr>
            <td>
              <code>items</code>
            </td>
            <td>The schema every array element must match.</td>
          </tr>
          <tr>
            <td>
              <code>enum</code> / <code>const</code>
            </td>
            <td>The value must be one of a fixed list / exactly one value.</td>
          </tr>
          <tr>
            <td>
              <code>format</code>
            </td>
            <td>
              Semantic string formats such as <code>email</code>, <code>date-time</code>, <code>uri</code>,{" "}
              <code>uuid</code>.
            </td>
          </tr>
          <tr>
            <td>
              <code>minimum</code>, <code>maxLength</code>, <code>pattern</code>, <code>minItems</code>
            </td>
            <td>Ranges, lengths and regular expressions.</td>
          </tr>
        </tbody>
      </table>
      <p>
        Two details trip people up. First, properties are optional unless listed in <code>required</code>. Second, in
        draft 2020-12 <code>format</code> is an annotation by default: validators only enforce it when you enable format
        assertion (in Ajv, by adding <code>ajv-formats</code>).
      </p>

      <h2 id="example-schema">A complete example schema</h2>
      <p>Here is a typical user response:</p>
      <CodeBlock language="json" title="response.json" code={sampleResponse} />
      <p>And a schema that describes it precisely:</p>
      <CodeBlock language="json" title="user.schema.json" code={schema} />
      <p>
        You do not have to write schemas from scratch. The{" "}
        <Link href="/tools/json-schema-generator">JSON schema generator</Link> infers a draft 2020-12 schema from an
        example response, which you then tighten by hand: add enums, ranges, and decide which fields are truly required.
      </p>

      <h2 id="nullable-optional">Optional vs nullable fields</h2>
      <p>These are different contracts, and APIs often blur them:</p>
      <ul>
        <li>
          <strong>Optional</strong>: the key may be absent. Leave it out of <code>required</code>.
        </li>
        <li>
          <strong>Nullable</strong>: the key is present but its value may be <code>null</code>. Use a type array:{" "}
          <code>{`"type": ["string", "null"]`}</code>.
        </li>
        <li>
          <strong>Both</strong>: not required, and a type array that includes <code>null</code>.
        </li>
      </ul>
      <p>
        Draft 2020-12 has no <code>nullable</code> keyword; that was an OpenAPI 3.0 extension. If you convert an OpenAPI
        3.0 schema, replace <code>nullable: true</code> with a type array.
      </p>

      <h2 id="additional-properties">Unexpected fields</h2>
      <p>
        Setting <code>additionalProperties: false</code> makes the schema reject any property it does not list. Whether
        you want that depends on who is validating:
      </p>
      <ul>
        <li>
          <strong>As the API provider</strong>, strict schemas in your own tests catch accidental leaks, such as an
          internal field or a password hash serialized by mistake.
        </li>
        <li>
          <strong>As a consumer</strong>, rejecting new fields makes your client break whenever the provider adds
          something, which is normally a non-breaking change. Prefer reporting unexpected fields as warnings.
        </li>
      </ul>
      <p>
        Also note that <code>additionalProperties</code> only sees properties declared in the same schema object.
        Combining it with <code>allOf</code> often rejects valid data; in 2020-12, use{" "}
        <code>unevaluatedProperties: false</code> for that case.
      </p>

      <h2 id="node-ajv">Validating in Node.js with Ajv</h2>
      <p>
        Ajv is the most widely used JSON Schema validator for JavaScript. Import the 2020-12 build explicitly; the
        default export targets draft-07.
      </p>
      <CodeBlock language="javascript" title="validate-user.mjs" code={ajvCode} />
      <p>
        With <code>allErrors: true</code>, Ajv reports every problem instead of stopping at the first. Output for a
        response with three problems looks like this:
      </p>
      <CodeBlock language="text" title="output" code={ajvOutput} />
      <p>
        Compile each schema once and reuse the returned function; compiling is far more expensive than validating.
      </p>

      <h2 id="python">Validating in Python</h2>
      <p>
        The <code>jsonschema</code> package supports draft 2020-12. Format checking is opt-in through{" "}
        <code>FormatChecker</code>, and some formats require extra packages (see the jsonschema documentation).
      </p>
      <CodeBlock language="python" title="validate_user.py" code={pyCode} />

      <h2 id="tests-vs-monitoring">Contract tests vs runtime monitoring</h2>
      <p>The same schema is useful in two places, and they catch different problems.</p>
      <ul>
        <li>
          <strong>Contract tests in CI</strong> run against a test environment on every change. They stop you from
          shipping a response that breaks the contract. They do not see production data or production configuration.
        </li>
        <li>
          <strong>Runtime monitoring</strong> validates real responses on a schedule. It catches data-dependent failures
          (a record with a <code>null</code> nobody expected), configuration drift, and changes in third-party APIs you
          do not control.
        </li>
      </ul>
      <p>
        For APIs you build for clients, run both. For third-party APIs you depend on, runtime validation is the only
        option, and it is how you find out about a breaking change before your users do. See{" "}
        <Link href="/resources/guides/how-to-detect-breaking-api-changes">how to detect breaking API changes</Link>.
      </p>
      <Callout tone="info" title="Validate a sample of the data, not just the shape">
        <p>
          Monitor endpoints that return realistic records. An empty list validates against almost any array schema and
          proves nothing about its items.
        </p>
      </Callout>

      <h2 id="pitfalls">Common pitfalls</h2>
      <ul>
        <li>
          <strong>Numbers as strings.</strong> Money and large IDs are often serialized as strings (
          <code>&quot;19.99&quot;</code>, <code>&quot;9007199254740993&quot;</code>) to avoid floating-point and 53-bit
          integer limits. Describe them as strings with a <code>pattern</code>, and keep it consistent.
        </li>
        <li>
          <strong>integer vs number.</strong> <code>1.0</code> is a valid <code>integer</code> in JSON Schema because
          its value is whole. <code>1.5</code> is not.
        </li>
        <li>
          <strong>Dates.</strong> <code>format: &quot;date-time&quot;</code> means RFC 3339, which requires a time zone
          (<code>Z</code> or an offset). <code>2026-12-16 08:42:10</code> fails; so do Unix timestamps, which should be
          typed as integers.
        </li>
        <li>
          <strong>Empty arrays and objects.</strong> An empty array satisfies <code>items</code>. Add{" "}
          <code>minItems: 1</code> only if emptiness is truly an error.
        </li>
        <li>
          <strong>Error envelopes.</strong> Validate error responses too. A 400 with an unexpected body shape breaks
          client error handling just as badly as a 200 does.
        </li>
        <li>
          <strong>Over-strict enums.</strong> If the provider may add values, consumer-side schemas should not reject
          unknown values outright.
        </li>
      </ul>
      <p>
        Try it on your own data: paste a response and a schema into the{" "}
        <Link href="/tools/api-response-validator">API response validator</Link>, or compare a response with an
        expected example in the <Link href="/tools/json-validator">JSON validator</Link>. When you want the same check to
        run on every scheduled request, {SITE.name} can attach a JSON Schema to a monitor and open an incident when the
        response stops matching.
      </p>
    </>
  );
}
