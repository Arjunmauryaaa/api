import Link from "next/link";
import { ToolPage, toolMetadata } from "@/components/tools/tool-page";
import { HttpStatusLookup } from "@/components/tools/http-status-lookup";
import { HTTP_STATUSES, STATUS_CLASSES, type StatusClass } from "@/lib/tools/http-status";
import { cn } from "@/lib/cn";

export const metadata = toolMetadata("http-status-code-lookup");

const CLASS_BORDER: Record<StatusClass, string> = {
  "1xx": "border-l-[#b6bcc8]",
  "2xx": "border-l-ok",
  "3xx": "border-l-info",
  "4xx": "border-l-warn",
  "5xx": "border-l-bad",
};

const CLASS_TONE: Record<StatusClass, string> = {
  "1xx": "bg-[#eef0f4] text-muted",
  "2xx": "bg-ok-soft text-ok",
  "3xx": "bg-info-soft text-info",
  "4xx": "bg-warn-soft text-[#a86513]",
  "5xx": "bg-bad-soft text-bad",
};

function Reference() {
  return (
    <section aria-labelledby="reference" className="mt-12">
      <h2 id="reference" className="text-[21px] font-semibold tracking-tight text-ink">
        Full HTTP status code reference
      </h2>
      <p className="mt-2 text-[15px] leading-relaxed text-muted">
        Every standard code, grouped by class. Link to an entry with its number, for example{" "}
        <a href="#429" className="text-accent underline underline-offset-2">
          #429
        </a>
        .
      </p>
      <nav aria-label="Status classes" className="mt-4 flex flex-wrap gap-2">
        {STATUS_CLASSES.map((c) => (
          <a
            key={c.id}
            href={`#class-${c.id}`}
            className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 text-[13px] font-medium text-ink hover:border-line-strong"
          >
            <span className={cn("rounded-[4px] px-1 font-mono text-[11.5px]", CLASS_TONE[c.id])}>{c.id}</span>
            {c.label.replace(`${c.id} `, "")}
            <span className="font-mono text-[11.5px] text-muted">{HTTP_STATUSES.filter((s) => s.cls === c.id).length}</span>
          </a>
        ))}
      </nav>
      {STATUS_CLASSES.map((c) => (
        <div key={c.id} className="mt-10">
          <h3 id={`class-${c.id}`} className="flex scroll-mt-24 items-center gap-2 text-[18px] font-semibold text-ink">
            <span className={cn("rounded-[6px] px-1.5 py-0.5 font-mono text-[14px]", CLASS_TONE[c.id])}>{c.id}</span>
            {c.label.replace(`${c.id} `, "")}
          </h3>
          <p className="mt-1 text-[14.5px] text-muted">{c.summary}</p>
          <div className="mt-4 flex flex-col gap-3">
            {HTTP_STATUSES.filter((s) => s.cls === c.id).map((s) => (
              <article
                key={s.code}
                id={String(s.code)}
                aria-labelledby={`h-${s.code}`}
                className={cn("scroll-mt-24 rounded-[10px] border border-l-4 border-line bg-surface p-4 target:ring-2 target:ring-accent/25", CLASS_BORDER[s.cls])}
              >
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                  <h4 id={`h-${s.code}`} className="flex items-center gap-2 text-[16px] font-semibold text-ink">
                    <span className={cn("rounded-[6px] px-1.5 py-0.5 font-mono text-[13px]", CLASS_TONE[s.cls])}>{s.code}</span>
                    {s.name}
                  </h4>
                  <span className="text-[12.5px] text-muted">
                    {s.spec}
                    {s.note ? ` · ${s.note}` : ""}
                  </span>
                </div>
                <p className="mt-2 text-[14.5px] leading-relaxed text-ink">{s.meaning}</p>
                <div className="mt-3 grid gap-3 text-[14px] md:grid-cols-2">
                  <div>
                    <p className="text-[12.5px] font-semibold text-ink">Common causes</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[#2c313c]">
                      {s.causes.map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  </div>
                  <div>
                    <p className="text-[12.5px] font-semibold text-ink">Troubleshooting</p>
                    <ul className="mt-1 list-disc space-y-0.5 pl-5 text-[#2c313c]">
                      {s.troubleshooting.map((x) => (
                        <li key={x}>{x}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </article>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}

export default function Page() {
  return (
    <ToolPage
      slug="http-status-code-lookup"
      intro={
        <p>
          Search any HTTP status code by number or name to see what it means, what usually causes it and how to troubleshoot it. The list covers every
          code defined in RFC 9110 plus widely used codes from other standards, such as 429 Too Many Requests and 451 Unavailable For Legal Reasons.
          The full reference is further down this page.
        </p>
      }
      cta="Want to know the moment an endpoint starts returning 5xx errors? A free workspace checks it on a schedule and opens an incident when it fails."
      explanation={
        <>
          <p>
            Every HTTP response starts with a three-digit status code. The first digit is the class, and clients that do not recognise a specific code
            must treat it like the <code>x00</code> code of its class: an unknown <code>4xx</code> is handled as 400, an unknown <code>5xx</code> as
            500.
          </p>
          <ul>
            <li>
              <strong>1xx and 2xx</strong>: the request is progressing or succeeded. A 2xx does not guarantee the body is correct; some APIs return
              200 with an error object, which is why monitoring should also validate the response body.
            </li>
            <li>
              <strong>3xx</strong>: follow the <code>Location</code> header. 307 and 308 keep the method and body; 301 and 302 may turn a POST into a
              GET.
            </li>
            <li>
              <strong>4xx</strong>: the request needs to change. Retrying the same request usually fails again, with exceptions such as 408 and 429,
              which are worth retrying after a delay.
            </li>
            <li>
              <strong>5xx</strong>: the server or something behind it failed. 502, 503 and 504 are often transient and safe to retry with backoff for
              idempotent requests.
            </li>
          </ul>
          <p>
            The status line also carries a reason phrase such as &quot;Not Found&quot;, but clients must not rely on it: HTTP/2 and HTTP/3 drop it
            entirely and servers can send any text.
          </p>
        </>
      }
      examples={
        <>
          <p>Status codes that are easy to confuse:</p>
          <table>
            <thead>
              <tr>
                <th>Codes</th>
                <th>Difference</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><a href="#401">401</a> vs <a href="#403">403</a></td>
                <td>401: you are not authenticated (missing or invalid credentials). 403: you are authenticated, or it does not matter, but not allowed.</td>
              </tr>
              <tr>
                <td><a href="#400">400</a> vs <a href="#422">422</a></td>
                <td>400: the request is malformed (for example invalid JSON). 422: it is well-formed but fails validation rules.</td>
              </tr>
              <tr>
                <td><a href="#502">502</a> vs <a href="#504">504</a></td>
                <td>502: the upstream answered with something invalid or closed the connection. 504: the upstream did not answer in time.</td>
              </tr>
              <tr>
                <td><a href="#404">404</a> vs <a href="#410">410</a></td>
                <td>404: not found, possibly temporarily. 410: permanently removed.</td>
              </tr>
              <tr>
                <td><a href="#301">301</a> vs <a href="#308">308</a></td>
                <td>Both are permanent redirects; only 308 guarantees the method and body are kept.</td>
              </tr>
            </tbody>
          </table>
          <p>
            To see which status a live endpoint returns, use the <Link href="/tools/api-status-checker">API Status Checker</Link>. Rate limited? Read{" "}
            <Link href="/resources/guides/what-is-http-429-error">What is an HTTP 429 error?</Link>
          </p>
        </>
      }
      after={<Reference />}
    >
      <HttpStatusLookup />
    </ToolPage>
  );
}
