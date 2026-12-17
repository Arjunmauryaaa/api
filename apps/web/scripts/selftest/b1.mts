import { tokenizeShell, parseCurl, curlToFetch, curlToPython, pyLiteral } from "../../lib/tools/curl";
import { parseCron, describeCron, nextRuns } from "../../lib/tools/cron";
import { decodeJwt, formatDuration } from "../../lib/tools/jwt";
import { searchStatuses, STATUS_BY_CODE, HTTP_STATUSES } from "../../lib/tools/http-status";

type T = { eq(name: string, actual: unknown, expected: unknown): void; ok(name: string, cond: boolean): void };

const b64url = (s: string) => Buffer.from(s, "utf8").toString("base64url");
const makeJwt = (header: object, payload: object, sig = "c2ln") => `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}.${sig}`;

function describe(expr: string): string {
  const p = parseCron(expr);
  return p.ok ? describeCron(p).text : `ERR ${p.error}`;
}
function cronErr(expr: string): string {
  const p = parseCron(expr);
  return p.ok ? "ok" : p.error;
}

export async function run(t: T) {
  /* ---------------- curl tokenizer ---------------- */
  t.eq("curl tokenize: quotes and escapes", tokenizeShell(`curl 'a b' "c \\"d\\" $x" e\\ f ''`), ["curl", "a b", 'c "d" $x', "e f", ""]);
  t.eq("curl tokenize: single quotes keep backslashes", tokenizeShell(`curl 'a\\nb'`), ["curl", "a\\nb"]);
  t.eq("curl tokenize: ANSI-C quoting", tokenizeShell(`curl $'line1\\nline2\\x41'`), ["curl", "line1\nline2A"]);
  t.eq("curl tokenize: backslash continuation", tokenizeShell("curl \\\n  -H 'A: 1' \\\r\n  https://x.dev"), ["curl", "-H", "A: 1", "https://x.dev"]);
  t.eq(
    "curl tokenize: Windows ^ continuation and ^\" escapes",
    tokenizeShell('curl ^"https://x.dev/a^" ^\n  -H ^"Accept: application/json^" ^\n  --data-raw ^"^{^\\^"a^\\^":1^}^"'),
    ["curl", "https://x.dev/a", "-H", "Accept: application/json", "--data-raw", '{"a":1}'],
  );
  let threw = false;
  try {
    tokenizeShell("curl 'unterminated");
  } catch {
    threw = true;
  }
  t.ok("curl tokenize: unterminated quote throws", threw);

  /* ---------------- curl parser ---------------- */
  const p1 = parseCurl(`$ curl -sSL -XPOST https://api.example.com/v1/items -H'Content-Type: application/json' --data='{"a":1}' -m 2.5`);
  t.ok("curl parse: ok", p1.ok);
  if (p1.ok) {
    t.eq("curl parse: method from -XPOST", p1.request.method, "POST");
    t.eq("curl parse: header from -H'..'", p1.request.headers, [["Content-Type", "application/json"]]);
    t.eq("curl parse: --data=value form", p1.request.body?.kind, "json");
    t.eq("curl parse: timeout", p1.request.timeoutSeconds, 2.5);
    t.eq("curl parse: -L from cluster", p1.request.followRedirects, true);
    t.eq("curl parse: -s -S ignored", p1.request.ignored, ["-s", "-S"]);
  }
  t.eq("curl parse: not curl", parseCurl("wget https://x.dev").ok, false);
  t.eq("curl parse: no URL", parseCurl("curl -H 'A: b'").ok, false);
  const pg = parseCurl(`curl -G https://x.dev/search?x=1 -d q=hello --data-urlencode 'name=a b&c'`);
  t.ok("curl parse: -G ok", pg.ok);
  if (pg.ok) {
    t.eq("curl parse: -G moves data to query", pg.request.url, "https://x.dev/search?x=1&q=hello&name=a%20b%26c");
    t.eq("curl parse: -G method GET", pg.request.method, "GET");
    t.eq("curl parse: -G no body", pg.request.body, null);
  }
  const pu = parseCurl(`curl -x proxy:8080 --retry 3 --cert c.pem -v https://x.dev --frobnicate`);
  t.ok("curl parse: unsupported ok", pu.ok);
  if (pu.ok) {
    t.eq("curl parse: unsupported listed", pu.request.unsupported, ["-x", "--retry", "--cert", "--frobnicate"]);
    t.eq("curl parse: verbose ignored", pu.request.ignored, ["-v"]);
    t.eq("curl parse: url after unsupported args", pu.request.url, "https://x.dev");
  }
  const pj = parseCurl(`curl --json '{"x":true}' https://x.dev`);
  if (pj.ok) {
    t.eq("curl parse: --json headers", pj.request.headers, [
      ["Content-Type", "application/json"],
      ["Accept", "application/json"],
    ]);
    t.eq("curl parse: --json POST", pj.request.method, "POST");
  } else t.ok("curl parse: --json", false);
  const ph = parseCurl("curl -I example.com");
  if (ph.ok) {
    t.eq("curl parse: -I HEAD", ph.request.method, "HEAD");
    t.eq("curl parse: scheme added", ph.request.url, "http://example.com");
  } else t.ok("curl parse: -I", false);

  /* ---------------- curl → fetch ---------------- */
  const f1 = curlToFetch(`curl https://api.example.com/v1/items -H 'Content-Type: application/json' -d '{"name":"Arjun","ok":true,"n":null}' -u 'admin:p"w'`);
  t.ok("fetch: ok", f1.ok);
  if (f1.ok) {
    t.ok("fetch: JSON.stringify body", f1.code.includes('body: JSON.stringify({\n    "name": "Arjun",\n    "ok": true,\n    "n": null\n  }),'));
    t.ok("fetch: method POST", f1.code.includes('method: "POST",'));
    t.ok("fetch: basic auth escaped", f1.code.includes('"Authorization": "Basic " + btoa("admin:p\\"w"),'));
  }
  const f2 = curlToFetch(`curl -F 'file=@photo.jpg' -F name=Riya https://x.dev/up -k`);
  if (f2.ok) {
    t.ok("fetch: FormData", f2.code.includes("const form = new FormData();") && f2.code.includes('form.append("name", "Riya");'));
    t.ok("fetch: file placeholder", f2.code.includes('new Blob([/* contents of photo.jpg */]), "photo.jpg"'));
    t.ok("fetch: -k warning", f2.warnings.some((w) => w.includes("--insecure")));
  } else t.ok("fetch: multipart", false);
  const f3 = curlToFetch(`curl -m 5 https://x.dev`);
  if (f3.ok) t.ok("fetch: timeout signal", f3.code.includes("signal: AbortSignal.timeout(5000),") && !f3.code.includes("method:"));

  /* ---------------- curl → python ---------------- */
  const y1 = curlToPython(`curl https://api.example.com/v1/items -H 'Content-Type: application/json' -H 'X-Key: k' -d '{"name":"Arjun","ok":true,"n":null,"list":[1,2.5]}' -u admin:secret -m 10`);
  t.ok("python: ok", y1.ok);
  if (y1.ok) {
    t.ok("python: json= payload", y1.code.includes('payload = {\n    "name": "Arjun",\n    "ok": True,\n    "n": None,\n    "list": [\n        1,\n        2.5,\n    ],\n}'));
    t.ok("python: Content-Type dropped for json=", !y1.code.includes('"Content-Type"') && y1.code.includes('"X-Key": "k"'));
    t.ok("python: call", y1.code.includes('response = requests.post(\n    url,\n    headers=headers,\n    json=payload,\n    auth=("admin", "secret"),\n    timeout=10,\n)'));
  }
  const y2 = curlToPython(`curl -F 'file=@report.pdf;type=application/pdf' -F client_id=42 https://x.dev/up`);
  if (y2.ok) {
    t.ok("python: files tuple with type", y2.code.includes('"file": ("report.pdf", open("report.pdf", "rb"), "application/pdf"),'));
    t.ok("python: plain field as (None, value)", y2.code.includes('"client_id": (None, "42"),'));
    t.ok("python: files=files", y2.code.includes("files=files"));
  } else t.ok("python: multipart", false);
  const y3 = curlToPython(`curl -d 'a=1&b=hello%20world' https://x.dev/form`);
  if (y3.ok) t.ok("python: form data dict", y3.code.includes('data = {\n    "a": "1",\n    "b": "hello world",\n}') && y3.code.includes("data=data"));
  const y4 = curlToPython(`curl -X PURGE https://x.dev/cache`);
  if (y4.ok) t.ok("python: custom method", y4.code.includes('requests.request("PURGE", url'));
  t.eq("python literal: escapes", pyLiteral({ 'q"': "a\nb\\", e: [], o: {}, f: false }), '{\n    "q\\"": "a\\nb\\\\",\n    "e": [],\n    "o": {},\n    "f": False,\n}');

  /* ---------------- cron ---------------- */
  t.eq("cron: business hours", describe("*/15 9-17 * * MON-FRI"), "Every 15 minutes, between 09:00 and 17:59, Monday through Friday");
  t.eq("cron: monthly", describe("0 0 1 * *"), "At 00:00 on day 1 of the month");
  t.eq("cron: every minute", describe("* * * * *"), "Every minute");
  t.eq("cron: list of times", describe("30 8,17 * * *"), "At 08:30 and 17:30 every day");
  t.eq("cron: weekday", describe("0 9 * * 1"), "At 09:00 on Monday");
  t.eq("cron: minute past every hour", describe("5 * * * *"), "At minute 5 past every hour");
  t.eq("cron: OR semantics", describe("0 0 13 * 5"), "At 00:00 on day 13 of the month, or on Friday");
  t.eq("cron: @weekly macro", describe("@weekly"), "At 00:00 on Sunday");
  t.eq("cron: month step", describe("0 0 1 */3 *"), "At 00:00 on day 1 of the month, in January, April, July and October");
  t.eq("cron: dow 7 is Sunday", describe("0 0 * * 7"), "At 00:00 on Sunday");
  t.eq("cron: lowercase names", describe("0 6 * jan,jul sun"), "At 06:00 on Sunday, in January and July");
  t.eq("cron: out of range", cronErr("75 * * * *"), "Minute value 75 is out of range 0–59.");
  t.eq("cron: field count", cronErr("* * * *"), "Expected 5 fields (minute hour day-of-month month day-of-week) but found 4.");
  t.ok("cron: 6 fields mentions seconds", cronErr("0 * * * * *").includes("Seconds"));
  t.eq("cron: reversed range", cronErr("0 5-2 * * *"), "Hour range 5-2 is reversed: the start must not be after the end.");
  t.eq("cron: zero step", cronErr("*/0 * * * *"), "Minute step cannot be 0.");
  t.ok("cron: bad name", cronErr("0 0 * FOO *").startsWith('"FOO" is not a valid month value'));
  t.ok("cron: impossible date", cronErr("0 0 31 2 *").includes("can never run"));
  t.ok("cron: L rejected", cronErr("0 0 L * *").includes("non-standard"));
  t.ok("cron: unknown macro", cronErr("@fortnightly").startsWith("Unknown macro"));

  const pc = parseCron("*/15 9-17 * * MON-FRI");
  if (pc.ok) {
    const runs = nextRuns(pc.normalized, { from: new Date("2026-12-18T17:50:00Z"), tz: "UTC", count: 3 }).map((d) => d.toISOString());
    t.eq("cron: next runs skip weekend (UTC)", runs, ["2026-12-21T09:00:00.000Z", "2026-12-21T09:15:00.000Z", "2026-12-21T09:30:00.000Z"]);
  }
  const pk = parseCron("@daily");
  if (pk.ok) {
    const runs = nextRuns(pk.normalized, { from: new Date("2026-12-17T10:00:00Z"), tz: "Asia/Kolkata", count: 2 }).map((d) => d.toISOString());
    t.eq("cron: next runs in Asia/Kolkata", runs, ["2026-12-17T18:30:00.000Z", "2026-12-18T18:30:00.000Z"]);
  }
  const por = parseCron("0 0 13 * 5");
  if (por.ok) {
    const runs = nextRuns(por.normalized, { from: new Date("2026-01-01T00:00:00Z"), tz: "UTC", count: 3 }).map((d) => d.toISOString().slice(0, 10));
    t.eq("cron: OR semantics in run times", runs, ["2026-01-02", "2026-01-09", "2026-01-13"]);
  }

  /* ---------------- jwt ---------------- */
  const now = new Date("2026-12-17T10:00:00Z");
  const nowS = now.getTime() / 1000;
  const tok = makeJwt({ alg: "HS256", typ: "JWT" }, { sub: "42", name: "Ananya — मुख्य ✓", iat: nowS - 60, exp: nowS + 2 * 3600 + 14 * 60 });
  const d1 = decodeJwt(`Bearer ${tok}`, now);
  t.ok("jwt: decodes", d1.ok);
  if (d1.ok) {
    t.eq("jwt: UTF-8 payload", (d1.jwt.payload as { name: string }).name, "Ananya — मुख्य ✓");
    t.eq("jwt: header alg", d1.jwt.header.alg, "HS256");
    t.eq("jwt: valid for", d1.jwt.status, { kind: "valid", text: "Not expired: valid for 2 h 14 min" });
    t.eq("jwt: time claims", d1.jwt.times.map((x) => x.claim), ["exp", "iat"]);
  }
  const expired = decodeJwt(makeJwt({ alg: "RS256" }, { exp: nowS - 3 * 86400 - 3600 }), now);
  t.eq("jwt: expired", expired.ok && expired.jwt.status, { kind: "expired", text: "Expired 3 days 1 h ago" });
  const nbf = decodeJwt(makeJwt({ alg: "RS256" }, { nbf: nowS + 90 }), now);
  t.eq("jwt: not yet valid", nbf.ok && nbf.jwt.status.kind, "not-yet-valid");
  const none = decodeJwt(makeJwt({ alg: "none" }, { sub: "x" }, ""), now);
  t.ok("jwt: alg none warning", none.ok && none.jwt.warnings.some((w) => w.includes("unsigned")) && none.jwt.status.kind === "no-expiry");
  const two = decodeJwt("abc.def", now);
  t.ok("jwt: two parts error", !two.ok && two.error.includes("3 parts"));
  const badb64 = decodeJwt("ab$c.eyJ9.x", now);
  t.ok("jwt: bad base64url", !badb64.ok && badb64.error.startsWith("The header contains"));
  const notJson = decodeJwt(`${b64url("hello")}.${b64url("{}")}.x`, now);
  t.ok("jwt: header not JSON", !notJson.ok && notJson.error.includes("not valid JSON"));
  const jwe = decodeJwt("a.b.c.d.e", now);
  t.ok("jwt: JWE detected", !jwe.ok && jwe.error.includes("JWE"));
  t.eq("jwt: duration seconds", formatDuration(45_000), "45 s");

  /* ---------------- http status ---------------- */
  t.eq("http: 429 present", STATUS_BY_CODE.get(429)?.name, "Too Many Requests");
  t.eq("http: search by code prefix", searchStatuses("42").map((s) => s.code), [421, 422, 423, 424, 425, 426, 428, 429]);
  t.eq("http: search by class", searchStatuses("5xx").length, HTTP_STATUSES.filter((s) => s.cls === "5xx").length);
  t.eq("http: search by name", searchStatuses("gateway timeout")[0]?.code, 504);
  const rfc9110 = [100, 101, 200, 201, 202, 203, 204, 205, 206, 300, 301, 302, 303, 304, 305, 306, 307, 308, ...Array.from({ length: 18 }, (_, i) => 400 + i), 421, 422, 426, 500, 501, 502, 503, 504, 505];
  t.ok("http: all RFC 9110 codes covered", rfc9110.every((c) => STATUS_BY_CODE.has(c)));
  t.eq("http: codes unique", new Set(HTTP_STATUSES.map((s) => s.code)).size, HTTP_STATUSES.length);
}
