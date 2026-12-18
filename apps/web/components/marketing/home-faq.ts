/** Home page FAQ. Plain-text answers so the same data feeds the accordion and FAQPage JSON-LD. */
export const HOME_FAQ: { q: string; a: string }[] = [
  {
    q: "What is API monitoring?",
    a: "API monitoring means sending requests to your API endpoints on a schedule and checking the results: is the endpoint reachable, does it return the expected status code, is it fast enough, and is the response body correct. When checks keep failing, the people responsible are notified so they can act before users report the problem.",
  },
  {
    q: "How does API response validation work?",
    a: "Each check stores the response and runs your assertions against it: expected status code, a maximum response time, values at JSON paths (for example that $.data is a non-empty array), or a complete JSON Schema. If any assertion fails, the check fails, even if the server returned 200 OK.",
  },
  {
    q: "Can I monitor multiple client APIs?",
    a: "Yes. That is the main reason the product exists. A workspace contains clients, each client contains projects, and each project contains monitors. Alerts, history and reports stay separated per client. How many clients and monitors you can add depends on your plan.",
  },
  {
    q: "How is this different from a basic uptime monitor?",
    a: "An uptime monitor tells you an address stopped answering. This product is organised around clients and their apps, imports your existing Postman, OpenAPI, cURL or HAR files, checks that the answer is correct and not just present, and explains each failure in plain English with whose side it is on and what to try first.",
  },
  {
    q: "Can non-developers use it?",
    a: "Yes. The default Simple view uses everyday words: an API is Working, Slow or Not working, and every problem comes with a short explanation. Project managers, business analysts and account managers can follow what is happening without reading status codes. Developers can switch to the Detailed view at any time.",
  },
  {
    q: "Do I need to install anything?",
    a: "No. Checks run from our servers against your public endpoints, so there is no agent, SDK or code change. You only need an endpoint that is reachable from the internet. Private or internal network addresses cannot be monitored.",
  },
  {
    q: "Is the free plan really free?",
    a: "Yes. The free plan has no time limit and does not need a payment card. It has lower limits than paid plans (fewer monitors and a longer minimum check interval), which are listed on the pricing page. The free developer tools are free too and never require an account.",
  },
  {
    q: "What happens when an API fails?",
    a: "A single failed check does not alert anyone, because networks occasionally drop a request. When a monitor fails several checks in a row, an incident is opened and notifications go to the email addresses and webhooks you configured. When checks pass again the incident is resolved and you are notified of the recovery. Checks currently run from a single monitoring region, so a regional network problem between us and your server can also show up as a failure.",
  },
  {
    q: "Can I share reports with clients?",
    a: "Yes. You can create a read-only reliability report for a client covering uptime, incidents and response times for a period, and share it as a link. The client does not need an account to view it, and you can revoke the link.",
  },
  {
    q: "Is my API authentication information secure?",
    a: "Headers and tokens you add to monitors are encrypted at rest. After you save them they are never shown again in the dashboard (you can only replace them), and they are never written to our logs. We recommend using a dedicated read-only token for monitoring rather than a personal or admin credential.",
  },
  {
    q: "Do you use AI?",
    a: "No. The product works without AI. Checks, assertions, change detection and reports are deterministic: the same response always produces the same result, and every failure points to the exact rule and path that failed.",
  },
  {
    q: "Can I cancel a subscription?",
    a: "Yes, at any time from the billing settings. Your paid plan stays active until the end of the period you have paid for, and then the workspace moves to the free plan. We do not promise an uptime SLA for the service itself; if you need one, contact us before buying.",
  },
];
