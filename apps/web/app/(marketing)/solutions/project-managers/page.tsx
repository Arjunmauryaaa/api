import type { Metadata } from "next";
import { SolutionPage } from "@/components/marketing/solution-page";
import { pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "API monitoring for project managers and business analysts",
  description:
    "See which client API is working, slow or broken, and why, in plain English. No status codes or logs to read. Share a monthly report with each client. Free plan available.",
  path: "/solutions/project-managers",
});

export default function Page() {
  return (
    <SolutionPage
      c={{
        href: "/solutions/project-managers",
        eyebrow: "Project managers & BAs",
        title: "Know which client API is broken, and why, without asking a developer.",
        lead: "You answer to the client, but the details live with the developers. The Simple view tells you in everyday words what is working, what is not, whose side the problem is on and what happens next.",
        visual: "manager",
        pains: [
          {
            title: "You hear about it from the client",
            body: "The client calls to say the app is broken. You have to find a developer before you can even say what is wrong.",
          },
          {
            title: "Technical alerts are unreadable",
            body: "\"502 Bad Gateway\" or \"assertion failed at $.items\" means nothing to the person who has to explain it to a client.",
          },
          {
            title: "Status updates take hours",
            body: "Writing a monthly update means chasing developers for numbers and screenshots from different tools.",
          },
        ],
        day: [
          { time: "09:10", title: "One look in the morning", body: "Home says “11 of 12 APIs are working”. The one that isn't is listed first, with the client's name." },
          { time: "09:12", title: "The reason, in a sentence", body: "“The API's login key was rejected. Whose side: your settings.” You know it is a quick fix on your side, not the client's." },
          { time: "09:15", title: "Hand it over", body: "Forward it to the right developer and mark it “I am on it”, so the team does not double up." },
          { time: "Month end", title: "Send the report", body: "Make a report for the client in one step and send the link. It reads like a summary, not a log file." },
        ],
        before: [
          "Learning about outages from the client",
          "Alerts full of codes you have to forward to a developer",
          "Monthly updates stitched together by hand",
        ],
        after: [
          "A plain status for every client: Working, Slow or Not working",
          "Each problem explained, with whose side it is on and what to try",
          "A client report made in one step",
        ],
        outcomes: [
          {
            title: "No jargon by default",
            body: "The Simple view says API instead of endpoint, Problem instead of incident and Working time instead of uptime. Developers can switch to Detailed.",
          },
          {
            title: "Whose side is it?",
            body: "Every failure says whether it is likely the API provider, your settings or the network, so you can route it to the right person.",
          },
          {
            title: "Confirmed alerts only",
            body: "An alert goes out after repeated failures, not after one dropped request, so you are not chasing false alarms.",
          },
          {
            title: "Reports clients understand",
            body: "Share a read-only report per client: how often each API worked, what went wrong and how long it took to fix.",
          },
        ],
        plan: { code: "agency", why: "Team access, so project managers, BAs and developers share one workspace, plus branded, shareable client reports." },
        tools: [
          { slug: "http-status-code-lookup", why: "Look up what a status code in a client email actually means." },
          { slug: "api-status-checker", why: "Check whether a client's API answers right now, from a browser." },
          { slug: "openapi-viewer", why: "Read an API spec as a simple list of what the API can do." },
        ],
        closing: "Answer the client before they have to ask.",
      }}
    />
  );
}
