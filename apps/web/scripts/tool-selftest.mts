/**
 * Sanity checks for the pure free-tool logic (JSON parse/diff/schema/validate, cURL, cron, JWT, probe helpers, OpenAPI).
 * Run from apps/web:  npx tsx scripts/tool-selftest.mts
 * Exits with code 1 if any check fails.
 */
import { isDeepStrictEqual, inspect } from "node:util";
import { run as runJson } from "./selftest/json.mjs";
import { run as runB1 } from "./selftest/b1.mjs";
import { run as runB2 } from "./selftest/b2.mjs";

let passed = 0;
const failures: string[] = [];

function makeT(area: string) {
  return {
    eq(name: string, actual: unknown, expected: unknown) {
      if (isDeepStrictEqual(actual, expected)) passed++;
      else
        failures.push(
          `[${area}] ${name}\n    expected: ${inspect(expected, { depth: 6 })}\n    actual:   ${inspect(actual, { depth: 6 })}`,
        );
    },
    ok(name: string, cond: boolean) {
      if (cond) passed++;
      else failures.push(`[${area}] ${name}`);
    },
  };
}

const areas: [string, (t: ReturnType<typeof makeT>) => Promise<void>][] = [
  ["json", runJson],
  ["curl/cron/jwt/http-status", runB1],
  ["probe/openapi", runB2],
];

for (const [area, fn] of areas) {
  try {
    await fn(makeT(area));
  } catch (e) {
    failures.push(`[${area}] threw: ${(e as Error).stack ?? e}`);
  }
}

if (failures.length) {
  console.error(`\n${failures.length} check(s) failed:\n`);
  for (const f of failures) console.error(`  ✗ ${f}`);
  console.error(`\n${passed} passed, ${failures.length} failed`);
  process.exit(1);
}
console.log(`All tool self-tests passed (${passed} checks).`);
