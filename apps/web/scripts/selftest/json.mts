import { parseJson, toDotPath } from "../../lib/tools/json-parse";
import { diffJson, summarize, diffTextReport, prettyLines } from "../../lib/tools/json-diff";
import { generateSchema, detectFormat } from "../../lib/tools/json-schema-gen";
import { validateAgainstSchema, compareWithExample } from "../../lib/tools/json-validate";

type T = { eq(name: string, actual: unknown, expected: unknown): void; ok(name: string, cond: boolean): void };

function errAt(text: string) {
  const r = parseJson(text);
  return r.ok ? null : { line: r.error.line, column: r.error.column, message: r.error.message };
}

export async function run(t: T) {
  /* ---- json-parse ---- */
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- generated schemas are untyped JSON
  type Any = any;
  const good = parseJson('{"a": [1, 2.5, "x", null, true]}');
  t.ok("parse: valid JSON", good.ok && JSON.stringify(good.value) === '{"a":[1,2.5,"x",null,true]}');
  t.eq("parse: empty input", errAt("   ")?.message.startsWith("Input is empty"), true);
  t.eq("parse: missing comma location", errAt('{\n  "a": 1\n  "b": 2\n}'), {
    line: 3,
    column: 3,
    message: "Missing comma between object properties.",
  });
  const trailing = errAt('{\n  "a": 1,\n}');
  t.eq("parse: trailing comma points at the comma", [trailing?.line, trailing?.column], [2, 9]);
  t.ok("parse: trailing comma message", !!trailing?.message.includes("Trailing comma"));
  const arrTrailing = errAt("[1, 2, ]");
  t.eq("parse: trailing comma in array", [arrTrailing?.line, arrTrailing?.column], [1, 6]);
  t.ok("parse: single quotes", !!errAt("{'a': 1}")?.message.includes("double quotes"));
  t.eq("parse: single quote column", errAt("{'a': 1}")?.column, 2);
  const cmt = errAt('{\n  // note\n  "a": 1\n}');
  t.eq("parse: comment location", [cmt?.line, cmt?.column], [2, 3]);
  t.ok("parse: comment message", !!cmt?.message.includes("Comments"));
  t.ok("parse: unquoted key", !!errAt("{a: 1}")?.message.includes("unquoted key"));
  t.ok("parse: unterminated string", !!errAt('{"a": "abc')?.message.includes("Unterminated string"));
  t.ok("parse: unclosed object", !!errAt('{"a": 1')?.message.includes("not closed"));
  t.ok("parse: leading zero", !!errAt("[01]")?.message.includes("leading zeros"));
  t.ok("parse: Python literal", !!errAt('{"a": True}')?.message.includes("lowercase"));
  t.eq("parse: trailing garbage", errAt('{"a":1} x')?.column, 9);
  t.eq("parse: CRLF line counting", errAt('{\r\n"a": 1\r\n"b": 2}')?.line, 3);

  t.eq("path: dot path", toDotPath(["user", "items", 2, "id"]), "$.user.items[2].id");
  t.eq("path: quoted key", toDotPath(["a b"]), '$["a b"]');

  /* ---- json-diff ---- */
  const a = { user: { id: 1, name: "Arjun", tags: ["a", "b"], meta: { plan: "free" } }, ok: true };
  const b = { ok: true, user: { name: "Arjun K", id: 1, tags: ["a", "b", "c"], meta: {} , email: "a@x.io"} };
  const d = diffJson(a, b);
  const byPath = Object.fromEntries(d.map((e) => [e.path, e]));
  t.eq("diff: summary", summarize(d), { added: 2, removed: 1, changed: 1, total: 4 });
  t.eq("diff: changed nested", [byPath["$.user.name"]?.kind, byPath["$.user.name"]?.oldValue, byPath["$.user.name"]?.newValue], ["changed", "Arjun", "Arjun K"]);
  t.eq("diff: added array item", byPath["$.user.tags[2]"]?.kind, "added");
  t.eq("diff: removed nested key", byPath["$.user.meta.plan"]?.kind, "removed");
  t.eq("diff: added key", byPath["$.user.email"]?.newValue, "a@x.io");
  t.eq("diff: key order and whitespace ignored", diffJson(JSON.parse('{"a":1,"b":2}'), JSON.parse('{ "b" : 2,\n "a": 1 }')).length, 0);
  t.eq("diff: arrays order-sensitive by default", diffJson([1, 2, 3], [3, 2, 1]).length, 2);
  t.eq("diff: arrays order-insensitive", diffJson([1, 2, 3], [3, 2, 1], { arrayOrder: false }).length, 0);
  t.eq(
    "diff: order-insensitive object arrays",
    diffJson([{ id: 1, v: "a" }, { id: 2, v: "b" }], [{ v: "b", id: 2 }, { id: 1, v: "a" }], { arrayOrder: false }).length,
    0,
  );
  const ui = diffJson([{ id: 1, v: "a" }, { id: 2, v: "b" }], [{ id: 2, v: "B" }, { id: 1, v: "a" }], { arrayOrder: false });
  t.eq("diff: order-insensitive pairs by id", ui.map((e) => [e.kind, e.path, e.oldPointer]), [["changed", "$[0].v", "/1/v"]]);
  t.eq("diff: multiset counts duplicates", diffJson([1, 1, 2], [1, 2, 2], { arrayOrder: false }).map((e) => e.kind).sort(), ["added", "removed"]);
  const tc = diffJson({ n: 1 }, { n: "1" });
  t.eq("diff: type change noted", tc[0]?.typeChange, "integer → string");
  t.eq("diff: integer vs number same type", diffJson({ n: 1 }, { n: 1.5 })[0]?.typeChange, undefined);
  t.ok("diff: text report", diffTextReport(d).includes('~ $.user.name: "Arjun" → "Arjun K"'));
  const lines = prettyLines({ a: [1, { b: 2 }] });
  t.eq("diff: pretty lines pointers", lines.map((l) => l.pointer), ["", "/a", "/a/0", "/a/1", "/a/1/b", "/a/1", "/a", ""]);

  /* ---- schema generation ---- */
  const sample = {
    id: 42,
    price: 9.5,
    email: "dev@example.com",
    created_at: "2026-12-17T10:30:00Z",
    site: "https://example.com/x",
    active: true,
    note: null,
    tags: ["a", "b"],
    items: [
      { sku: "A1", qty: 1 },
      { sku: "B2", qty: 2.5, gift: true },
    ],
    empty: [],
  };
  const { schema, notes } = generateSchema(sample) as { schema: Record<string, Any>; notes: { path: string }[] };
  t.eq("schema: $schema", schema.$schema, "https://json-schema.org/draft/2020-12/schema");
  t.eq("schema: integer", schema.properties.id.type, "integer");
  t.eq("schema: number", schema.properties.price.type, "number");
  t.eq("schema: email format", schema.properties.email.format, "email");
  t.eq("schema: date-time format", schema.properties.created_at.format, "date-time");
  t.eq("schema: uri format", schema.properties.site.format, "uri");
  t.eq("schema: null", schema.properties.note.type, "null");
  t.eq("schema: string array", schema.properties.tags.items, { type: "string" });
  t.eq("schema: merged items widen integer to number", schema.properties.items.items.properties.qty.type, "number");
  t.eq("schema: optional key in some items", schema.properties.items.items.required, ["sku", "qty"]);
  t.eq("schema: empty array items", schema.properties.empty.items, {});
  t.ok("schema: notes mention optional gift", notes.some((n) => n.path === "$.items[0].gift"));
  t.eq("schema: root required", schema.required.length, Object.keys(sample).length);
  const all = generateSchema(sample, { requireAll: true }).schema as Record<string, Any>;
  t.eq("schema: requireAll", all.properties.items.items.required, ["sku", "qty", "gift"]);
  const nofmt = generateSchema(sample, { detectFormats: false }).schema as Record<string, Any>;
  t.eq("schema: formats off", nofmt.properties.email.format, undefined);
  t.eq("schema: mixed scalar types", (generateSchema([1, "a", null]).schema as Any).items.type, ["string", "integer", "null"]);
  t.eq("format: uuid", detectFormat("3f2504e0-4f89-41d3-9a0c-0305e82c3301"), "uuid");
  t.eq("format: invalid date", detectFormat("2026-02-30"), null);
  t.eq("format: date", detectFormat("2026-02-28"), "date");
  t.eq("format: ipv4", detectFormat("192.168.1.10"), "ipv4");
  // The generated schema must accept the example it came from.
  const self = validateAgainstSchema(sample, schema);
  t.ok("schema: example validates against its own schema", self.ok && self.valid);

  /* ---- validator ---- */
  const userSchema = {
    type: "object",
    required: ["userId", "name", "email"],
    properties: {
      userId: { type: "integer" },
      name: { type: "string" },
      email: { type: "string", format: "email" },
      role: { enum: ["admin", "member"] },
      address: { type: "object", properties: { city: { type: "string" } }, required: ["city"] },
    },
  };
  const r = validateAgainstSchema(
    { id: 101, name: 42, email: "not-an-email", role: "owner", address: { zip: "560001" } },
    userSchema,
    { flagUnknown: true },
  );
  if (!r.ok) throw new Error("schema failed to compile");
  const kinds = r.findings.map((f) => `${f.kind}:${f.path}`);
  t.ok("validate: invalid", !r.valid);
  t.ok("validate: missing userId", kinds.includes("missing:$.userId"));
  t.ok("validate: missing nested city", kinds.includes("missing:$.address.city"));
  t.ok("validate: wrong type name", kinds.includes("type:$.name"));
  t.ok("validate: email format", kinds.includes("format:$.email"));
  t.ok("validate: enum", kinds.includes("enum:$.role"));
  t.ok("validate: unexpected id (flag mode)", kinds.includes("unexpected:$.id"));
  t.ok("validate: unexpected nested zip (flag mode)", kinds.includes("unexpected:$.address.zip"));
  const pointer = r.findings.find((f) => f.path === "$.address.city")?.pointer;
  t.eq("validate: JSON pointer", pointer, "/address/city");
  const noFlag = validateAgainstSchema({ userId: 1, name: "a", email: "a@b.co", extra: 1 }, userSchema);
  t.ok("validate: extra allowed without flag", noFlag.ok && noFlag.valid);
  const strict = validateAgainstSchema({ a: 1, b: 2 }, { type: "object", properties: { a: {} }, additionalProperties: false });
  t.ok("validate: additionalProperties false", strict.ok && strict.findings.some((f) => f.kind === "unexpected" && f.path === "$.b"));
  const ref = validateAgainstSchema(
    { items: [{ x: 1, y: 2 }] },
    { $defs: { P: { type: "object", properties: { x: { type: "integer" } } } }, type: "object", properties: { items: { type: "array", items: { $ref: "#/$defs/P" } } } },
    { flagUnknown: true },
  );
  t.ok("validate: flag mode follows $ref into array items", ref.ok && ref.findings.some((f) => f.path === "$.items[0].y"));
  const bad = validateAgainstSchema({}, { type: "nope" });
  t.ok("validate: invalid schema reported", !bad.ok);
  const remote = validateAgainstSchema({}, { $ref: "https://example.com/schema.json" });
  t.ok("validate: remote $ref is not fetched", !remote.ok);

  /* ---- compare with example ---- */
  const c = compareWithExample({ userId: 101, name: "Arjun" }, { id: 101, name: "Arjun" });
  t.eq("compare: missing userId", c.missing.map((x) => x.path), ["$.userId"]);
  t.eq("compare: unexpected id", c.unexpected.map((x) => x.path), ["$.id"]);
  t.eq("compare: matching name", c.matching.map((x) => x.path), ["$.name"]);
  const c2 = compareWithExample({ list: [{ a: 1, b: "x" }] }, { list: [{ a: "1", b: "y" }, { b: "z" }] });
  t.eq("compare: type mismatch in array item", c2.typeMismatches.map((x) => x.path), ["$.list[0].a"]);
  t.eq("compare: missing in second item", c2.missing.map((x) => x.path), ["$.list[1].a"]);
}
