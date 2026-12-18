/**
 * Comparison pages content. Deliberately descriptive ("Focus", "Best for") rather than feature
 * checkmarks or prices, because other products change often and we cannot verify every detail.
 * Update COMPARE_REVIEWED whenever the copy is re-checked against the vendors' own sites.
 */
export const COMPARE_REVIEWED = "2026-12-18";

export type CompareRow = { topic: string; them: string; us: string };

export type Competitor = {
  slug: string;
  name: string;
  /** One line: what the product is mainly about. */
  focus: string;
  bestFor: string;
  /** Where they are clearly ahead. Always at least three. */
  stronger: string[];
  /** Where we take a different approach. */
  different: string[];
  chooseThem: string[];
  chooseUs: string[];
  rows: CompareRow[];
  /** Can people use both together? */
  together: string;
  faq: { q: string; a: string }[];
};

export const US = {
  focus: "API reliability for agencies and freelancers: every client's APIs in one place, with each failure explained in plain English.",
  bestFor: "Agencies, freelancers and small product teams who look after APIs for clients, and the non-developers who answer to those clients.",
  weaker: [
    "Checks currently run from a single monitoring region, so we cannot tell a regional outage from a global one.",
    "We are a young product. Larger tools have years of track record, integrations and community answers.",
    "No browser (click-through) checks, log management or on-call scheduling. We focus on APIs.",
    "We do not offer an uptime SLA or hold security certifications today.",
  ],
};

export const COMPETITORS: Competitor[] = [
  {
    slug: "uptimerobot",
    name: "UptimeRobot",
    focus: "Simple, widely used uptime and keyword monitoring for websites and endpoints, with status pages.",
    bestFor: "Anyone who wants straightforward up/down monitoring of many URLs with very little setup.",
    stronger: [
      "A long track record and a very well-known brand.",
      "Checks from multiple locations, which helps separate a local network blip from a real outage.",
      "Very quick to set up for plain website uptime, with a large user community.",
      "A broad set of monitor types beyond HTTP (for example ports and keywords).",
    ],
    different: [
      "We are organised around clients, apps and APIs, so an agency sees which client needs attention first.",
      "We check that the answer is correct (fields, types, schema), not only that the address responds.",
      "Each failure is explained in plain English with whose side it is on and what to try.",
      "You can import Postman, OpenAPI, cURL or HAR files instead of adding URLs one by one.",
    ],
    chooseThem: [
      "You mainly need to know whether websites are up.",
      "Multi-location checking matters more to you than response validation.",
      "You want a mature tool with a long history.",
    ],
    chooseUs: [
      "You look after APIs for several clients and want them grouped and reported per client.",
      "Non-developers on your team need to understand what broke.",
      "A 200 OK with the wrong data counts as a failure for you.",
    ],
    rows: [
      { topic: "Main focus", them: "Uptime of websites and endpoints", us: "Correctness and reliability of client APIs" },
      { topic: "Organised around", them: "A list of monitors (with grouping options)", us: "Client → app → API" },
      { topic: "When something fails", them: "Status and error details", us: "A plain-English reason, whose side it is on, what to try" },
      { topic: "Written for", them: "Developers and site owners", us: "Developers plus project managers, BAs and account managers" },
      { topic: "Getting started", them: "Add URLs", us: "Import Postman, OpenAPI, cURL or HAR, or paste a URL" },
      { topic: "Check locations", them: "Multiple locations", us: "One monitoring region today" },
      { topic: "Track record", them: "Many years, large user base", us: "New" },
    ],
    together:
      "Yes. Some teams keep a simple uptime pinger on their public websites and use us for the client APIs that need response checks and plain-English reports.",
    faq: [
      {
        q: "Is this an UptimeRobot alternative?",
        a: "For API monitoring for client work, yes. For plain website uptime from many locations, UptimeRobot is the more established choice.",
      },
      {
        q: "Can I move my monitors over?",
        a: "You can paste URLs or import a Postman, OpenAPI, cURL or HAR file. We do not import UptimeRobot exports directly today.",
      },
    ],
  },
  {
    slug: "better-stack",
    name: "Better Stack",
    focus: "An observability platform that combines uptime monitoring, incident management and on-call, status pages and logs.",
    bestFor: "Engineering teams who want uptime, on-call rotation and logs in one polished product.",
    stronger: [
      "On-call scheduling and escalation for engineering teams.",
      "Log management alongside monitoring, in the same product.",
      "Multi-region checks and a mature, well-designed status page product.",
      "A larger company with more integrations and a longer track record.",
    ],
    different: [
      "We are narrower on purpose: APIs, the clients they belong to, and the people who report on them.",
      "Failures are written in plain English for non-developers, not only for the engineer on call.",
      "Per-client reports and status pages are the centre of the product, not an add-on.",
      "Import from Postman, OpenAPI, cURL or HAR to set up many API checks at once.",
    ],
    chooseThem: [
      "You run your own product and need on-call rotation and logs.",
      "You want one vendor for monitoring, incidents and logging.",
      "Multi-region checks are a requirement.",
    ],
    chooseUs: [
      "You are an agency or freelancer and each API belongs to a client.",
      "Account managers and clients need to read the results.",
      "You want something lighter that focuses on API correctness.",
    ],
    rows: [
      { topic: "Main focus", them: "Observability: uptime, incidents, on-call, logs", us: "API reliability for client work" },
      { topic: "Organised around", them: "Your team's services", us: "Client → app → API" },
      { topic: "When something fails", them: "Incident with technical detail and escalation", us: "A plain-English reason, whose side it is on, what to try" },
      { topic: "Written for", them: "Engineering and on-call teams", us: "Developers plus project managers, BAs and account managers" },
      { topic: "On-call scheduling", them: "A core part of the product", us: "Not offered; alerts go to email, chat and webhooks" },
      { topic: "Check locations", them: "Multiple regions", us: "One monitoring region today" },
      { topic: "Track record", them: "Established", us: "New" },
    ],
    together:
      "Yes. An engineering team can keep its on-call and logs where they are and give the agency or account side a client-focused view of API health.",
    faq: [
      {
        q: "Is this a Better Stack alternative?",
        a: "Only for the API-monitoring part and mainly for agencies. If you need on-call scheduling or logs, Better Stack covers much more.",
      },
      {
        q: "Do you have status pages?",
        a: "Yes, per client. They are simpler than a dedicated status page product and are designed around client APIs.",
      },
    ],
  },
  {
    slug: "checkly",
    name: "Checkly",
    focus: "Developer-first synthetic monitoring: API and browser checks written as code and run from the CLI, CI and multiple locations.",
    bestFor: "Engineering teams who want monitoring as code, with Playwright browser checks, living in their repository.",
    stronger: [
      "Browser checks that click through real user flows, not only API calls.",
      "A mature monitoring-as-code workflow with a CLI and deep CI integration.",
      "Multi-location checks and a strong developer community.",
      "More flexibility for complex, scripted scenarios.",
    ],
    different: [
      "No code needed: import a Postman, OpenAPI, cURL or HAR file, or paste a URL.",
      "Built for teams where not everyone writes code; the Simple view uses everyday words.",
      "Grouped by client with per-client reports, for agencies rather than a single product team.",
      "Each failure comes with a plain-English explanation of what broke and whose side it is on.",
    ],
    chooseThem: [
      "You want checks defined in code and reviewed in pull requests.",
      "You need browser (click-through) checks.",
      "Your team is all developers and comfortable with scripting.",
    ],
    chooseUs: [
      "You want API checks without writing scripts.",
      "Non-developers need to follow and report on API health.",
      "You manage APIs for many clients and need reports per client.",
    ],
    rows: [
      { topic: "Main focus", them: "Synthetic API and browser checks as code", us: "API reliability for client work, no code required" },
      { topic: "Organised around", them: "Checks and groups in your codebase", us: "Client → app → API" },
      { topic: "When something fails", them: "Detailed technical results and traces", us: "A plain-English reason, whose side it is on, what to try" },
      { topic: "Written for", them: "Developers", us: "Developers plus project managers, BAs and account managers" },
      { topic: "Browser checks", them: "Yes, a core strength", us: "Not offered" },
      { topic: "Check locations", them: "Multiple locations", us: "One monitoring region today" },
      { topic: "CI", them: "Deep, code-first", us: "Run your checks in CI with a simple command" },
    ],
    together:
      "Yes. A product team can keep code-based browser checks in Checkly while an agency or account team uses us for client-facing API health and reports.",
    faq: [
      {
        q: "Is this a Checkly alternative?",
        a: "For API checks that non-developers can read, and for agency client reporting, yes. For browser checks and monitoring as code, Checkly is stronger.",
      },
      {
        q: "Can I keep my checks in code?",
        a: "We are not code-first. You can import from files and run checks in CI, but checks are managed in the app.",
      },
    ],
  },
  {
    slug: "postman-monitors",
    name: "Postman Monitors",
    focus: "Running your existing Postman collections on a schedule, inside the Postman platform.",
    bestFor: "Teams who already live in Postman and want to schedule the collections and scripts they have written there.",
    stronger: [
      "Deep integration with Postman workspaces, collections, environments and test scripts.",
      "No new tool to learn if your team already uses Postman every day.",
      "Runs your full collection logic, including pre-request and test scripts.",
      "Backed by a very large platform and community.",
    ],
    different: [
      "We import Postman collections and turn each request into its own monitored API, with its own status and history.",
      "Results are grouped by client and explained in plain English, not as test-script output.",
      "Per-client reports and status pages for agencies.",
      "Usable by people who do not have, or want, a Postman account.",
    ],
    chooseThem: [
      "Your monitoring logic lives in Postman test scripts.",
      "Everyone who needs the results already uses Postman.",
      "You want collection runs rather than individual API checks.",
    ],
    chooseUs: [
      "You want each API watched on its own, with a clear status per client.",
      "Clients, project managers or BAs need to read the results.",
      "You also have OpenAPI, cURL or HAR files to bring in.",
    ],
    rows: [
      { topic: "Main focus", them: "Scheduled runs of Postman collections", us: "API reliability for client work" },
      { topic: "Organised around", them: "Postman workspaces and collections", us: "Client → app → API" },
      { topic: "When something fails", them: "Collection run results and test output", us: "A plain-English reason, whose side it is on, what to try" },
      { topic: "Written for", them: "Postman users", us: "Developers plus project managers, BAs and account managers" },
      { topic: "Imports", them: "Native to Postman", us: "Postman, OpenAPI, cURL and HAR" },
      { topic: "Scripting", them: "Full Postman scripts", us: "Checks configured in the app, no scripts" },
    ],
    together:
      "Yes. Keep building and testing in Postman, and import the collection here when you want each API watched per client with plain-English alerts.",
    faq: [
      {
        q: "Will my Postman test scripts run?",
        a: "No. We read the requests, headers and examples in your collection and set up checks for them. Script logic stays in Postman.",
      },
      {
        q: "What about collection variables and secrets?",
        a: "We pick up variables from the file and ask you for any values that are missing, such as API keys. Secrets are encrypted at rest.",
      },
    ],
  },
];

export function getCompetitor(slug: string): Competitor | undefined {
  return COMPETITORS.find((c) => c.slug === slug);
}

export function reviewedLabel(): string {
  return new Date(`${COMPARE_REVIEWED}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
