import Link from "next/link";
import { ToolPage, toolMetadata } from "@/components/tools/tool-page";
import { JsonFormatter } from "@/components/tools/json-formatter";
import { CodeBlock } from "@/components/marketing/code-block";

export const metadata = toolMetadata("json-formatter");

export default function Page() {
  return (
    <ToolPage
      slug="json-formatter"
      intro={
        <p>
          Paste minified or messy JSON to pretty-print it with 2 or 4 space indentation, or minify it to a single line.
          The formatter validates as you type and points to the exact line and column of any syntax error. Everything
          runs in your browser: your data is never uploaded.
        </p>
      }
      cta="Formatting an API response by hand? Monitor the endpoint with a free workspace and get alerted when the response changes or breaks."
      explanation={
        <>
          <p>
            The output is produced by parsing your input and serialising it again, so it is guaranteed to be valid JSON
            with the same data. Formatting never changes values: numbers, strings, <code>true</code>,{" "}
            <code>false</code> and <code>null</code> are kept exactly, and keys stay in their original order.
          </p>
          <p>
            When the input is invalid, the error message shows a line and column (both counted from 1) and the offending
            line with a caret under the problem. Use <strong>Go to error</strong> to move the cursor there. The most common
            causes are:
          </p>
          <ul>
            <li>
              <strong>Trailing commas</strong> such as <code>[1, 2, ]</code>. JavaScript allows them, JSON does not.
            </li>
            <li>
              <strong>Single quotes</strong> around strings or keys. JSON strings always use double quotes.
            </li>
            <li>
              <strong>Unquoted keys</strong> like <code>{"{status: \"ok\"}"}</code>, which is a JavaScript object literal,
              not JSON.
            </li>
            <li>
              <strong>Comments</strong> (<code>{"//"}</code> or <code>{"/* */"}</code>). Some config formats such as JSONC allow
              them; standard JSON (RFC 8259) does not.
            </li>
            <li>
              <strong>Python or JavaScript literals</strong> such as <code>True</code>, <code>None</code>,{" "}
              <code>undefined</code> or <code>NaN</code>.
            </li>
          </ul>
          <p>
            Minified output removes all insignificant whitespace, which is what you want for request bodies, environment
            variables or fixtures. Indented output is for reading and code review. Two spaces is the most common style in
            JavaScript projects; four spaces matches Python&apos;s <code>json.dumps(indent=4)</code>.
          </p>
          <p>
            Very large numbers are a known limitation of JSON in JavaScript: integers above 2<sup>53</sup> − 1 (for example
            some 64-bit IDs) lose precision when parsed. If your API returns such IDs, it should send them as strings.
          </p>
        </>
      }
      examples={
        <>
          <p>Minified input from an API response:</p>
          <CodeBlock language="json" code={`{"id":"inv_2048","status":"paid","amount":{"value":1299.5,"currency":"INR"},"tags":["monthly"]}`} />
          <p>Formatted with 2 spaces:</p>
          <CodeBlock
            language="json"
            code={`{
  "id": "inv_2048",
  "status": "paid",
  "amount": {
    "value": 1299.5,
    "currency": "INR"
  },
  "tags": [
    "monthly"
  ]
}`}
          />
          <p>
            An invalid document and the message you would see: <code>{"{\"a\": 1,}"}</code> produces{" "}
            <em>Line 1, column 9: Trailing comma before &quot;{"}"}&quot;</em>. Need to check the structure as well as the
            syntax? Use the <Link href="/tools/json-validator">JSON Validator</Link> with a JSON Schema, or compare two
            versions with <Link href="/tools/json-diff">JSON Diff</Link>.
          </p>
        </>
      }
    >
      <JsonFormatter />
    </ToolPage>
  );
}
