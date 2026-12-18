#!/usr/bin/env node
// Pulseboard CI: run your API checks once (e.g. against a staging deploy) and fail the build on failures.
// Dependency-free; needs Node 18+ (built-in fetch).
//
//   PULSEBOARD_API_KEY=pbk_... node pulseboard-ci.mjs --project <id> [--base-url https://staging.example.com]
//   node pulseboard-ci.mjs --spec openapi.yaml --base-url https://staging.example.com
//
// Options (flags or env):
//   --api-key       PULSEBOARD_API_KEY      workspace API key with the checks:run scope (required)
//   --api-url       PULSEBOARD_API_URL      default https://app.pulseboard.dev
//   --project       PULSEBOARD_PROJECT      project whose monitors to run
//   --monitors      PULSEBOARD_MONITORS     comma-separated monitor ids (optional subset)
//   --spec          PULSEBOARD_SPEC         path to an OpenAPI / Postman / Insomnia / HAR file to smoke-test instead
//   --base-url      PULSEBOARD_BASE_URL     point the checks at this URL (e.g. a preview deployment)
//   --allow-writes  PULSEBOARD_ALLOW_WRITES "true" to also run POST/PUT/PATCH/DELETE monitors that allow it
//   --fail-on       PULSEBOARD_FAIL_ON      "down" (default) or "degraded" (slow also fails)
//   --json                                  print the raw JSON result
// Exit codes: 0 all passed, 1 a check failed, 2 usage / connection error.

import { readFile, appendFile } from "node:fs/promises";

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) continue;
    const [k, inline] = a.slice(2).split("=", 2);
    if (inline !== undefined) out[k] = inline;
    else if (argv[i + 1] && !argv[i + 1].startsWith("--")) out[k] = argv[++i];
    else out[k] = "true";
  }
  return out;
}

const args = parseArgs(process.argv.slice(2));
const env = process.env;
const opt = (flag, name, dflt) => args[flag] ?? (env[name] && env[name] !== "" ? env[name] : dflt);

const apiKey = opt("api-key", "PULSEBOARD_API_KEY");
const apiUrl = opt("api-url", "PULSEBOARD_API_URL", "https://app.pulseboard.dev").replace(/\/+$/, "");
const project = opt("project", "PULSEBOARD_PROJECT");
const monitors = opt("monitors", "PULSEBOARD_MONITORS");
const specPath = opt("spec", "PULSEBOARD_SPEC");
const baseUrl = opt("base-url", "PULSEBOARD_BASE_URL");
const allowWrites = String(opt("allow-writes", "PULSEBOARD_ALLOW_WRITES", "false")).toLowerCase() === "true";
const failOn = opt("fail-on", "PULSEBOARD_FAIL_ON", "down");
const asJson = args.json === "true";

function die(msg) {
  console.error(`pulseboard-ci: ${msg}`);
  process.exit(2);
}

if (!apiKey) die("missing API key. Set PULSEBOARD_API_KEY (create one in Pulseboard → Settings → API keys).");
if (!project && !specPath) die("pass --project <id> or --spec <file>.");
if (!["down", "degraded"].includes(failOn)) die('--fail-on must be "down" or "degraded".');

const body = { allow_writes: allowWrites, fail_on: failOn };
if (project) body.project_id = project;
if (monitors) body.monitor_ids = monitors.split(",").map((s) => s.trim()).filter(Boolean);
if (baseUrl) body.base_url = baseUrl;
if (specPath) {
  try {
    body.spec = await readFile(specPath, "utf8");
  } catch (e) {
    die(`can't read ${specPath}: ${e.message}`);
  }
}

let res, payload;
try {
  res = await fetch(`${apiUrl}/api/v1/ci/run`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${apiKey}`, "User-Agent": "pulseboard-ci/1.0" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(300_000),
  });
  payload = await res.json().catch(() => null);
} catch (e) {
  die(`couldn't reach ${apiUrl}: ${e.message}`);
}
if (!res.ok || !payload?.success) {
  const err = payload?.error;
  die(`${res.status} ${err?.code ?? ""} ${err?.message ?? "unexpected response"}`.trim());
}

const { summary, checks, source } = payload.data;
if (asJson) {
  console.log(JSON.stringify(payload.data, null, 2));
} else {
  const what = source.type === "import" ? `import “${source.title}”` : `project “${source.project_name}”`;
  console.log(`Pulseboard: ${what}${summary.base_url ? ` against ${summary.base_url}` : ""}\n`);
  for (const c of checks) {
    const mark = c.status === "passed" ? "PASS" : c.status === "failed" ? "FAIL" : "SKIP";
    const facts = [c.status_code, c.latency_ms != null ? `${c.latency_ms} ms` : null].filter((x) => x != null).join(", ");
    console.log(`  ${mark}  ${c.method} ${c.name}${facts ? `  (${facts})` : ""}`);
    if (c.status === "failed") {
      if (c.headline) console.log(`        Why: ${c.headline}`);
      if (c.who === "third_party") console.log("        This is on the provider's side, not yours.");
      for (const s of c.suggestions ?? []) console.log(`        - ${s}`);
    } else if (c.status === "skipped" && c.reason) {
      console.log(`        ${c.reason}`);
    } else if (c.note) {
      console.log(`        ${c.note}`);
    }
  }
  console.log(`\n${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped in ${(summary.duration_ms / 1000).toFixed(1)}s`);
}

if (env.GITHUB_STEP_SUMMARY) {
  const rows = checks.map((c) => `| ${c.status === "passed" ? "✅" : c.status === "failed" ? "❌" : "⏭️"} | ${c.method} ${c.name} | ${c.status_code ?? ""} | ${(c.headline ?? c.reason ?? "").replace(/\|/g, "\\|")} |`);
  const md = [`### Pulseboard checks: ${summary.passed} passed, ${summary.failed} failed, ${summary.skipped} skipped`, "", "| | Check | Status | Why |", "|---|---|---|---|", ...rows, ""].join("\n");
  await appendFile(env.GITHUB_STEP_SUMMARY, md).catch(() => {});
}
if (env.GITHUB_OUTPUT) {
  await appendFile(env.GITHUB_OUTPUT, `passed=${summary.passed}\nfailed=${summary.failed}\nskipped=${summary.skipped}\n`).catch(() => {});
}

process.exit(summary.ok ? 0 : 1);
