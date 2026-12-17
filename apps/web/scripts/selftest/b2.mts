/** Self-tests for probe helpers and the OpenAPI parser. */
import { latencyStats, percentile, shellQuote, toCurl, validateProbeUrl, validateHeaders } from "../../lib/tools/probe";
import { deref, parseOpenApi, resolvePointer, slugify, UNTAGGED, type Json } from "../../lib/tools/openapi";

type T = { eq(name: string, actual: unknown, expected: unknown): void; ok(name: string, cond: boolean): void };

export async function run(t: T) {
  // ---- shell quoting / cURL ----
  t.eq("shellQuote plain", shellQuote("https://a.b/c"), "https://a.b/c");
  t.eq("shellQuote space", shellQuote("a b"), "'a b'");
  t.eq("shellQuote single quote", shellQuote("it's"), `'it'\\''s'`);
  t.eq("shellQuote empty", shellQuote(""), "''");
  t.eq("shellQuote $ not expanded", shellQuote("$HOME"), "'$HOME'");
  t.eq(
    "toCurl POST",
    toCurl({
      url: "https://api.example.com/x?a=1&b=2",
      method: "POST",
      headers: [{ name: "Content-Type", value: "application/json" }, { name: "", value: "" }],
      body: `{"name":"O'Brien"}`,
      timeout_ms: 5000,
    }),
    `curl \\\n  -X POST \\\n  -H 'Content-Type: application/json' \\\n  --data-raw '{"name":"O'\\''Brien"}' \\\n  --max-time 5 \\\n  'https://api.example.com/x?a=1&b=2'`,
  );
  t.eq("toCurl HEAD drops body", toCurl({ url: "https://x.io", method: "HEAD", headers: [], body: "zzz" }), "curl \\\n  --head \\\n  https://x.io");
  t.eq("toCurl GET minimal", toCurl({ url: "https://x.io", method: "GET", headers: [] }), "curl \\\n  https://x.io");

  // ---- URL / header validation ----
  t.ok("url ok", validateProbeUrl("https://api.github.com") === null);
  t.ok("url no scheme", (validateProbeUrl("api.github.com") ?? "").includes("scheme"));
  t.ok("url ftp", (validateProbeUrl("ftp://x.io") ?? "").includes("http"));
  t.ok("url creds", (validateProbeUrl("https://u:p@x.io") ?? "").includes("credentials"));
  t.ok("header bad name", validateHeaders([{ name: "Bad Name", value: "x" }]) !== null);
  t.ok("header empty row ok", validateHeaders([{ name: "", value: "" }]) === null);

  // ---- stats ----
  t.eq("stats empty", latencyStats([]), null);
  t.eq("stats odd", latencyStats([300, 100, 200]), { count: 3, min: 100, max: 300, avg: 200, p50: 200 });
  t.eq("stats even p50", latencyStats([10, 40, 20, 30])?.p50, 25);
  t.eq("stats single", latencyStats([42]), { count: 1, min: 42, max: 42, avg: 42, p50: 42 });
  t.eq("percentile p90", percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 90), 9.1);

  // ---- OpenAPI ----
  const yaml = `openapi: 3.0.3
info: {title: Pets, version: "1"}
tags: [{name: pets, description: Pet ops}]
paths:
  /pets/{id}:
    parameters:
      - {name: id, in: path, schema: {type: string}}
      - {name: verbose, in: query, schema: {type: boolean}}
    get:
      tags: [pets]
      parameters:
        - {name: verbose, in: query, required: true, schema: {type: integer}}
      responses:
        "404": {description: nope}
        "200":
          description: ok
          content:
            application/json:
              schema: {$ref: "#/components/schemas/Pet"}
  /health:
    get:
      responses:
        default: {$ref: "#/components/responses/Err"}
components:
  responses:
    Err: {description: error}
  schemas:
    Pet:
      type: object
      properties:
        parent: {$ref: "#/components/schemas/Pet"}
    A: {$ref: "#/components/schemas/B"}
    B: {$ref: "#/components/schemas/A"}
`;
  const r = parseOpenApi(yaml);
  t.ok("yaml parses", r.ok);
  if (r.ok) {
    const s = r.spec;
    t.eq("yaml format", s.format, "yaml");
    t.eq("groups", s.groups.map((g) => g.name), ["pets", UNTAGGED]);
    t.eq("tag description", s.groups[0].description, "Pet ops");
    const op = s.groups[0].operations[0];
    t.eq("op method/path", `${op.method} ${op.path}`, "GET /pets/{id}");
    t.eq("param merge count", op.parameters.length, 2);
    const verbose = op.parameters.find((p) => p.name === "verbose");
    t.eq("param override", [verbose?.required, (verbose?.schema as { type: string }).type], [true, "integer"]);
    t.eq("path param required", op.parameters.find((p) => p.name === "id")?.required, true);
    t.eq("responses sorted", op.responses.map((x) => x.status), ["200", "404"]);
    t.eq("response $ref resolved", s.groups[1].operations[0].responses[0].description, "error");
    t.eq("anchor", op.anchor, "op-get-pets-id");
    t.eq("schemas", s.schemas.map((x) => x.anchor), ["schema-pet", "schema-a", "schema-b"]);
    const cyc = deref(s.doc as Json, { $ref: "#/components/schemas/A" });
    t.ok("cycle detected", cyc.circular);
    const self = deref(s.doc as Json, { $ref: "#/components/schemas/Pet" });
    t.ok("self ref resolves one level", !self.circular && (self.value as { type: string }).type === "object");
    const again = deref(s.doc as Json, { $ref: "#/components/schemas/Pet" }, new Set(self.refs));
    t.ok("self ref cycle on second visit", again.circular);
    const remote = deref(s.doc as Json, { $ref: "other.yaml#/Pet" });
    t.eq("remote ref unresolved", remote.unresolved, "other.yaml#/Pet");
  }

  const json = parseOpenApi(JSON.stringify({ openapi: "3.1.0", info: { title: "J", version: "2" }, paths: { "/a": { post: { responses: { "201": { description: "c" } } } } } }));
  t.ok("json parses", json.ok && json.spec.format === "json" && json.spec.operations[0].method === "POST");

  const sw = parseOpenApi(`swagger: "2.0"\ninfo: {title: x, version: "1"}\npaths: {}`);
  t.ok("swagger rejected", !sw.ok && sw.errors[0].includes("Swagger 2.0"));
  const missing = parseOpenApi(`openapi: 3.0.0\ninfo: {version: "1"}`);
  t.ok("missing title+paths", !missing.ok && missing.errors.length === 2);
  const badJson = parseOpenApi(`{\n  "openapi": "3.0.0",\n  "info": }`);
  t.ok("json error has line", !badJson.ok && /line 3/.test(badJson.errors[0]));
  const badYaml = parseOpenApi(`openapi: 3.0.0\ninfo:\n  title: [unclosed\n`);
  t.ok("yaml error has line", !badYaml.ok && /line \d+, column \d+/.test(badYaml.errors[0]));
  t.ok("empty input", !parseOpenApi("  ").ok);
  t.eq("pointer escape", resolvePointer({ "a/b": { "c~d": 1 } }, "#/a~1b/c~0d"), 1);
  t.eq("slugify", slugify("/users/{id}/Posts"), "users-id-posts");
}
