/** Single source of truth for the free tools directory, sitemap, related-tool links and tool page metadata. */

export type ToolCategory = "json" | "api-testing" | "http" | "auth" | "dev-utils" | "docs";

export const TOOL_CATEGORIES: { id: ToolCategory; label: string }[] = [
  { id: "json", label: "JSON tools" },
  { id: "api-testing", label: "API testing" },
  { id: "http", label: "HTTP tools" },
  { id: "auth", label: "Authentication" },
  { id: "dev-utils", label: "Developer utilities" },
  { id: "docs", label: "Documentation" },
];

/** "browser": all processing is local. "server": the request goes through our backend checker. */
export type ToolPrivacy = "browser" | "server";

export type ToolSlug =
  | "json-formatter"
  | "json-validator"
  | "json-diff"
  | "json-schema-generator"
  | "api-response-validator"
  | "api-status-checker"
  | "response-time-checker"
  | "http-status-code-lookup"
  | "jwt-decoder"
  | "curl-to-fetch"
  | "curl-to-python"
  | "cron-expression-parser"
  | "openapi-viewer";

export type ToolInfo = {
  slug: ToolSlug;
  /** Short name used in cards, breadcrumbs and the H1. */
  name: string;
  /** <title> (the site template appends the product name). */
  title: string;
  /** Meta description (aim for 140–160 characters). */
  description: string;
  /** One-line card summary in the directory. */
  summary: string;
  categories: ToolCategory[];
  privacy: ToolPrivacy;
  keywords: string[];
  related: ToolSlug[];
  guide?: { href: string; label: string };
};

export const TOOLS: ToolInfo[] = [
  {
    slug: "json-formatter",
    name: "JSON Formatter",
    title: "JSON Formatter and Beautifier with Error Locations",
    description:
      "Format, minify and validate JSON in your browser. See the exact line and column of syntax errors, choose 2 or 4 space indentation, copy or download the result.",
    summary: "Format, minify and validate JSON with exact line and column for syntax errors.",
    categories: ["json"],
    privacy: "browser",
    keywords: ["json", "format", "beautify", "pretty print", "minify", "lint"],
    related: ["json-validator", "json-diff", "json-schema-generator"],
    guide: { href: "/resources/guides/how-to-validate-json-api-responses", label: "How to validate JSON API responses" },
  },
  {
    slug: "json-validator",
    name: "JSON Validator",
    title: "JSON Validator: Syntax, JSON Schema and Expected Example Checks",
    description:
      "Validate JSON syntax with exact error locations, check data against a JSON Schema (draft 2020-12), or compare it with an expected example to find missing and unexpected keys.",
    summary: "Check syntax, validate against JSON Schema or compare with an expected example.",
    categories: ["json", "api-testing"],
    privacy: "browser",
    keywords: ["json", "validate", "json schema", "ajv", "lint", "missing fields"],
    related: ["json-schema-generator", "api-response-validator", "json-formatter"],
    guide: { href: "/resources/guides/how-to-validate-json-api-responses", label: "How to validate JSON API responses" },
  },
  {
    slug: "json-diff",
    name: "JSON Diff",
    title: "JSON Diff: Compare Two JSON Documents Semantically",
    description:
      "Compare two JSON documents by structure, not text. Ignores key order and whitespace, lists added, removed and changed values with full paths, and exports a report.",
    summary: "Structural diff of two JSON documents with full paths and old to new values.",
    categories: ["json", "api-testing"],
    privacy: "browser",
    keywords: ["json", "diff", "compare", "changes", "breaking changes"],
    related: ["json-schema-generator", "api-response-validator", "json-formatter"],
    guide: { href: "/resources/guides/how-to-detect-breaking-api-changes", label: "How to detect breaking API changes" },
  },
  {
    slug: "json-schema-generator",
    name: "JSON Schema Generator",
    title: "JSON Schema Generator: Infer a Draft 2020-12 Schema from JSON",
    description:
      "Generate a JSON Schema (draft 2020-12) from an example JSON document. Detects integers, nested objects, array item types and common formats such as email, date-time and URI.",
    summary: "Infer a draft 2020-12 JSON Schema from an example document.",
    categories: ["json", "docs"],
    privacy: "browser",
    keywords: ["json schema", "generate", "infer", "draft 2020-12", "contract"],
    related: ["api-response-validator", "json-validator", "openapi-viewer"],
    guide: { href: "/resources/guides/how-to-validate-json-api-responses", label: "How to validate JSON API responses" },
  },
  {
    slug: "api-response-validator",
    name: "API Response Validator",
    title: "API Response Validator: Check a JSON Response Against a Schema",
    description:
      "Paste an API response and a JSON Schema to get a pass or fail result with missing fields, type mismatches and unexpected fields at their exact paths. Export the report.",
    summary: "Validate an API response against a schema and list every problem by path.",
    categories: ["api-testing", "json"],
    privacy: "browser",
    keywords: ["api", "response", "validate", "schema", "contract test"],
    related: ["json-schema-generator", "api-status-checker", "json-diff"],
    guide: { href: "/resources/guides/how-to-validate-json-api-responses", label: "How to validate JSON API responses" },
  },
  {
    slug: "api-status-checker",
    name: "API Status Checker",
    title: "API Status Checker: Test an Endpoint's Status, Headers and Timing",
    description:
      "Send a GET, POST, PUT, PATCH, DELETE or HEAD request to a public API endpoint and see the status code, response time breakdown, headers and body. Copy the request as cURL.",
    summary: "Send a request to a public endpoint and inspect status, timing, headers and body.",
    categories: ["api-testing", "http"],
    privacy: "server",
    keywords: ["api", "status", "uptime", "http request", "endpoint test", "is it down"],
    related: ["response-time-checker", "http-status-code-lookup", "api-response-validator"],
    guide: { href: "/resources/guides/how-to-monitor-a-rest-api", label: "How to monitor a REST API" },
  },
  {
    slug: "response-time-checker",
    name: "API Response Time Checker",
    title: "API Response Time Checker: Measure Latency Over Several Samples",
    description:
      "Measure an API endpoint's response time with up to five sequential requests. See min, average, max and median latency, status codes and response sizes per sample.",
    summary: "Measure latency over up to five samples with min, average, max and median.",
    categories: ["api-testing", "http"],
    privacy: "server",
    keywords: ["latency", "response time", "performance", "api speed", "ttfb"],
    related: ["api-status-checker", "http-status-code-lookup", "cron-expression-parser"],
    guide: { href: "/resources/guides/how-to-monitor-a-rest-api", label: "How to monitor a REST API" },
  },
  {
    slug: "http-status-code-lookup",
    name: "HTTP Status Code Lookup",
    title: "HTTP Status Codes: Meanings, Causes and Troubleshooting",
    description:
      "Look up any HTTP status code from 100 to 511. Each entry explains what the code means, common causes and how to troubleshoot it, based on RFC 9110 and related standards.",
    summary: "Meaning, common causes and troubleshooting for every standard status code.",
    categories: ["http"],
    privacy: "browser",
    keywords: ["http status", "status code", "404", "500", "429", "503", "rfc 9110"],
    related: ["api-status-checker", "response-time-checker", "curl-to-fetch"],
    guide: { href: "/resources/guides/what-is-http-429-error", label: "What is an HTTP 429 error?" },
  },
  {
    slug: "jwt-decoder",
    name: "JWT Decoder",
    title: "JWT Decoder: Inspect Header, Payload and Expiry in Your Browser",
    description:
      "Decode a JSON Web Token locally in your browser. See the header and payload, exp, iat and nbf as readable dates, and whether the token has expired. Nothing is uploaded.",
    summary: "Decode JWT header and payload and check expiry, entirely in your browser.",
    categories: ["auth"],
    privacy: "browser",
    keywords: ["jwt", "json web token", "decode", "bearer", "exp", "claims"],
    related: ["api-status-checker", "json-formatter", "curl-to-fetch"],
  },
  {
    slug: "curl-to-fetch",
    name: "cURL to Fetch",
    title: "cURL to JavaScript Fetch Converter",
    description:
      "Convert a cURL command into JavaScript fetch code with async/await. Handles quoting, line continuations, headers, JSON and form bodies, basic auth, and lists unsupported options.",
    summary: "Turn a cURL command into JavaScript fetch code.",
    categories: ["dev-utils", "http"],
    privacy: "browser",
    keywords: ["curl", "fetch", "javascript", "convert", "http request"],
    related: ["curl-to-python", "api-status-checker", "json-formatter"],
  },
  {
    slug: "curl-to-python",
    name: "cURL to Python",
    title: "cURL to Python Requests Converter",
    description:
      "Convert a cURL command into Python code using the requests library. Supports headers, JSON and form data, multipart files, basic auth and timeouts, and flags unsupported options.",
    summary: "Turn a cURL command into Python requests code.",
    categories: ["dev-utils", "http"],
    privacy: "browser",
    keywords: ["curl", "python", "requests", "convert", "http request"],
    related: ["curl-to-fetch", "api-status-checker", "json-formatter"],
  },
  {
    slug: "cron-expression-parser",
    name: "Cron Expression Parser",
    title: "Cron Expression Parser: Plain-English Description and Next Run Times",
    description:
      "Parse a five-field cron expression or macro such as @daily. Get a plain-English description, specific validation errors, and the next 10 run times in your time zone and UTC.",
    summary: "Explain a cron expression in plain English and list its next 10 runs.",
    categories: ["dev-utils"],
    privacy: "browser",
    keywords: ["cron", "crontab", "schedule", "parser", "next run"],
    related: ["response-time-checker", "api-status-checker", "json-formatter"],
    guide: { href: "/resources/guides/how-to-monitor-a-rest-api", label: "How to monitor a REST API" },
  },
  {
    slug: "openapi-viewer",
    name: "OpenAPI Viewer",
    title: "OpenAPI Viewer: Browse an OpenAPI 3 Spec in JSON or YAML",
    description:
      "Paste an OpenAPI 3.x document in JSON or YAML to browse endpoints by tag, parameters, request bodies, responses and component schemas. Parsed locally; nothing is executed.",
    summary: "Browse endpoints, parameters, responses and schemas of an OpenAPI 3 spec.",
    categories: ["docs", "api-testing"],
    privacy: "browser",
    keywords: ["openapi", "swagger", "yaml", "api documentation", "spec viewer"],
    related: ["json-schema-generator", "api-response-validator", "json-diff"],
    guide: { href: "/resources/guides/how-to-detect-breaking-api-changes", label: "How to detect breaking API changes" },
  },
];

export function getTool(slug: ToolSlug): ToolInfo {
  const t = TOOLS.find((x) => x.slug === slug);
  if (!t) throw new Error(`Unknown tool: ${slug}`);
  return t;
}

export const PRIVACY_LABEL: Record<ToolPrivacy, string> = {
  browser: "Runs in your browser",
  server: "Sent through our secure checker",
};
