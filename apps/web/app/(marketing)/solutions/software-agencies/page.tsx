import type { Metadata } from "next";
import { SolutionPage } from "@/components/marketing/solution-page";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "API monitoring for software agencies",
  description:
    "Monitor every client's APIs from one workspace, validate responses, catch breaking changes and send each client a reliability report. Built for agencies that maintain many projects.",
  path: "/solutions/software-agencies",
});

export default function Page() {
  return (
    <SolutionPage
      c={{
        href: "/solutions/software-agencies",
        eyebrow: "Software agencies",
        title: "Keep every client's APIs healthy, and prove it every month.",
        lead: "Agencies maintain APIs for many clients at once, often long after launch. One workspace organised by client gives your team a single view of what is up, what is broken and what changed.",
        visual: "agency",
        pains: [
          {
            title: "Clients find outages first",
            body: "A client emails to say their app is broken, and only then does anyone check the API. That conversation is harder than it needs to be.",
          },
          {
            title: "Monitoring differs per project",
            body: "Each project was set up by a different developer with a different tool, or none. Nobody has the full picture.",
          },
          {
            title: "Retainers are hard to justify",
            body: "Maintenance retainers pay for reliability, but there is little evidence of it when renewal time comes.",
          },
        ],
        day: [
          { time: "09:00", title: "Monday check-in", body: "The lead opens one dashboard filtered to 'needs attention' instead of logging into five tools." },
          { time: "11:20", title: "A client's provider changes a response", body: "Change detection flags a removed field on Kestrel Health's appointments API. The fix ships before their app release." },
          { time: "15:05", title: "Checkout slows down", body: "An incident opens after consecutive failed latency assertions. The on-call developer gets an email and a chat message via webhook." },
          { time: "15:22", title: "Recovered", body: "Checks pass again, the incident resolves itself and the recovery notification includes the total downtime." },
          { time: "Month end", title: "Reports go out", body: "Each client receives a read-only reliability report link with their maintenance invoice." },
        ],
        before: [
          "A different uptime tool, or none, per client project",
          "Outages discovered from client emails",
          "Broken-but-200 responses go unnoticed",
          "Monthly updates assembled from screenshots",
        ],
        after: [
          "Every client, project and monitor in one workspace",
          "Incidents open after consecutive failures and notify your team",
          "Assertions and JSON Schema catch wrong response bodies",
          "A shareable reliability report per client and period",
        ],
        outcomes: [
          {
            title: "One dashboard, separated by client",
            body: "Every client gets their own projects, monitors, incidents and history, inside a single workspace your team shares.",
          },
          {
            title: "Correctness, not just uptime",
            body: "Assertions on status, latency, JSON paths and JSON Schema catch the broken-but-200 responses that basic pingers miss.",
          },
          {
            title: "Know when a backend changed underneath you",
            body: "Contract change detection flags removed fields and type changes, useful when a third party or another team owns the API.",
          },
          {
            title: "Import every client's APIs at once",
            body: "Bring the Postman collections, OpenAPI files, cURL commands or HAR files you already have. Each request becomes a monitored API under the right client.",
          },
          {
            title: "Account managers can read it too",
            body: "Every failure is explained in plain English with whose side it is on, so the person talking to the client does not need a developer to translate.",
          },
          {
            title: "Reports you can send with the invoice",
            body: "Share a read-only reliability report per client and period: uptime, incidents and response times in plain language.",
          },
        ],
        plan: { code: "agency", why: "Built for agencies managing reliability across many client projects, with room for more clients, monitors and history." },
        tools: [
          { slug: "api-response-validator", why: "Check a client's response against the agreed schema before you add it to a monitor." },
          { slug: "json-diff", why: "Compare yesterday's response with today's to see exactly what a deploy changed." },
          { slug: "api-status-checker", why: "Check quickly whether an endpoint is reachable when a client reports a problem." },
        ],
        closing: "Bring every client API into one place.",
      }}
    />
  );
}
