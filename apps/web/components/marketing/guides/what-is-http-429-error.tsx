import Link from "next/link";
import { CodeBlock } from "@/components/marketing/code-block";
import { Callout } from "@/components/marketing/prose";
import { SITE } from "@/lib/site";

export const toc = [
  { id: "definition", label: "What 429 Too Many Requests means" },
  { id: "why-rate-limit", label: "Why APIs rate limit" },
  { id: "headers", label: "Reading the response headers" },
  { id: "algorithms", label: "How limits are counted" },
  { id: "backoff", label: "Retrying with backoff and jitter" },
  { id: "idempotency", label: "Which requests are safe to retry" },
  { id: "avoid", label: "Avoiding 429s in the first place" },
  { id: "monitoring", label: "How monitoring should treat 429" },
  { id: "provider", label: "If you run the API" },
];

const exampleResponse = `HTTP/1.1 429 Too Many Requests
Content-Type: application/json
Retry-After: 30
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 0
X-RateLimit-Reset: 1797503430

{ "error": { "code": "RATE_LIMITED", "message": "Too many requests. Try again in 30 seconds." } }`;

const retryAfterJs = `/** Returns the delay in milliseconds requested by a Retry-After header, or null. */
function parseRetryAfter(value) {
  if (!value) return null;
  if (/^\\d+$/.test(value.trim())) return Number(value) * 1000; // delay-seconds
  const date = Date.parse(value); // HTTP-date, e.g. "Wed, 21 Oct 2026 07:28:00 GMT"
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}`;

const backoffJs = `const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * fetch with retries for 429 and 503. Honours Retry-After, otherwise uses
 * exponential backoff with full jitter. Only use for idempotent requests.
 */
export async function fetchWithRetry(url, options = {}, { maxRetries = 5, baseMs = 500, capMs = 30_000 } = {}) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(url, options);
    if (res.status !== 429 && res.status !== 503) return res;
    if (attempt >= maxRetries) return res; // give up and let the caller handle it

    const requested = parseRetryAfter(res.headers.get("retry-after"));
    const backoff = Math.random() * Math.min(capMs, baseMs * 2 ** attempt); // full jitter
    const delay = requested ?? backoff;
    if (delay > capMs) return res; // the server asked us to wait longer than we are willing to

    await res.body?.cancel(); // free the connection before waiting
    await sleep(delay);
  }
}`;

const backoffPy = `import random
import time
from email.utils import parsedate_to_datetime

import requests

def retry_after_seconds(value):
    """Seconds requested by a Retry-After header, or None."""
    if not value:
        return None
    if value.strip().isdigit():
        return int(value)
    try:
        when = parsedate_to_datetime(value)
        return max(0.0, when.timestamp() - time.time())
    except (TypeError, ValueError):
        return None

def get_with_retry(url, max_retries=5, base=0.5, cap=30.0, **kwargs):
    """GET with retries on 429/503: Retry-After first, else exponential backoff with full jitter."""
    kwargs.setdefault("timeout", 10)
    for attempt in range(max_retries + 1):
        res = requests.get(url, **kwargs)
        if res.status_code not in (429, 503) or attempt == max_retries:
            return res
        delay = retry_after_seconds(res.headers.get("Retry-After"))
        if delay is None:
            delay = random.uniform(0, min(cap, base * 2 ** attempt))
        if delay > cap:
            return res
        time.sleep(delay)`;

const tokenBucket = `// A minimal in-memory token bucket: capacity 10, refills 1 token per second.
class TokenBucket {
  constructor(capacity = 10, refillPerSec = 1) {
    this.capacity = capacity;
    this.tokens = capacity;
    this.refillPerSec = refillPerSec;
    this.last = Date.now();
  }
  take() {
    const now = Date.now();
    this.tokens = Math.min(this.capacity, this.tokens + ((now - this.last) / 1000) * this.refillPerSec);
    this.last = now;
    if (this.tokens < 1) return false; // respond 429
    this.tokens -= 1;
    return true;
  }
}`;

export default function Guide() {
  return (
    <>
      <p>
        <code>429 Too Many Requests</code> is the status an API returns when you have sent more requests than it allows
        in a period of time. It is not a server failure and usually not a bug in your request: it is the server asking
        you to slow down. Handled well, a 429 costs a short delay. Handled badly (an immediate retry loop), it turns a
        brief limit into a sustained outage for your integration. This guide explains what the error means, how to read
        the headers that come with it, and how to retry correctly.
      </p>

      <h2 id="definition">What 429 Too Many Requests means</h2>
      <p>
        Status 429 is defined in RFC 6585: &ldquo;the user has sent too many requests in a given amount of time
        (&lsquo;rate limiting&rsquo;)&rdquo;. The RFC deliberately does not say how the limit is measured or who
        &ldquo;the user&rdquo; is. Depending on the API, a limit may apply per API key, per account, per IP address, per
        endpoint, or to a combination. The response may include a <code>Retry-After</code> header saying how long to
        wait.
      </p>
      <CodeBlock language="http" title="a typical 429 response" code={exampleResponse} />
      <p>
        429 is distinct from <code>503 Service Unavailable</code> (the server is overloaded or down for everyone) and from{" "}
        <code>403 Forbidden</code> (you are not allowed at all). Some APIs, incorrectly, return 403 or 503 for rate
        limits; their documentation will say so. You can compare these codes in the{" "}
        <Link href="/tools/http-status-code-lookup">HTTP status code lookup</Link>.
      </p>

      <h2 id="why-rate-limit">Why APIs rate limit</h2>
      <ul>
        <li>
          <strong>Fairness</strong>: one noisy client should not degrade the service for everyone else.
        </li>
        <li>
          <strong>Protection</strong>: limits blunt brute-force login attempts, scraping and accidental infinite loops.
        </li>
        <li>
          <strong>Cost control</strong>: each request has a cost, especially when it calls paid upstream services.
        </li>
        <li>
          <strong>Plan enforcement</strong>: many APIs sell higher limits on higher plans.
        </li>
      </ul>

      <h2 id="headers">Reading the response headers</h2>
      <h3>Retry-After</h3>
      <p>
        <code>Retry-After</code> is defined in RFC 9110 and has two forms: a number of seconds (<code>Retry-After: 30</code>
        ) or an HTTP-date (<code>Retry-After: Wed, 21 Oct 2026 07:28:00 GMT</code>). Your client must handle both. When
        it is present, it is the most reliable signal you have:
      </p>
      <CodeBlock language="javascript" code={retryAfterJs} />
      <h3>Rate limit headers</h3>
      <p>
        Many APIs also tell you about your quota on every response, not just on 429s. There is no single standard yet.
        The most common convention is a family of non-standard headers:
      </p>
      <ul>
        <li>
          <code>X-RateLimit-Limit</code>: requests allowed in the window.
        </li>
        <li>
          <code>X-RateLimit-Remaining</code>: requests left in the current window.
        </li>
        <li>
          <code>X-RateLimit-Reset</code>: when the window resets. Some APIs send a Unix timestamp, others send seconds
          remaining. Check the documentation; guessing wrong makes you wait 55 years or zero seconds.
        </li>
      </ul>
      <p>
        The IETF HTTPAPI working group has been standardizing <code>RateLimit</code> and <code>RateLimit-Policy</code>{" "}
        headers (without the <code>X-</code> prefix). The draft has changed format between revisions, so if an API sends
        them, follow that API&apos;s documentation for the exact syntax.
      </p>
      <p>
        You can see which of these headers an endpoint returns with the{" "}
        <Link href="/tools/api-status-checker">API status checker</Link>, which lists all response headers.
      </p>

      <h2 id="algorithms">How limits are counted</h2>
      <p>Knowing the algorithm explains behaviour that otherwise looks random:</p>
      <ul>
        <li>
          <strong>Fixed window</strong>: count requests per calendar minute (or hour). Simple, but allows bursts at the
          boundary: 100 requests at 10:00:59 and another 100 at 10:01:00.
        </li>
        <li>
          <strong>Sliding window</strong>: count requests in the last 60 seconds at any moment. Smoother, slightly more
          expensive to compute.
        </li>
        <li>
          <strong>Token bucket</strong>: a bucket holds up to N tokens and refills at a steady rate; each request takes a
          token. It allows short bursts up to N while enforcing an average rate.
        </li>
      </ul>
      <CodeBlock language="javascript" title="token bucket (illustration)" code={tokenBucket} />
      <p>
        With a token bucket, a client that waits briefly regains capacity gradually, which is why a short pause often
        fixes a 429 even when the documented limit is per hour.
      </p>

      <h2 id="backoff">Retrying with backoff and jitter</h2>
      <p>
        The worst response to a 429 is an immediate retry. It consumes more quota, and if many clients do it at once,
        they keep the limit saturated. The standard approach:
      </p>
      <ol>
        <li>
          If the response has <code>Retry-After</code>, wait that long.
        </li>
        <li>
          Otherwise, wait an exponentially increasing time: 0.5 s, 1 s, 2 s, 4 s&hellip; up to a cap.
        </li>
        <li>
          Add jitter: pick a random delay between zero and the exponential value (&ldquo;full jitter&rdquo;), so clients
          that failed together do not retry together.
        </li>
        <li>Stop after a fixed number of attempts and surface the error.</li>
      </ol>
      <CodeBlock language="javascript" title="fetch-with-retry.mjs" code={backoffJs} />
      <p>The same logic in Python with requests:</p>
      <CodeBlock language="python" title="retry.py" code={backoffPy} />
      <p>
        For production Python code, <code>urllib3.util.Retry</code> mounted on a <code>requests</code> session through{" "}
        <code>HTTPAdapter</code> implements backoff and <code>Retry-After</code> handling for you; the code above shows
        what it does.
      </p>

      <h2 id="idempotency">Which requests are safe to retry</h2>
      <p>
        A 429 normally means the request was not processed, but you cannot always be sure, especially behind proxies and
        gateways that apply their own limits. Retrying is safe for idempotent methods (<code>GET</code>,{" "}
        <code>HEAD</code>, <code>PUT</code>, <code>DELETE</code>, <code>OPTIONS</code>), where repeating the request has
        the same effect as sending it once.
      </p>
      <p>
        For <code>POST</code> and <code>PATCH</code>, retry blindly only if the API supports idempotency keys: you send a
        unique key (often an <code>Idempotency-Key</code> header) and the server guarantees a repeated request with the
        same key is applied once. Without that, a retried payment or order request can be executed twice.
      </p>
      <Callout tone="warn" title="Never retry in a tight loop">
        <p>
          A loop without delay can send thousands of requests per second and get your key or IP blocked for much longer
          than the original limit.
        </p>
      </Callout>

      <h2 id="avoid">Avoiding 429s in the first place</h2>
      <ul>
        <li>Read the documented limits and stay under them with a client-side limiter (a token bucket like the one above).</li>
        <li>
          Watch <code>X-RateLimit-Remaining</code> and slow down before it reaches zero.
        </li>
        <li>Cache responses that do not change often, and use conditional requests (<code>ETag</code> / <code>If-None-Match</code>).</li>
        <li>Batch: use list endpoints and bulk APIs instead of one request per item.</li>
        <li>Prefer webhooks over polling when the API offers them.</li>
        <li>Spread scheduled jobs instead of starting them all at the top of the hour.</li>
      </ul>

      <h2 id="monitoring">How monitoring should treat 429</h2>
      <p>
        If your uptime monitor receives a 429, the API is up, but your monitor (or something sharing its quota) is
        calling too often. Treating 429 as &ldquo;down&rdquo; produces false incidents; ignoring it hides a real problem
        for clients who share that limit. Sensible handling:
      </p>
      <ul>
        <li>Record 429 as its own failure reason, distinct from timeouts and 5xx errors.</li>
        <li>
          Give monitors their own API key where possible, so monitoring does not consume your production quota, and
          vice versa.
        </li>
        <li>Lengthen the check interval for endpoints with tight limits; once every few minutes is enough.</li>
        <li>
          Do not retry immediately inside a check. Let the next scheduled check be the retry, and require consecutive
          failures before opening an incident.
        </li>
      </ul>
      <p>
        These practices are covered more broadly in{" "}
        <Link href="/resources/guides/how-to-monitor-a-rest-api">how to monitor a REST API</Link>. In {SITE.name}, a 429
        response appears with its status code and reason in the check history, so you can tell rate limiting apart from
        an outage.
      </p>

      <h2 id="provider">If you run the API</h2>
      <ul>
        <li>
          Return 429 (not 403 or 500) with a <code>Retry-After</code> header and a short, machine-readable error body.
        </li>
        <li>Document your limits, what they apply to (key, user, IP), and the headers you send.</li>
        <li>Send quota headers on successful responses too, so clients can slow down before they hit the limit.</li>
        <li>Keep limits per credential rather than per IP where you can; many clients share IPs behind NAT and proxies.</li>
      </ul>
    </>
  );
}
