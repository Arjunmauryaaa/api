import Link from "next/link";
import { ToolPage, toolMetadata } from "@/components/tools/tool-page";
import { JsonDiff } from "@/components/tools/json-diff";
import { CodeBlock } from "@/components/marketing/code-block";

export const metadata = toolMetadata("json-diff");

export default function Page() {
  return (
    <ToolPage
      slug="json-diff"
      intro={
        <p>
          Compare two JSON documents by meaning instead of by text. Key order and whitespace are ignored, so you only see
          real changes: fields that were added, removed or changed, each with its full path and the old and new value.
          Runs entirely in your browser.
        </p>
      }
      cta="Comparing today's response with last week's by hand? A free workspace can detect contract changes on every scheduled check."
      explanation={
        <>
          <p>
            A text diff treats <code>{`{"a":1,"b":2}`}</code> and <code>{`{"b":2,"a":1}`}</code> as different because the
            characters differ. They are the same JSON object, so this tool parses both documents and compares the values
            recursively. Each difference is one of:
          </p>
          <ul>
            <li>
              <strong>Added</strong>: the path exists only in the changed document.
            </li>
            <li>
              <strong>Removed</strong>: the path exists only in the original document. For an API, a removed field is
              usually a breaking change.
            </li>
            <li>
              <strong>Changed</strong>: the path exists in both but the value differs. When the JSON type changes too (for
              example <code>integer → string</code>) the change is labelled with the type change, which is also usually
              breaking for clients.
            </li>
          </ul>
          <p>
            Paths use dot notation with array indexes, such as <code>$.plan.monitors</code> or{" "}
            <code>$.items[2].price</code>. Integers and decimals are compared as numbers, so <code>1</code> and{" "}
            <code>1.0</code> are equal.
          </p>
          <p>
            <strong>Array order.</strong> By default arrays are compared position by position, because order is often
            meaningful (a sorted list, a ranking). Enable <em>Ignore array order</em> when arrays behave like sets, such as
            tags or roles. Identical items then match wherever they are; objects that differ are paired by an identifying
            key (<code>id</code>, <code>uuid</code>, <code>key</code>, <code>slug</code>, <code>code</code> or{" "}
            <code>name</code>) so you see a precise nested change instead of a remove plus an add. Duplicates are counted,
            so <code>[1, 1, 2]</code> and <code>[1, 2, 2]</code> still differ.
          </p>
          <p>
            Use <em>Copy summary</em> for a pull request or ticket, or export the full report as JSON (for scripts) or text.
          </p>
        </>
      }
      examples={
        <>
          <CodeBlock language="json" title="Original" code={`{"id": 101, "plan": {"code": "developer"}, "legacy_id": "u-101"}`} />
          <CodeBlock language="json" title="Changed" code={`{"plan": {"code": "agency", "clients": 15}, "id": "101"}`} />
          <p>Text report:</p>
          <CodeBlock
            language="text"
            code={`Summary: 1 added, 1 removed, 2 changed

- $.legacy_id: "u-101"
~ $.plan.code: "developer" → "agency"
+ $.plan.clients: 15
~ $.id: 101 → "101" (type integer → string)`}
          />
          <p>
            Two of these changes would break a typed client: <code>legacy_id</code> disappeared and <code>id</code>{" "}
            changed from a number to a string. Read more in{" "}
            <Link href="/resources/guides/how-to-detect-breaking-api-changes">How to detect breaking API changes</Link>.
          </p>
        </>
      }
    >
      <JsonDiff />
    </ToolPage>
  );
}
