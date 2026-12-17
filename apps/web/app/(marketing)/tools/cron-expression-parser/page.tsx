import Link from "next/link";
import { ToolPage, toolMetadata } from "@/components/tools/tool-page";
import { CronParserTool } from "@/components/tools/cron-parser";

export const metadata = toolMetadata("cron-expression-parser");

export default function Page() {
  return (
    <ToolPage
      slug="cron-expression-parser"
      intro={
        <p>
          Enter a standard five-field cron expression (minute, hour, day of month, month, day of week) or a macro such as{" "}
          <code className="font-mono text-[0.92em]">@daily</code>. You get a plain-English description, a specific error message if a field is
          invalid, and the next 10 run times in your own time zone and in UTC. Everything is calculated in your browser.
        </p>
      }
      cta="Need an API checked on a schedule like this? Monitor it every five minutes with a free workspace, and get alerted when it fails."
      explanation={
        <>
          <p>A cron expression has five fields separated by spaces. Each field can contain:</p>
          <table>
            <thead>
              <tr>
                <th>Syntax</th>
                <th>Meaning</th>
                <th>Example</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><code>*</code></td>
                <td>every value</td>
                <td><code>* * * * *</code>: every minute</td>
              </tr>
              <tr>
                <td><code>a,b,c</code></td>
                <td>a list of values</td>
                <td><code>0 8,12,17 * * *</code>: at 08:00, 12:00 and 17:00</td>
              </tr>
              <tr>
                <td><code>a-b</code></td>
                <td>a range, inclusive</td>
                <td><code>0 9 * * 1-5</code>: 09:00 Monday to Friday</td>
              </tr>
              <tr>
                <td><code>*/n</code>, <code>a-b/n</code></td>
                <td>every n-th value, over the whole field or a range</td>
                <td><code>*/10 * * * *</code>: every 10 minutes</td>
              </tr>
              <tr>
                <td><code>JAN</code>–<code>DEC</code>, <code>SUN</code>–<code>SAT</code></td>
                <td>names for months and weekdays (case-insensitive)</td>
                <td><code>0 0 1 JAN *</code>: midnight on 1 January</td>
              </tr>
            </tbody>
          </table>
          <h3>Day of month and day of week together</h3>
          <p>
            When both the day-of-month and day-of-week fields are restricted (neither is <code>*</code>), cron runs when <strong>either</strong>{" "}
            matches. <code>0 0 13 * 5</code> runs on the 13th of every month <em>and</em> on every Friday, not only on Friday the 13th. The
            description and run times on this page follow that rule.
          </p>
          <h3>Time zones</h3>
          <p>
            Cron itself has no time zone: it uses the clock of the machine it runs on, which on servers is usually UTC. Choose whether the schedule
            should be interpreted in UTC or in your local time zone; each run is then shown in both. Around daylight saving changes, schedules in local
            time can skip or repeat a run, which is one reason many teams keep servers on UTC.
          </p>
          <h3>What is not supported</h3>
          <p>
            This parser covers standard cron. Extensions from Quartz or other schedulers, such as a seconds field, a year field, <code>L</code>,{" "}
            <code>W</code> and <code>#</code>, are reported as errors rather than guessed. <code>@reboot</code> is valid in crontab files but has no
            run times because it fires at system start-up.
          </p>
        </>
      }
      examples={
        <>
          <table>
            <thead>
              <tr>
                <th>Expression</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td><code>*/5 * * * *</code></td>
                <td>Every 5 minutes</td>
              </tr>
              <tr>
                <td><code>*/15 9-17 * * MON-FRI</code></td>
                <td>Every 15 minutes, between 09:00 and 17:59, Monday through Friday</td>
              </tr>
              <tr>
                <td><code>0 0 1 * *</code></td>
                <td>At 00:00 on day 1 of the month</td>
              </tr>
              <tr>
                <td><code>30 8,17 * * *</code></td>
                <td>At 08:30 and 17:30 every day</td>
              </tr>
              <tr>
                <td><code>0 3 * * 0</code></td>
                <td>At 03:00 on Sunday</td>
              </tr>
              <tr>
                <td><code>0 0 1 */3 *</code></td>
                <td>At 00:00 on day 1 of the month, in January, April, July and October</td>
              </tr>
            </tbody>
          </table>
          <p>
            Scheduling API checks? The guide <Link href="/resources/guides/how-to-monitor-a-rest-api">How to monitor a REST API</Link> covers how often
            to check and how to avoid noisy alerts. To see how fast an endpoint responds right now, use the{" "}
            <Link href="/tools/response-time-checker">API Response Time Checker</Link>.
          </p>
        </>
      }
    >
      <CronParserTool />
    </ToolPage>
  );
}
