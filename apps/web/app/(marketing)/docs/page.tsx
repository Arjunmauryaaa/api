import Link from "next/link";
import { BookOpen, Clock, LifeBuoy, ListChecks, Wrench } from "lucide-react";
import { CodeBlock } from "@/components/marketing/code-block";
import { Container } from "@/components/marketing/container";
import { CtaBand } from "@/components/marketing/cta-band";
import { PageHero } from "@/components/marketing/page-hero";
import { Callout, Prose } from "@/components/marketing/prose";
import { MobileToc } from "@/components/marketing/docs/mobile-toc";
import { StepSection } from "@/components/marketing/docs/step-section";
import { TocNav, type TocEntry } from "@/components/marketing/docs/toc";
import { WebhookPreview } from "@/components/marketing/docs/webhook-preview";
import { ButtonLink } from "@/components/ui/button";
import { pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

export const metadata = pageMetadata({
  title: "Documentation: Getting Started",
  description: `Set up ${SITE.name}: create a workspace, add clients, projects and monitors, configure assertions, incidents, notifications and reports, and verify signed webhooks.`,
  path: "/docs",
});

const STEPS: TocEntry[] = [
  { id: "workspace", label: "Workspace", step: 1 },
  { id: "clients", label: "Clients", step: 2 },
  { id: "projects", label: "Projects", step: 3 },
  { id: "monitors", label: "Monitors", step: 4 },
  { id: "assertions", label: "Assertions", step: 5 },
  { id: "incidents", label: "Incidents", step: 6 },
  { id: "notifications", label: "Notifications", step: 7 },
  { id: "reports", label: "Reports", step: 8 },
  { id: "webhooks", label: "Webhooks", step: 9 },
];

const TOC: TocEntry[] = [{ id: "overview", label: "Overview" }, ...STEPS, { id: "limits", label: "Current limitations" }];

/** Next-section link target for each section id. */
function nextOf(id: string) {
  const i = TOC.findIndex((t) => t.id === id);
  const n = TOC[i + 1];
  return n ? { id: n.id, label: n.step ? `${n.step}. ${n.label}` : n.label } : undefined;
}

const SAMPLE_PAYLOAD: Record<string, string> = {
  version: "2026-12-01",
  event: "incident.opened",
  incident_id: "inc_01JFQ8ZK3T9W6M2R7XH4C5B8DN",
  monitor_id: "mon_01JF9T4V8G2N5K7P3QW6R1Y0ZA",
  client_id: "cli_01JF8R2M6C9D4H1J7K3N5P8QSB",
  project_id: "prj_01JF8S5Q1X7Y3Z9A2B6C4D8EFG",
  status: "down",
  reason: "Expected status 200, received 503",
  timestamp: "2026-12-17T10:30:00Z",
};

const SIG_HEADER = `X-${SITE.name}-Signature`;
const SIG_HEADER_LOWER = SIG_HEADER.toLowerCase();


const examplePayload = `{
  "version": "2026-12-01",
  "event": "incident.opened",
  "incident_id": "inc_01JFQ8ZK3T9W6M2R7XH4C5B8DN",
  "monitor_id": "mon_01JF9T4V8G2N5K7P3QW6R1Y0ZA",
  "client_id": "cli_01JF8R2M6C9D4H1J7K3N5P8QSB",
  "project_id": "prj_01JF8S5Q1X7Y3Z9A2B6C4D8EFG",
  "status": "down",
  "reason": "Expected status 200, received 503",
  "timestamp": "2026-12-17T10:30:00Z"
}`;

const exampleRequest = `POST /webhooks/monitoring HTTP/1.1
Host: hooks.your-agency.example
Content-Type: application/json
${SIG_HEADER}: t=1797503400,v1=5f2b8c0e9a4d7f1e3b6a8c2d4e6f8a0b1c3d5e7f9a1b3c5d7e9f0a2b4c6d8e0f`;

const nodeCode = `// Express example. The signature covers the RAW request body, so read it as a Buffer
// and verify before parsing JSON.
import crypto from "node:crypto";
import express from "express";

const app = express();
const SECRET = process.env.WEBHOOK_SECRET; // shown once when you create the webhook endpoint
const TOLERANCE_SECONDS = 5 * 60; // reject old deliveries to limit replay attacks

function verifySignature(rawBody, header, secret) {
  if (!header) return false;
  const parts = Object.fromEntries(
    header.split(",").map((kv) => {
      const i = kv.indexOf("=");
      return [kv.slice(0, i).trim(), kv.slice(i + 1).trim()];
    }),
  );
  const t = Number(parts.t);
  if (!Number.isInteger(t) || !parts.v1) return false;
  if (Math.abs(Date.now() / 1000 - t) > TOLERANCE_SECONDS) return false;

  const expected = crypto
    .createHmac("sha256", secret)
    .update(\`\${t}.\`)
    .update(rawBody) // Buffer, exactly as received
    .digest("hex");

  const a = Buffer.from(expected, "hex");
  const b = Buffer.from(parts.v1, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

app.post("/webhooks/monitoring", express.raw({ type: "application/json" }), (req, res) => {
  if (!verifySignature(req.body, req.get("${SIG_HEADER}"), SECRET)) {
    return res.status(401).send("invalid signature");
  }
  const event = JSON.parse(req.body.toString("utf8"));
  res.sendStatus(204); // acknowledge quickly, then process

  queueMicrotask(() => handleEvent(event));
});

function handleEvent(event) {
  switch (event.event) {
    case "incident.opened":
      console.log(\`Monitor \${event.monitor_id} is \${event.status}: \${event.reason}\`);
      break;
    case "incident.resolved":
      console.log(\`Incident \${event.incident_id} resolved\`);
      break;
    case "test":
      console.log("Test delivery received");
      break;
    default:
      // Ignore unknown events so new event types never break your endpoint.
      break;
  }
}

app.listen(3001);`;

const pyCode = `# Flask example. request.get_data() returns the raw body bytes.
import hashlib
import hmac
import json
import os
import time

from flask import Flask, abort, request

app = Flask(__name__)
SECRET = os.environ["WEBHOOK_SECRET"].encode()
TOLERANCE_SECONDS = 5 * 60

def verify_signature(raw_body: bytes, header: str | None) -> bool:
    if not header:
        return False
    parts = dict(p.strip().split("=", 1) for p in header.split(",") if "=" in p)
    try:
        t = int(parts["t"])
        received = parts["v1"]
    except (KeyError, ValueError):
        return False
    if abs(time.time() - t) > TOLERANCE_SECONDS:
        return False
    expected = hmac.new(SECRET, f"{t}.".encode() + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, received)

@app.post("/webhooks/monitoring")
def monitoring_webhook():
    raw = request.get_data()
    if not verify_signature(raw, request.headers.get("${SIG_HEADER}")):
        abort(401)
    event = json.loads(raw)
    if event["event"] == "incident.opened":
        print(f"Monitor {event['monitor_id']} is {event['status']}: {event['reason']}")
    elif event["event"] == "incident.resolved":
        print(f"Incident {event['incident_id']} resolved")
    return "", 204`;

const signatureFormat = `${SIG_HEADER}: t=<unix seconds>,v1=<hex signature>

signature = hex( HMAC_SHA256( secret, "<t>.<raw request body>" ) )`;

const jsonPathExample = `$.status            equals      "ok"
$.data              is array    (not empty)
$.data[0].id        exists
$.meta.total        greater than 0`;

const schemaExample = `{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "type": "object",
  "required": ["data", "meta"],
  "properties": {
    "data": { "type": "array", "items": { "type": "object", "required": ["id", "name"] } },
    "meta": { "type": "object", "required": ["total"], "properties": { "total": { "type": "integer" } } }
  }
}`;

const MODEL = [
  { name: "Workspace", desc: "Your agency or team. Billing and members live here." },
  { name: "Client", desc: "A company you build or maintain APIs for." },
  { name: "Project", desc: "One client application, e.g. “Mobile backend”." },
  { name: "Monitor", desc: "One endpoint checked on a schedule." },
];

export default function DocsPage() {
  return (
    <div className="bg-bg">
      <PageHero
        breadcrumb={[
          { label: "Home", href: "/" },
          { label: "Documentation", href: "/docs" },
        ]}
        eyebrow={
          <>
            <BookOpen className="size-3.5" aria-hidden /> Documentation
          </>
        }
        title={`Getting started with ${SITE.name}`}
        lead="From an empty workspace to monitored client APIs, alerts and shareable reliability reports. Each step builds on the previous one."
        meta={
          <>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="size-3.5" aria-hidden /> ~12 min read
            </span>
            <span className="inline-flex items-center gap-1.5">
              <ListChecks className="size-3.5" aria-hidden /> 9 steps, about 15 minutes to set up
            </span>
            <span>
              Updated <time dateTime="2026-12-17">17 December 2026</time>
            </span>
          </>
        }
        actions={
          <>
            <ButtonLink href="/signup" size="lg">
              Start for free
            </ButtonLink>
            <ButtonLink href="#webhooks" size="lg" variant="secondary">
              Jump to webhooks
            </ButtonLink>
          </>
        }
      />

      <Container className="py-10 sm:py-14">
        <div className="grid gap-10 lg:grid-cols-[232px_minmax(0,1fr)] xl:gap-16">
          <aside className="hidden lg:block">
            <div className="sticky top-24 max-h-[calc(100vh-7rem)] overflow-y-auto pb-6">
              <TocNav
                items={TOC}
                title="Setup guide"
                label="Documentation sections"
                footer={
                  <div className="flex flex-col gap-2 border-t border-line pt-4 text-[13px]">
                    <Link href="/tools" className="inline-flex items-center gap-2 text-muted hover:text-ink">
                      <Wrench className="size-3.5" aria-hidden /> Free tools
                    </Link>
                    <Link href="/contact" className="inline-flex items-center gap-2 text-muted hover:text-ink">
                      <LifeBuoy className="size-3.5" aria-hidden /> Ask a question
                    </Link>
                  </div>
                }
              />
            </div>
          </aside>

          <article className="min-w-0 max-w-[760px]">
            <MobileToc items={TOC} title="Setup guide" />

            <div className="mt-8 flex flex-col gap-12 lg:mt-0">
              <section aria-labelledby="overview">
                <h2 id="overview" className="scroll-mt-24 text-[22px] font-semibold tracking-tight text-ink sm:text-[24px]">
                  Overview
                </h2>
                <Prose measure className="mt-3">
                  <p>
                    {SITE.name} organises monitoring the way agencies organise work. Failing checks open{" "}
                    <strong>incidents</strong>, which trigger <strong>notifications</strong> and appear in client{" "}
                    <strong>reports</strong>.
                  </p>
                </Prose>
                <ol className="mt-5 grid gap-2 sm:grid-cols-4">
                  {MODEL.map((m, i) => (
                    <li key={m.name} className="relative rounded-[10px] border border-line bg-surface p-3.5">
                      <span className="font-mono text-[11px] text-muted">{String(i + 1).padStart(2, "0")}</span>
                      <p className="mt-1 text-[14px] font-semibold text-ink">{m.name}</p>
                      <p className="mt-0.5 text-[12.5px] leading-snug text-muted">{m.desc}</p>
                    </li>
                  ))}
                </ol>
                <p className="mt-3 text-[13px] text-muted">
                  Each level contains the next: a workspace has clients, a client has projects, a project has monitors.
                </p>
              </section>

              <StepSection id="workspace" step={1} kicker="Account" title="Create your workspace" next={nextOf("workspace")}>
                <p>
                  <Link href="/signup">Sign up</Link> with your work email and verify it. You are asked to name your
                  workspace; use your agency or team name, since it appears on reports you share with clients. You can
                  invite team members from workspace settings. Each member has a role that controls whether they can view,
                  edit or administer monitors and billing.
                </p>
              </StepSection>

              <StepSection id="clients" step={2} kicker="Organise" title="Add a client" next={nextOf("clients")}>
                <p>
                  Open <strong>Clients</strong> and choose <strong>New client</strong>. A client needs a name; a contact
                  email and notes are optional. Clients are the unit you report on, so create one per company even if it
                  only has one API.
                </p>
              </StepSection>

              <StepSection id="projects" step={3} kicker="Organise" title="Add a project" next={nextOf("projects")}>
                <p>
                  Inside a client, create a project for each application or API surface: for example{" "}
                  <em>Storefront API</em> and <em>Admin API</em>. Projects keep monitors, incidents and report sections
                  grouped so a client sees reliability per product, not one blended number.
                </p>
              </StepSection>

              <StepSection id="monitors" step={4} kicker="Monitor" title="Create a monitor" next={nextOf("monitors")}>
                <p>A monitor is a scheduled HTTP request. Configure:</p>
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Setting</th>
                      <th scope="col">Notes</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>URL</td>
                      <td>
                        A public <code>http://</code> or <code>https://</code> URL. Private and internal addresses
                        (localhost, RFC 1918 ranges, link-local and similar) are refused.
                      </td>
                    </tr>
                    <tr>
                      <td>Method</td>
                      <td>
                        GET, POST, PUT, PATCH, DELETE or HEAD. Prefer read-only endpoints; if you monitor a write, use a
                        test account and an idempotent request.
                      </td>
                    </tr>
                    <tr>
                      <td>Headers and body</td>
                      <td>
                        Custom headers such as <code>Accept</code> or <code>Authorization</code>, and an optional request
                        body.
                      </td>
                    </tr>
                    <tr>
                      <td>Interval</td>
                      <td>How often the check runs. The shortest interval available depends on your plan.</td>
                    </tr>
                    <tr>
                      <td>Timeout</td>
                      <td>
                        How long to wait for a response before the check fails. Keep it below the interval; 10 seconds is
                        a sensible default.
                      </td>
                    </tr>
                  </tbody>
                </table>
                <Callout tone="info" title="How credentials are handled">
                  <p>
                    Credentials you add to a monitor (API keys, bearer tokens, basic auth passwords) are encrypted at rest.
                    After you save them they are never shown again, only replaced, and they are never written to logs.
                  </p>
                </Callout>
                <Callout tone="tip" title="Use a dedicated monitoring credential">
                  <p>A read-only token used only for monitoring can be rotated without affecting real users.</p>
                </Callout>
              </StepSection>

              <StepSection id="assertions" step={5} kicker="Monitor" title="Add assertions" next={nextOf("assertions")}>
                <p>
                  Assertions decide whether a check passed. A check fails if the request fails (DNS, connection, TLS
                  error or timeout) or if any assertion fails. Available assertions:
                </p>
                <ul>
                  <li>
                    <strong>Status code</strong>: the response status equals an expected value, such as <code>200</code>.
                  </li>
                  <li>
                    <strong>Response time</strong>: the total response time stays below a threshold in milliseconds.
                  </li>
                  <li>
                    <strong>JSON path checks</strong>: a value at a path exists, equals, contains, or compares to a value.
                  </li>
                  <li>
                    <strong>JSON Schema</strong>: the body validates against a draft 2020-12 schema; failures list the
                    exact paths of missing fields and type mismatches.
                  </li>
                </ul>
                <CodeBlock language="text" title="JSON path checks" code={jsonPathExample} />
                <CodeBlock language="json" title="schema.json" code={schemaExample} />
                <p>
                  To build a schema from a sample response, use the{" "}
                  <Link href="/tools/json-schema-generator">JSON schema generator</Link>, then test it with the{" "}
                  <Link href="/tools/api-response-validator">API response validator</Link>. The{" "}
                  <Link href="/resources/guides/how-to-validate-json-api-responses">validation guide</Link> explains the
                  keywords.
                </p>
              </StepSection>

              <StepSection id="incidents" step={6} kicker="Respond" title="Incidents" next={nextOf("incidents")}>
                <p>
                  One failed check does not open an incident. An incident opens after a number of consecutive failed
                  checks, which filters out momentary network blips. Each incident records when it started, the failure
                  reason of the checks (for example <em>Expected status 200, received 503</em> or{" "}
                  <em>Timed out after 10000 ms</em>) and the affected monitor, project and client.
                </p>
                <p>
                  The incident is resolved automatically when the monitor passes again. Its duration counts as downtime in
                  reports. Pausing a monitor stops its checks, for example during planned maintenance.
                </p>
              </StepSection>

              <StepSection id="notifications" step={7} kicker="Respond" title="Notifications" next={nextOf("notifications")}>
                <p>
                  When an incident opens or resolves, {SITE.name} notifies you once for each transition, not for every
                  failed check. Two channels are available:
                </p>
                <ul>
                  <li>
                    <strong>Email</strong> to workspace members who have notifications enabled.
                  </li>
                  <li>
                    <strong>Webhooks</strong> to your own HTTPS endpoint, for example to post into a chat tool or open a
                    ticket. See <a href="#webhooks">Webhooks</a> below.
                  </li>
                </ul>
              </StepSection>

              <StepSection id="reports" step={8} kicker="Report" title="Client reliability reports" next={nextOf("reports")}>
                <p>
                  Reports summarise a client&apos;s projects for a period: uptime per monitor, incidents with start time,
                  duration and reason, and response time trends. Create a report from the client page and share it with a
                  read-only link.
                </p>
                <Callout tone="warn" title="Shared links are public to whoever has them">
                  <p>Anyone with the link can view that report without an account, so share it only with the intended people.</p>
                </Callout>
              </StepSection>

              <StepSection id="webhooks" step={9} kicker="Integrate" title="Webhooks" next={nextOf("webhooks")}>
                <p>
                  Add a webhook endpoint in workspace settings. You receive a signing secret once, at creation. Store it in
                  your secrets manager; it cannot be displayed again, only rotated.
                </p>
                <WebhookPreview signatureHeader={SIG_HEADER} payload={SAMPLE_PAYLOAD} />
                <h3>Events</h3>
                <table>
                  <thead>
                    <tr>
                      <th scope="col">Event</th>
                      <th scope="col">Sent when</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>
                        <code>incident.opened</code>
                      </td>
                      <td>A monitor has failed enough consecutive checks to open an incident.</td>
                    </tr>
                    <tr>
                      <td>
                        <code>incident.resolved</code>
                      </td>
                      <td>The monitor passed again and the incident was closed.</td>
                    </tr>
                    <tr>
                      <td>
                        <code>test</code>
                      </td>
                      <td>You pressed &ldquo;Send test event&rdquo; for the endpoint.</td>
                    </tr>
                  </tbody>
                </table>
                <h3>Payload</h3>
                <p>
                  Each delivery is an HTTP <code>POST</code> with a JSON body and{" "}
                  <code>Content-Type: application/json</code>:
                </p>
                <CodeBlock language="json" title="incident.opened.json" code={examplePayload} />
                <ul>
                  <li>
                    <code>version</code> is the payload format version. New fields may be added within a version; ignore
                    fields you do not recognise.
                  </li>
                  <li>
                    <code>status</code> is the monitor state at the time of the event; <code>reason</code> is a
                    human-readable failure description.
                  </li>
                  <li>
                    <code>timestamp</code> is when the event occurred, in UTC (RFC 3339).
                  </li>
                </ul>
                <h3>Signature</h3>
                <p>
                  Every request carries a <code>{SIG_HEADER}</code> header. It contains a Unix timestamp <code>t</code>{" "}
                  and a signature <code>v1</code>: the hex-encoded HMAC-SHA256 of the string{" "}
                  <code>&lt;t&gt;.&lt;raw body&gt;</code>, keyed with your signing secret.
                </p>
                <CodeBlock language="text" title="Signature format" code={signatureFormat} />
                <CodeBlock language="http" title="Example request" code={exampleRequest} highlight={[4]} />
                <p>To verify a delivery:</p>
                <ol>
                  <li>
                    Read the <strong>raw</strong> request body before any JSON parsing. Re-serialising parsed JSON changes
                    whitespace and key order and breaks the signature.
                  </li>
                  <li>
                    Parse <code>t</code> and <code>v1</code> from the header.
                  </li>
                  <li>Reject the request if <code>t</code> is more than five minutes from your current time (replay protection).</li>
                  <li>
                    Compute <code>HMAC_SHA256(secret, t + &quot;.&quot; + raw_body)</code> as hex and compare it with{" "}
                    <code>v1</code> using a constant-time comparison.
                  </li>
                </ol>
                <CodeBlock language="javascript" title="server.js (Node.js, Express)" code={nodeCode} lineNumbers />
                <CodeBlock language="python" title="app.py (Python, Flask)" code={pyCode} lineNumbers />
                <Callout tone="info" title="Header names are case-insensitive">
                  <p>
                    Some frameworks expose this header as <code>{SIG_HEADER_LOWER}</code>.
                  </p>
                </Callout>
                <h3>Responding to deliveries</h3>
                <ul>
                  <li>
                    Return a <code>2xx</code> status within 10 seconds. Do slow work (tickets, chat messages) after
                    responding or in a background job.
                  </li>
                  <li>
                    Failed deliveries may be retried, so the same event can arrive more than once. Use{" "}
                    <code>event</code> plus <code>incident_id</code> to ignore duplicates.
                  </li>
                  <li>Deliveries are not guaranteed to arrive in order; use <code>timestamp</code> to order events.</li>
                  <li>Ignore event types you do not handle, so new events never break your endpoint.</li>
                </ul>
              </StepSection>

              <StepSection id="limits" kicker="Good to know" title="Current limitations">
                <p>We prefer to be explicit about what the product does not do yet:</p>
                <ul>
                  <li>
                    Checks run from a single monitoring region. A network problem between that region and your API can
                    look like downtime, and latency reflects that region&apos;s distance to your server.
                  </li>
                  <li>
                    Uptime figures are measurements from scheduled checks, not a guarantee. {SITE.name} does not offer an
                    SLA on your APIs&apos; availability, and the product itself is not currently offered with a
                    contractual SLA.
                  </li>
                  <li>Only public HTTP(S) endpoints can be monitored; private networks are not reachable.</li>
                </ul>
                <p>
                  Questions not answered here? <Link href="/contact">Contact us</Link>.
                </p>
              </StepSection>
            </div>

            <nav aria-label="More documentation" className="mt-14 grid gap-3 sm:grid-cols-2">
              <Link
                href="/resources"
                className="group rounded-[10px] border border-line bg-surface p-4 transition-colors hover:border-line-strong"
              >
                <span className="text-[12px] text-muted">← Previous</span>
                <span className="mt-0.5 block text-[15px] font-medium text-ink group-hover:text-accent">Resources and guides</span>
              </Link>
              <Link
                href="/resources/guides/how-to-monitor-a-rest-api"
                className="group rounded-[10px] border border-line bg-surface p-4 text-right transition-colors hover:border-line-strong"
              >
                <span className="text-[12px] text-muted">Next →</span>
                <span className="mt-0.5 block text-[15px] font-medium text-ink group-hover:text-accent">How to monitor a REST API</span>
              </Link>
            </nav>
          </article>
        </div>
      </Container>

      <CtaBand
        title="Ready to set up your first monitor?"
        body="The free plan is enough to follow this guide end to end."
        secondary={{ href: "/tools", label: "Try the free tools" }}
      />
    </div>
  );
}
