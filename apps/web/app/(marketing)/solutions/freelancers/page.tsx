import type { Metadata } from "next";
import { SolutionPage } from "@/components/marketing/solution-page";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "API monitoring for freelance developers",
  description:
    "Monitor the APIs you built for clients after hand-over. Get alerted before your client notices, validate responses, and share simple reliability reports. Free plan available.",
  path: "/solutions/freelancers",
});

export default function Page() {
  return (
    <SolutionPage
      c={{
        href: "/solutions/freelancers",
        eyebrow: "Freelancers",
        title: "Look after the APIs you built, without watching them all day.",
        lead: "As an independent developer you are the whole team: developer, support and on-call. Monitoring should be quick to set up, quiet when things work and clear when they do not.",
        visual: "freelancer",
        pains: [
          {
            title: "You are the on-call rotation",
            body: "There is no ops team. If an API breaks at the weekend, you want to know first, with enough detail to fix it fast.",
          },
          {
            title: "Hand-over is not the end",
            body: "Clients still call you when something breaks months later, even if no one is paying you to watch the system.",
          },
          {
            title: "Enterprise tools are overkill",
            body: "Full observability platforms cost more than the project and take longer to configure than the API took to build.",
          },
        ],
        day: [
          { time: "07:42", title: "Saturday alert", body: "A client's menu API returns HTTP 500 three checks in a row. An incident opens and you get one email, not twenty." },
          { time: "07:55", title: "Diagnose from the incident", body: "The failed check shows status, timing and the failing assertion, so you know where to look before opening a laptop." },
          { time: "08:10", title: "Fixed and resolved", body: "After your fix, the next passing check resolves the incident and you get a recovery notice with the downtime." },
          { time: "Monday", title: "Tell the client first", body: "You mention the incident and its 28-minute duration before they hear about it from a customer." },
        ],
        before: [
          "Finding out from the client that something broke",
          "No record of how reliable the API has been",
          "Heavy tools priced for large teams",
        ],
        after: [
          "An email when an incident opens, and another when it resolves",
          "History and a shareable report for each client",
          "A free plan for your first few monitors",
        ],
        outcomes: [
          {
            title: "Set up in minutes",
            body: "Paste an endpoint URL, add an assertion or two and choose where alerts go. Nothing to install on the client's server.",
          },
          {
            title: "Fewer false alarms",
            body: "An incident opens only after consecutive failures, so a single dropped request does not wake you up.",
          },
          {
            title: "A support offer you can sell",
            body: "Monitoring plus a monthly reliability report is an easy, concrete maintenance package to offer clients.",
          },
          {
            title: "Starts free",
            body: "The free plan covers a small number of monitors, which is enough to try it on your first client.",
          },
        ],
        plan: { code: "developer", why: "Made for independent developers looking after a few clients: faster checks, longer history, schema validation and webhooks." },
        tools: [
          { slug: "json-schema-generator", why: "Turn a known-good response into a schema you can validate against." },
          { slug: "curl-to-fetch", why: "Turn a cURL command from a client's API docs into JavaScript code." },
          { slug: "cron-expression-parser", why: "Check the schedule of a client's scheduled job before you deploy it." },
        ],
        closing: "Find out about problems before your clients do.",
      }}
    />
  );
}
