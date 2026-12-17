/** Metadata for the guides under /resources/guides/[slug]. Article bodies live in components/marketing/guides/. */

export type GuideSlug =
  | "how-to-monitor-a-rest-api"
  | "how-to-validate-json-api-responses"
  | "how-to-detect-breaking-api-changes"
  | "what-is-http-429-error";

export type GuideInfo = {
  slug: GuideSlug;
  title: string;
  description: string;
  /** ISO date (YYYY-MM-DD). */
  published: string;
  updated: string;
  readMinutes: number;
  topic: string;
};

export const GUIDES: GuideInfo[] = [
  {
    slug: "how-to-monitor-a-rest-api",
    title: "How to monitor a REST API",
    description:
      "A practical guide to REST API monitoring: what to check, how often, which assertions catch real failures, how to avoid noisy alerts and how to report reliability to clients.",
    published: "2026-11-24",
    updated: "2026-12-10",
    readMinutes: 11,
    topic: "Monitoring",
  },
  {
    slug: "how-to-validate-json-api-responses",
    title: "How to validate JSON API responses",
    description:
      "Validate JSON API responses with JSON Schema: required fields, types, formats, additionalProperties, nullable values, and how to run validation in tests and in production monitoring.",
    published: "2026-11-27",
    updated: "2026-12-10",
    readMinutes: 10,
    topic: "Validation",
  },
  {
    slug: "how-to-detect-breaking-api-changes",
    title: "How to detect breaking API changes",
    description:
      "Which API changes break clients, which do not, and how to catch breaking changes early by diffing schemas, OpenAPI specs and live responses before your users notice.",
    published: "2026-12-02",
    updated: "2026-12-12",
    readMinutes: 9,
    topic: "Contracts",
  },
  {
    slug: "what-is-http-429-error",
    title: "What is an HTTP 429 error?",
    description:
      "HTTP 429 Too Many Requests explained: why APIs rate limit, how to read Retry-After and rate limit headers, and how to retry with exponential backoff and jitter in JavaScript and Python.",
    published: "2026-12-05",
    updated: "2026-12-12",
    readMinutes: 8,
    topic: "HTTP",
  },
];

export function getGuide(slug: string): GuideInfo | undefined {
  return GUIDES.find((g) => g.slug === slug);
}
