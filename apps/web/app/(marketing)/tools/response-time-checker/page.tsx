import Link from "next/link";
import { ResponseTimeChecker } from "@/components/tools/response-time-checker";
import { ToolPage, toolMetadata } from "@/components/tools/tool-page";

export const metadata = toolMetadata("response-time-checker");

export default function Page() {
  return (
    <ToolPage
      slug="response-time-checker"
      intro={
        <p>
          A single request tells you little about an API&apos;s speed: the first call may pay for DNS, TLS and cold caches,
          and any request can hit a slow moment. This tool sends up to five requests one after another and summarises the
          latency, so you can see the typical response time and how much it varies.
        </p>
      }
      cta="Want a response time history instead of five samples? A free workspace checks your endpoint on a schedule and charts latency over time."
      explanation={
        <>
          <p>
            <strong>Where the time is measured.</strong> Every sample is sent and timed by our server in one region, not by
            your browser. The numbers include the network distance between that region and the API, so they will differ
            from what users elsewhere see, and from what your browser would measure.
          </p>
          <ul>
            <li>
              <strong>Min</strong> is the best case, often a request that reused warm caches.
            </li>
            <li>
              <strong>Average</strong> is the arithmetic mean. A single slow sample pulls it up noticeably.
            </li>
            <li>
              <strong>Median (p50)</strong> is the middle value: half the samples were faster. With few samples it is a
              better &quot;typical&quot; number than the average. For an even number of samples it is the mean of the two
              middle values.
            </li>
            <li>
              <strong>Max</strong> is the slowest sample. A max far above the median points to occasional slow requests
              (cold starts, garbage collection, a busy database) that deserve investigation.
            </li>
          </ul>
          <p>
            Five samples are enough to spot a cold start or an obviously slow endpoint, but not to compute meaningful p95 or
            p99 values. For those you need many measurements over hours or days, which is what scheduled monitoring
            provides.
          </p>
          <p>
            Samples run sequentially, never in parallel, and the run is capped at five requests. If the checker&apos;s rate
            limit is reached the run stops and the samples collected so far are kept.
          </p>
        </>
      }
      examples={
        <>
          <p>
            <strong>Cold start.</strong> Samples of 1,240 ms, 180 ms, 175 ms, 190 ms and 182 ms: the first request woke up a
            serverless function or filled a cache. The median (182 ms) describes normal behaviour; the max shows what the
            first user after an idle period experiences.
          </p>
          <p>
            <strong>Consistently slow.</strong> All samples between 900 ms and 1,100 ms with a fast DNS/connect phase means
            the server itself is slow to respond. Use the{" "}
            <Link href="/tools/api-status-checker">API Status Checker</Link> to see the time-to-first-byte breakdown for a
            single request.
          </p>
          <p>
            <strong>Errors mixed with successes.</strong> If some samples return <code>429</code> or <code>503</code>, the
            API is rate limiting or shedding load. See{" "}
            <Link href="/resources/guides/what-is-http-429-error">What is an HTTP 429 error?</Link>
          </p>
        </>
      }
    >
      <ResponseTimeChecker />
    </ToolPage>
  );
}
