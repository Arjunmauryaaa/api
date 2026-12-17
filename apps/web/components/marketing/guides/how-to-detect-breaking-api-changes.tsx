import Link from "next/link";
import { CodeBlock } from "@/components/marketing/code-block";
import { Callout } from "@/components/marketing/prose";
import { SITE } from "@/lib/site";

export const toc = [
  { id: "what-is-breaking", label: "What makes a change breaking" },
  { id: "breaking-table", label: "Breaking vs non-breaking changes" },
  { id: "enums", label: "The enum problem" },
  { id: "schema-diff", label: "Technique 1: diff the schema" },
  { id: "openapi-ci", label: "Technique 2: OpenAPI diff in CI" },
  { id: "live-diff", label: "Technique 3: diff live responses" },
  { id: "consumer-contracts", label: "Technique 4: consumer-driven contracts" },
  { id: "versioning", label: "Versioning and deprecation" },
  { id: "putting-together", label: "Putting it together" },
];

const before = `{
  "id": 101,
  "name": "Arjun Mehta",
  "email": "arjun@example.com",
  "plan": "agency",
  "created_at": "2026-03-02T09:15:00Z"
}`;

const after = `{
  "id": "101",
  "full_name": "Arjun Mehta",
  "email": "arjun@example.com",
  "plan": { "code": "agency" },
  "created_at": "2026-03-02T09:15:00Z",
  "timezone": "Asia/Kolkata"
}`;

const diffOut = `changed  $.id          101 (number) → "101" (string)
removed  $.name        "Arjun Mehta"
added    $.full_name   "Arjun Mehta"
changed  $.plan        "agency" (string) → { "code": "agency" } (object)
added    $.timezone    "Asia/Kolkata"`;

const ciYaml = `# .github/workflows/api-contract.yml
name: API contract
on: pull_request

jobs:
  breaking-changes:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - name: Spec from the base branch
        run: git show origin/\${{ github.base_ref }}:openapi.yaml > /tmp/base.yaml
      - name: Fail on breaking changes
        run: |
          docker run --rm -v /tmp:/base -v "$PWD":/head tufin/oasdiff \\
            breaking /base/base.yaml /head/openapi.yaml --fail-on ERR`;

const snapshotJs = `// snapshot-diff.mjs: compare the keys and types of a live response with a stored baseline
import { readFile, writeFile } from "node:fs/promises";

function shape(value, path = "$", out = {}) {
  const type = value === null ? "null" : Array.isArray(value) ? "array" : typeof value;
  out[path] = type;
  if (type === "object") for (const [k, v] of Object.entries(value)) shape(v, \`\${path}.\${k}\`, out);
  if (type === "array" && value.length > 0) shape(value[0], \`\${path}[]\`, out);
  return out;
}

const res = await fetch("https://api.example.com/v1/users/101");
const current = shape(await res.json());

let baseline;
try {
  baseline = JSON.parse(await readFile("baseline.json", "utf8"));
} catch {
  await writeFile("baseline.json", JSON.stringify(current, null, 2));
  console.log("Baseline saved.");
  process.exit(0);
}

for (const [path, type] of Object.entries(baseline)) {
  if (!(path in current)) console.log(\`removed  \${path}\`);
  else if (current[path] !== type) console.log(\`changed  \${path}  \${type} → \${current[path]}\`);
}
for (const path of Object.keys(current)) {
  if (!(path in baseline)) console.log(\`added    \${path}\`);
}`;

const headers = `HTTP/1.1 200 OK
Content-Type: application/json
Deprecation: @1767225600
Sunset: Fri, 30 Jul 2027 00:00:00 GMT
Link: <https://api.example.com/docs/migrate-v2>; rel="deprecation"; type="text/html"`;

export default function Guide() {
  return (
    <>
      <p>
        A breaking change is any change to an API that makes a correctly written client stop working. They are rarely
        intentional. Someone renames a field during a refactor, a serializer starts returning IDs as strings, a
        validation rule tightens. The provider&apos;s tests pass, because the tests were updated in the same pull
        request. The clients find out in production. This guide explains which changes break clients and four practical
        techniques to catch them before release, or at least before your users do.
      </p>

      <h2 id="what-is-breaking">What makes a change breaking</h2>
      <p>
        The rule of thumb: a change is breaking if a client that was valid yesterday is invalid today. For responses,
        that means removing or changing something the client may read. For requests, it means rejecting something the
        client may send. Adding is usually safe on the response side and unsafe on the request side; removing is the
        opposite.
      </p>

      <h2 id="breaking-table">Breaking vs non-breaking changes</h2>
      <table>
        <thead>
          <tr>
            <th scope="col">Change</th>
            <th scope="col">Breaking?</th>
            <th scope="col">Why</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>Remove a response field</td>
            <td>Yes</td>
            <td>Clients reading it get undefined or crash.</td>
          </tr>
          <tr>
            <td>Rename a field or path</td>
            <td>Yes</td>
            <td>Equivalent to remove + add.</td>
          </tr>
          <tr>
            <td>
              Change a field&apos;s type (<code>101</code> → <code>&quot;101&quot;</code>)
            </td>
            <td>Yes</td>
            <td>Strictly typed clients fail to decode; comparisons silently change.</td>
          </tr>
          <tr>
            <td>Make a response field nullable</td>
            <td>Yes</td>
            <td>Clients that assumed a value will hit null.</td>
          </tr>
          <tr>
            <td>Add a new required request field or parameter</td>
            <td>Yes</td>
            <td>Existing requests are now rejected.</td>
          </tr>
          <tr>
            <td>Tighten validation (shorter max length, narrower range)</td>
            <td>Yes</td>
            <td>Previously valid input is rejected.</td>
          </tr>
          <tr>
            <td>Change success or error status codes</td>
            <td>Yes</td>
            <td>
              Clients branch on status; a <code>200</code> that becomes <code>201</code> or <code>202</code> can break
              them.
            </td>
          </tr>
          <tr>
            <td>Change authentication scheme or required scopes</td>
            <td>Yes</td>
            <td>Existing credentials stop working.</td>
          </tr>
          <tr>
            <td>Remove an enum value from a request</td>
            <td>Yes</td>
            <td>Clients sending it are rejected.</td>
          </tr>
          <tr>
            <td>Add a new enum value to a response</td>
            <td>It depends</td>
            <td>See the next section.</td>
          </tr>
          <tr>
            <td>Add an optional request field</td>
            <td>No</td>
            <td>Old requests remain valid.</td>
          </tr>
          <tr>
            <td>Add a new response field</td>
            <td>Usually no</td>
            <td>Safe for tolerant clients; breaks clients that reject unknown fields.</td>
          </tr>
          <tr>
            <td>Add a new endpoint</td>
            <td>No</td>
            <td>Nothing existing changes.</td>
          </tr>
          <tr>
            <td>Relax validation</td>
            <td>No</td>
            <td>Everything that was valid is still valid.</td>
          </tr>
        </tbody>
      </table>
      <p>
        Behaviour changes do not show up in any schema but break clients all the same: different default sort order,
        a smaller default page size, a field that used to be cents and is now rupees. Document them like structural
        changes.
      </p>

      <h2 id="enums">The enum problem</h2>
      <p>
        Adding a value to a response enum is technically additive, but many clients use exhaustive switches or
        generated enum types that throw on unknown values. If a payment <code>status</code> gains{" "}
        <code>&quot;partially_refunded&quot;</code>, a mobile app compiled against the old list may crash on decode.
      </p>
      <p>
        Treat new response enum values as potentially breaking: announce them in advance, and document that clients must
        handle unknown values gracefully. As a consumer, always include a default branch.
      </p>

      <h2 id="schema-diff">Technique 1: diff the schema</h2>
      <p>
        If you keep a JSON Schema for each response (and you should; see{" "}
        <Link href="/resources/guides/how-to-validate-json-api-responses">how to validate JSON API responses</Link>
        ), compare the old and new schema in code review. Look for removed properties, changed <code>type</code>{" "}
        values, new entries in <code>required</code> on request schemas, and narrowed constraints. A structural diff that
        ignores key order makes this readable; paste both versions into the <Link href="/tools/json-diff">JSON diff</Link>{" "}
        tool to see every change with its full path.
      </p>

      <h2 id="openapi-ci">Technique 2: OpenAPI diff in CI</h2>
      <p>
        If your API is described with OpenAPI, automate the comparison. Tools such as oasdiff (one open-source option
        among several) compare two versions of a spec and classify each difference as breaking or not. Run one on every
        pull request against the spec from the base branch:
      </p>
      <CodeBlock language="yaml" title=".github/workflows/api-contract.yml" code={ciYaml} />
      <p>
        This only works if the spec is accurate. Generate it from code where you can, or validate real responses against
        it in tests, so the spec and the implementation cannot drift apart. To browse a spec quickly, paste it into the{" "}
        <Link href="/tools/openapi-viewer">OpenAPI viewer</Link>.
      </p>

      <h2 id="live-diff">Technique 3: diff live responses</h2>
      <p>
        Specs describe intent; responses are the truth. Comparing a live response with a saved baseline catches changes
        that never touched the spec: serializer upgrades, database migrations, a third-party API changing under you.
        Here is a baseline response and today&apos;s response from the same endpoint:
      </p>
      <CodeBlock language="json" title="baseline" code={before} />
      <CodeBlock language="json" title="today" code={after} />
      <p>A structural diff, ignoring key order and whitespace, reports:</p>
      <CodeBlock language="text" title="diff" code={diffOut} />
      <p>
        Three of these five changes are breaking (the type change on <code>id</code>, the rename of <code>name</code>,
        and <code>plan</code> becoming an object); <code>timezone</code> is additive. Note that a naive text diff would
        bury these among formatting noise.
      </p>
      <p>A compact way to automate this is to compare only the <em>shape</em> (paths and types), not the values:</p>
      <CodeBlock language="javascript" title="snapshot-diff.mjs" code={snapshotJs} />
      <p>
        This script samples only the first array element and ignores values, so it will not notice an enum gaining a
        value or a field that is occasionally null. Validating each response against a schema covers those cases better;
        the two techniques complement each other.
      </p>
      <Callout tone="info" title="Use stable test records">
        <p>
          Diff responses for a fixed, known record (a test customer, a demo project). Diffing whatever the first record
          happens to be produces false alarms every time the data changes.
        </p>
      </Callout>

      <h2 id="consumer-contracts">Technique 4: consumer-driven contracts</h2>
      <p>
        In consumer-driven contract testing, each client publishes the parts of the API it actually uses: specific
        requests and the fields it reads from the responses. The provider runs all consumers&apos; contracts in its own
        CI. A change that removes a field nobody uses passes; a change that removes a field one mobile app reads fails,
        and the failure names the consumer. Pact is a well-known framework for this approach. It costs more to set up
        than a schema diff, and pays off when many teams consume the same API.
      </p>

      <h2 id="versioning">Versioning and deprecation</h2>
      <p>
        Detection tells you a breaking change exists. Versioning and deprecation give clients time to adapt. Common
        approaches are a version in the path (<code>/v2/users</code>), a header, or a date-based version string. Whichever
        you choose, announce removals with standard response headers:
      </p>
      <CodeBlock language="http" title="response headers" code={headers} />
      <ul>
        <li>
          <code>Sunset</code> (RFC 8594) gives the HTTP-date after which the resource may stop responding.
        </li>
        <li>
          <code>Deprecation</code> (RFC 9745) signals that the resource is deprecated; its value is a structured-field
          date (<code>@</code> followed by a Unix timestamp) when the deprecation took or takes effect.
        </li>
        <li>
          A <code>Link</code> header with <code>rel=&quot;deprecation&quot;</code> points to migration docs.
        </li>
      </ul>
      <p>
        Consumers can watch for these headers in monitoring and get a warning months before anything breaks.
      </p>

      <h2 id="putting-together">Putting it together</h2>
      <ul>
        <li>Agree as a team what counts as breaking, using the table above as a starting point.</li>
        <li>Diff the OpenAPI spec on every pull request and fail on breaking changes.</li>
        <li>Validate responses against schemas in tests so the spec cannot drift from reality.</li>
        <li>
          In production, validate live responses on a schedule and diff them against a baseline, especially for
          third-party APIs.
        </li>
        <li>Announce unavoidable breaking changes with versioning and Deprecation/Sunset headers.</li>
      </ul>
      <p>
        For agencies, the last point matters most: you often depend on APIs you do not control, across many client
        projects. {SITE.name} lets you attach schema checks to scheduled monitors so a contract change in any client
        project opens an incident with the exact paths that changed.
      </p>
    </>
  );
}
