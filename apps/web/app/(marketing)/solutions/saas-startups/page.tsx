import type { Metadata } from "next";
import { SolutionPage } from "@/components/marketing/solution-page";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "API monitoring for SaaS teams",
  description:
    "Monitor your public API and the third-party APIs you depend on. Validate responses, detect contract changes and alert your team by email or signed webhook. Free plan available.",
  path: "/solutions/saas-startups",
});

export default function Page() {
  return (
    <SolutionPage
      c={{
        href: "/solutions/saas-startups",
        eyebrow: "SaaS teams",
        title: "Catch broken endpoints and contract changes before customers do.",
        lead: "Small SaaS teams ship quickly and depend on payment, email and data providers they do not control. Monitor your own API and the APIs underneath it from the outside, the way customers see them.",
        visual: "startup",
        pains: [
          {
            title: "Deploys break integrations silently",
            body: "A renamed field passes every unit test but breaks the mobile app or a customer's integration that relied on it.",
          },
          {
            title: "Dependencies fail too",
            body: "When a third-party API slows down or changes its response, your product looks broken, even though your code did not change.",
          },
          {
            title: "No time for a monitoring project",
            body: "A small team needs useful alerts today, not a week of dashboard configuration.",
          },
        ],
        day: [
          { time: "10:00", title: "Release goes out", body: "A refactor drops a field from GET /v1/projects. Unit tests are green." },
          { time: "10:05", title: "Change detected", body: "The next scheduled check flags $.items[].owner as removed, with the exact path, before the mobile release depends on it." },
          { time: "13:30", title: "A provider slows down", body: "Your email provider's status endpoint crosses its latency budget. The webhook posts into your team chat." },
          { time: "17:00", title: "Release review", body: "The team checks response-time trends for the day's deploys from one screen." },
        ],
        before: [
          "Breaking response changes reach customers first",
          "Provider problems look like your outage",
          "Alerts scattered across several tools",
        ],
        after: [
          "Removed fields and type changes flagged with exact paths",
          "Monitors on the providers you depend on",
          "Incidents routed to chat through signed webhooks",
        ],
        outcomes: [
          {
            title: "Outside-in checks",
            body: "Scheduled requests from our servers see what customers see: DNS, TLS, status, latency and the response body.",
          },
          {
            title: "Contract change detection",
            body: "Removed fields and type changes in responses are flagged with the exact path, for your own API and for third-party ones.",
          },
          {
            title: "Alerts into your existing tools",
            body: "Signed webhooks (HMAC SHA-256) let you route incidents to chat, a pager or your own automation.",
          },
          {
            title: "Start from your OpenAPI file",
            body: "Import your OpenAPI spec or Postman collection and get a monitor for each endpoint, then run the same checks in CI before a deploy goes out.",
          },
          {
            title: "Grows with you",
            body: "Organise by product area or provider using clients and projects, and add teammates as you grow.",
          },
        ],
        plan: { code: "developer", why: "A good starting point for a small team: one-minute checks, JSON Schema validation, response comparison and webhooks." },
        tools: [
          { slug: "openapi-viewer", why: "Browse an OpenAPI spec to pick the endpoints worth monitoring." },
          { slug: "response-time-checker", why: "Take a quick latency sample of an endpoint before and after a release." },
          { slug: "http-status-code-lookup", why: "Understand an unfamiliar status code from a provider in seconds." },
        ],
        closing: "Monitor your API the way your customers use it.",
      }}
    />
  );
}
