import Link from "next/link";
import { CodeBlock } from "@/components/marketing/code-block";
import { Callout } from "@/components/marketing/prose";
import { SITE } from "@/lib/site";

export const toc = [
  { id: "what-monitoring-means", label: "What API monitoring actually means" },
  { id: "what-to-check", label: "What to check on every request" },
  { id: "which-endpoints", label: "Health endpoints vs real endpoints" },
  { id: "intervals-timeouts", label: "Intervals and timeouts" },
  { id: "avoid-flapping", label: "Avoiding noisy alerts" },
  { id: "authentication", label: "Authenticating your monitors safely" },
  { id: "maintenance", label: "Maintenance windows" },
  { id: "minimal-script", label: "A minimal monitoring script" },
  { id: "reporting", label: "Reporting reliability to clients" },
  { id: "checklist", label: "Checklist" },
];

const curlCheck = `curl -sS -o /dev/null \\
  -w "status=%{http_code} dns=%{time_namelookup}s connect=%{time_connect}s tls=%{time_appconnect}s ttfb=%{time_starttransfer}s total=%{time_total}s\\n" \\
  --max-time 10 \\
  https://api.example.com/v1/orders?limit=1`;

const scriptJs = `// monitor.mjs: run with \`node monitor.mjs\` (Node 18+ has fetch built in)
const URL_TO_CHECK = "https://api.example.com/v1/orders?limit=1";
const TIMEOUT_MS = 10_000;
const MAX_LATENCY_MS = 1_500;
const FAILURES_BEFORE_ALERT = 3;

let consecutiveFailures = 0;
let alerted = false;

async function check() {
  const started = performance.now();
  try {
    const res = await fetch(URL_TO_CHECK, {
      headers: { Authorization: \`Bearer \${process.env.MONITOR_TOKEN}\` },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    const latency = Math.round(performance.now() - started);
    const body = await res.json();

    const problems = [];
    if (res.status !== 200) problems.push(\`status \${res.status}\`);
    if (latency > MAX_LATENCY_MS) problems.push(\`slow: \${latency} ms\`);
    if (!Array.isArray(body.data)) problems.push("body.data is not an array");

    return { ok: problems.length === 0, latency, problems };
  } catch (err) {
    // Timeouts, DNS failures, refused connections and invalid JSON all land here.
    return { ok: false, latency: null, problems: [String(err)] };
  }
}

async function tick() {
  const result = await check();
  consecutiveFailures = result.ok ? 0 : consecutiveFailures + 1;

  if (consecutiveFailures >= FAILURES_BEFORE_ALERT && !alerted) {
    alerted = true;
    console.error("DOWN:", result.problems.join(", ")); // send an email or webhook here
  }
  if (result.ok && alerted) {
    alerted = false;
    console.log("RECOVERED");
  }
}

setInterval(tick, 60_000);
tick();`;

const scriptPy = `# monitor.py: requires \`pip install requests\`
import os, time, requests

URL = "https://api.example.com/v1/orders?limit=1"
TIMEOUT_S = 10
MAX_LATENCY_MS = 1500

def check():
    try:
        started = time.perf_counter()
        res = requests.get(
            URL,
            headers={"Authorization": f"Bearer {os.environ['MONITOR_TOKEN']}"},
            timeout=TIMEOUT_S,
        )
        latency_ms = (time.perf_counter() - started) * 1000
        problems = []
        if res.status_code != 200:
            problems.append(f"status {res.status_code}")
        if latency_ms > MAX_LATENCY_MS:
            problems.append(f"slow: {latency_ms:.0f} ms")
        if not isinstance(res.json().get("data"), list):
            problems.append("data is not a list")
        return problems
    except (requests.RequestException, ValueError) as exc:
        return [repr(exc)]

print(check() or "OK")`;

export default function Guide() {
  return (
    <>
      <p>
        Your API can return <code>200 OK</code> and still be broken. A gateway can answer while the database behind it is
        unreachable, an upstream change can turn a list into <code>null</code>, and a slow dependency can push response
        times past the point where the mobile app gives up. Good REST API monitoring catches all of these, and does it
        without waking anyone up for a single dropped packet. This guide walks through what to check, how often, and how
        to turn raw check results into alerts and reports people trust.
      </p>

      <h2 id="what-monitoring-means">What API monitoring actually means</h2>
      <p>
        API monitoring (often called synthetic monitoring) means sending real HTTP requests to your API on a schedule,
        from outside your infrastructure, and recording what comes back. It complements, rather than replaces, the
        metrics and logs your servers already produce. Server-side metrics tell you what your code saw; an external
        check tells you what a client saw, including DNS, TLS, load balancers and CDNs that your application never
        observes.
      </p>
      <p>Each check answers four questions:</p>
      <ol>
        <li>
          <strong>Is it reachable?</strong> Did DNS resolve, did the TCP and TLS handshakes complete, and did a response
          arrive before the timeout?
        </li>
        <li>
          <strong>Is the status right?</strong> Did the endpoint return the status you expect, usually 200?
        </li>
        <li>
          <strong>Is it fast enough?</strong> Was the total response time within the budget your clients can tolerate?
        </li>
        <li>
          <strong>Is the content right?</strong> Does the body have the fields, types and values clients rely on?
        </li>
      </ol>
      <p>Most homegrown monitors stop at the first two. The last two are where the interesting failures hide.</p>

      <h2 id="what-to-check">What to check on every request</h2>
      <h3>Availability and status code</h3>
      <p>
        Assert the exact status you expect instead of &ldquo;anything below 400&rdquo;. A <code>301</code> from a
        misconfigured proxy, or a <code>204</code> where you expected data, is a failure for most clients. Treat network
        errors (DNS failure, connection refused, TLS errors, timeouts) as failures with a clear reason, because the fix
        is different for each. If you are unsure what a code means, the{" "}
        <Link href="/tools/http-status-code-lookup">HTTP status code lookup</Link> lists causes and troubleshooting
        steps for every standard code.
      </p>
      <h3>Latency, broken down</h3>
      <p>
        Total response time is useful for alerting, but the breakdown is what you need for diagnosis: DNS lookup, TCP
        connect, TLS handshake, time to first byte (TTFB) and content download. A spike in TTFB points at the
        application or its database; a spike in connect or TLS time points at the network or load balancer. You can see
        this breakdown for a single request with curl:
      </p>
      <CodeBlock language="bash" code={curlCheck} />
      <p>
        Set a latency threshold from what your clients actually need, not from your current average. If the mobile app
        times out at 5 seconds, alert well below that, for example at 1.5 seconds sustained over several checks.
      </p>
      <h3>Content assertions</h3>
      <p>
        Content checks catch the failures that status codes miss. Useful assertions, from cheapest to most thorough:
      </p>
      <ul>
        <li>
          The <code>Content-Type</code> header is <code>application/json</code> (an HTML error page from a proxy fails
          here).
        </li>
        <li>The body parses as JSON.</li>
        <li>
          Specific values match: <code>status</code> equals <code>&quot;ok&quot;</code>, <code>data</code> is an array,{" "}
          <code>total</code> is a number.
        </li>
        <li>
          The whole body validates against a JSON Schema, so missing fields and type changes are reported by path.
        </li>
      </ul>
      <p>
        Schema validation is the most robust of these. The{" "}
        <Link href="/resources/guides/how-to-validate-json-api-responses">JSON response validation guide</Link> covers
        it in depth, and you can try it on a real response with the{" "}
        <Link href="/tools/api-response-validator">API response validator</Link>.
      </p>

      <h2 id="which-endpoints">Health endpoints vs real endpoints</h2>
      <p>
        A <code>/health</code> endpoint is cheap to call and easy to monitor, but it only tells you what it was written
        to tell you. Many health endpoints return 200 as long as the process is running, even when the database is down.
        Real endpoints exercise the full path: authentication, routing, database queries and serialization.
      </p>
      <p>A practical mix:</p>
      <ul>
        <li>
          <strong>One health endpoint</strong> that checks its critical dependencies (database, cache, queue) and returns
          503 when any is unavailable. Keep it fast and unauthenticated, and do not leak internal details in the body.
        </li>
        <li>
          <strong>Two to five real, read-only endpoints</strong> that matter most to clients: the list or search call the
          app opens with, the login or token refresh, a detail endpoint. Use small page sizes (<code>?limit=1</code>) to
          keep the load negligible.
        </li>
      </ul>
      <p>
        Avoid monitoring endpoints that write data. If you must check a write path, use a dedicated test account and an
        idempotent operation, and make sure the data is easy to identify and clean up.
      </p>

      <h2 id="intervals-timeouts">Intervals and timeouts</h2>
      <p>
        The check interval sets how quickly you can detect a problem. At a 5-minute interval with a 3-failure threshold,
        an outage can take up to about 15 minutes to raise an alert. At 1 minute, about 3 minutes. Shorter intervals
        detect faster but generate more requests and more data; for most client APIs, 1 to 5 minutes is a sensible
        range. Pick shorter intervals for revenue-critical paths and longer ones for back-office APIs.
      </p>
      <p>
        Always set a timeout, and set it lower than the interval so checks never overlap. A good default is 10 seconds,
        or a little above the longest response time a real client would wait for. A check that hangs without a timeout
        is not a check: it silently stops reporting.
      </p>

      <h2 id="avoid-flapping">Avoiding noisy alerts</h2>
      <p>
        A single failed request is weak evidence. Networks drop packets, a deploy restarts a pod, an upstream has a
        momentary blip. If every failure pages someone, people learn to ignore alerts, which is worse than having none.
      </p>
      <ul>
        <li>
          <strong>Require consecutive failures</strong> before opening an incident, typically 2 or 3. Reset the counter
          on the first success.
        </li>
        <li>
          <strong>Alert once per incident</strong>, then again when it recovers. Do not send a new notification for every
          failed check during the same outage.
        </li>
        <li>
          <strong>Record the reason</strong> for each failure (timeout, status 502, assertion failed at{" "}
          <code>$.data</code>). An alert that says what broke saves the first ten minutes of every investigation.
        </li>
        <li>
          <strong>Treat rate limiting separately.</strong> A <code>429</code> usually means your monitor is calling too
          often or sharing a quota with real traffic. See{" "}
          <Link href="/resources/guides/what-is-http-429-error">what an HTTP 429 error means</Link>.
        </li>
      </ul>

      <h2 id="authentication">Authenticating your monitors safely</h2>
      <p>
        Most real endpoints need credentials. Give monitors their own credentials instead of reusing a developer&apos;s
        personal token or a production admin key:
      </p>
      <ul>
        <li>Create a dedicated, read-only API key or service account scoped to the endpoints you monitor.</li>
        <li>Make it easy to revoke and rotate without affecting real users.</li>
        <li>
          Store it encrypted, never in a shared spreadsheet or in the monitor&apos;s URL as a query parameter, where it
          ends up in logs.
        </li>
        <li>
          If the API issues short-lived tokens, monitor the token endpoint too; an expired client secret is a common
          cause of &ldquo;everything is down&rdquo;.
        </li>
      </ul>
      <Callout tone="warn" title="Don't paste production secrets into random tools">
        <p>
          Online request testers send your headers through someone else&apos;s server. Use test credentials when trying
          an endpoint in a public tool, including ours.
        </p>
      </Callout>

      <h2 id="maintenance">Maintenance windows</h2>
      <p>
        Planned downtime should not count against reliability or trigger alerts. Pause monitors (or mark the period as
        maintenance) before a planned migration and resume them afterwards. Keep the pause visible: a monitor that was
        paused for maintenance and never resumed is a common blind spot. When you report to clients, show maintenance
        separately from unplanned downtime instead of hiding it.
      </p>

      <h2 id="minimal-script">A minimal monitoring script</h2>
      <p>
        Here is a small, complete monitor in Node.js. It checks status, latency and one content assertion, applies a
        consecutive-failure threshold, and reports recovery:
      </p>
      <CodeBlock language="javascript" title="monitor.mjs" code={scriptJs} />
      <p>The same check in Python with the requests library:</p>
      <CodeBlock language="python" title="monitor.py" code={scriptPy} />
      <p>
        Scripts like this are a good start, and fine for a single API. Their limits show up quickly once you look after
        several projects:
      </p>
      <ul>
        <li>
          They run on your own infrastructure, so when that machine or network fails, the monitor fails with it and
          nobody is told.
        </li>
        <li>There is no history, so you cannot answer &ldquo;what was our uptime last month?&rdquo;</li>
        <li>Credentials live in environment variables on a server you also have to maintain.</li>
        <li>
          Each new client means another copy of the script, another set of thresholds and another alert channel.
        </li>
      </ul>

      <h2 id="reporting">Reporting reliability to clients</h2>
      <p>
        If you build or maintain APIs for clients, monitoring is also a communication tool. A short monthly report
        builds more trust than a long incident apology. A useful report includes:
      </p>
      <ul>
        <li>Uptime percentage per endpoint for the period, with the method used to calculate it.</li>
        <li>Each incident: when it started, how long it lasted, the reason recorded, and what was done.</li>
        <li>Response time trends (median and a high percentile such as p95), not just the average.</li>
        <li>Planned maintenance, listed separately.</li>
      </ul>
      <p>
        Be precise about what the numbers mean. Uptime measured from a single location every five minutes is an
        estimate of what clients experienced, not a guarantee. Saying so up front avoids arguments later.
      </p>
      <p>
        {SITE.name} is built for this workflow: group monitors by client and project, add status, latency and schema
        assertions, and share a reliability report with each client. Checks currently run from a single monitoring
        region, and reports say so.
      </p>

      <h2 id="checklist">Checklist</h2>
      <ul>
        <li>Monitor one dependency-aware health endpoint and a few real, read-only endpoints.</li>
        <li>Assert the exact status code, a latency budget, and the response structure.</li>
        <li>Set a timeout lower than the interval; 10 seconds is a good default.</li>
        <li>Open incidents after 2&ndash;3 consecutive failures; alert once, and again on recovery.</li>
        <li>Use dedicated, read-only, revocable credentials for monitors.</li>
        <li>Pause monitors for planned maintenance, and resume them.</li>
        <li>Report uptime, incidents and latency percentiles to stakeholders, and explain how they were measured.</li>
      </ul>
      <p>
        To try a single endpoint right now, use the <Link href="/tools/api-status-checker">API status checker</Link> or
        measure a few samples with the <Link href="/tools/response-time-checker">response time checker</Link>.
      </p>
    </>
  );
}
