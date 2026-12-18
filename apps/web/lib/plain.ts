/**
 * Plain-language layer for Simple mode.
 *
 * Pure functions that turn technical monitoring data into short, factual, plain-English text.
 * No React, no DOM, no globals: every function takes what it needs (including `now` and the
 * time zone) so outputs are deterministic and unit-testable.
 */
import type { Assertion, Change, Diagnosis, DiagnosisWho, Failure } from "./types";

/* ------------------------------------------------------------------ status words */

export type PlainTone = "ok" | "warn" | "bad" | "muted" | "info";
export type PlainStatusKey = "working" | "slow" | "down" | "paused" | "setup" | "pending";

export const STATUS_WORDS: Record<PlainStatusKey, { word: string; tone: PlainTone; short: string }> = {
  working: { word: "Working", tone: "ok", short: "Everything looks normal." },
  slow: { word: "Slow", tone: "warn", short: "It answers, but slower than it should." },
  down: { word: "Not working", tone: "bad", short: "It isn't answering properly." },
  paused: { word: "Paused", tone: "muted", short: "We aren't checking it right now." },
  setup: { word: "Waiting for setup", tone: "info", short: "We need a few details before we can check it." },
  pending: { word: "Not checked yet", tone: "muted", short: "The first check runs shortly." },
};

type StatusLike = { status?: string | null; is_paused?: boolean | null; setup_state?: string | null };

/** One status word for a monitor (setup beats paused beats the last check result). */
export function statusKeyOf(m: StatusLike): PlainStatusKey {
  if (m.setup_state && m.setup_state !== "ready") return "setup";
  if (m.is_paused || m.status === "paused") return "paused";
  switch (m.status) {
    case "operational":
    case "up":
      return "working";
    case "degraded":
      return "slow";
    case "down":
      return "down";
    default:
      return "pending";
  }
}

/** Outcome of one check ("up" | "degraded" | "down") as a status key. */
export function outcomeKey(outcome: string | null | undefined): PlainStatusKey {
  if (outcome === "up") return "working";
  if (outcome === "degraded") return "slow";
  if (outcome === "down") return "down";
  return "pending";
}

/** Health of a client/project rollup as a status key. */
export function healthKey(h: string | null | undefined): PlainStatusKey {
  if (h === "operational") return "working";
  if (h === "degraded") return "slow";
  if (h === "down") return "down";
  if (h === "paused") return "paused";
  return "pending";
}

/** Higher = worse; used to sort "needs attention" lists. */
export function severityRank(k: PlainStatusKey): number {
  return { down: 5, setup: 4, slow: 3, pending: 1, paused: 0, working: -1 }[k];
}

/* ------------------------------------------------------------------ numbers and words */

export function plural(n: number, one: string, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/** "the API" / "both APIs" / "all 23 APIs". */
export function apisWord(n: number) {
  return n === 1 ? "API" : "APIs";
}

/* ------------------------------------------------------------------ status codes */

export function explainStatusCode(code: number | null | undefined): string {
  if (code == null) return "No answer";
  if (code >= 200 && code < 300) return code === 204 ? "Answered normally (with no content)" : code === 201 ? "Answered normally (created)" : "Answered normally";
  if (code >= 300 && code < 400) return "Sent us somewhere else (a redirect)";
  switch (code) {
    case 400:
      return "Rejected the request: something in what we sent wasn't accepted";
    case 401:
    case 403:
      return "Refused access: the login or key may be wrong or expired";
    case 404:
      return "Address not found: the endpoint may have moved";
    case 405:
      return "Doesn't accept this kind of request at this address";
    case 408:
      return "Gave up waiting for our request";
    case 409:
      return "Reported a conflict with existing data";
    case 410:
      return "Address no longer exists";
    case 422:
      return "Couldn't process the data we sent";
    case 429:
      return "Too many requests: the API is rate-limiting us";
    case 500:
      return "The API had an internal error";
    case 501:
      return "The API doesn't support this request";
    case 502:
    case 503:
    case 504:
      return "The API or its server is unavailable";
  }
  if (code >= 400 && code < 500) return "Rejected the request";
  if (code >= 500) return "The API had a server problem";
  return "Answered with an unusual code";
}

/* ------------------------------------------------------------------ error types */

export type PlainReason = { title: string; detail: string; who: DiagnosisWho };

const ERROR_TYPES: Record<string, PlainReason> = {
  timeout: { title: "The API took too long to answer", detail: "We waited, but no answer came back before the time limit.", who: "api_provider" },
  connect_timeout: { title: "The server wasn't responding", detail: "We couldn't open a connection to the server before the time limit.", who: "network" },
  dns_error: { title: "The API's address couldn't be found", detail: "The web address doesn't point to a server right now. The domain may be wrong, expired or misconfigured.", who: "api_provider" },
  connection_error: { title: "The server refused the connection", detail: "The server is reachable but isn't accepting connections. It may be stopped or restarting.", who: "api_provider" },
  connection_refused: { title: "The server refused the connection", detail: "The server is reachable but isn't accepting connections. It may be stopped or restarting.", who: "api_provider" },
  tls_error: { title: "The secure connection failed", detail: "The site's security certificate is invalid, expired or doesn't match the address.", who: "api_provider" },
  ssl_error: { title: "The secure connection failed", detail: "The site's security certificate is invalid, expired or doesn't match the address.", who: "api_provider" },
  protocol_error: { title: "The server sent a broken answer", detail: "What came back wasn't a valid web response.", who: "api_provider" },
  too_many_redirects: { title: "The API kept redirecting us", detail: "It sent us from one address to another too many times.", who: "your_settings" },
  blocked_destination: { title: "This address isn't allowed", detail: "For safety we don't check private or internal network addresses.", who: "your_settings" },
  invalid_request: { title: "The check's settings are invalid", detail: "Something in how this check is set up can't be sent.", who: "your_settings" },
  setup_failed: { title: "The sign-in step failed", detail: "A step that runs before the check (such as getting a login token) didn't work.", who: "your_settings" },
  invalid_json: { title: "The answer was garbled", detail: "It wasn't in the data format we expected.", who: "api_provider" },
  validation_failed: { title: "The answer wasn't what we expected", detail: "The API answered, but some of the data didn't pass our checks.", who: "api_provider" },
  unexpected_status: { title: "The API answered with an error", detail: "It responded, but not with a success code.", who: "api_provider" },
  breaking_change: { title: "The response format changed", detail: "Fields that apps rely on were removed or changed type.", who: "api_provider" },
  degraded: { title: "The API is slow", detail: "It answers, but slower than its limit.", who: "api_provider" },
  http_error: { title: "The request failed", detail: "Something went wrong while talking to the API.", who: "unknown" },
  unknown_error: { title: "The check failed for an unknown reason", detail: "Something unexpected went wrong.", who: "unknown" },
  failure: { title: "The check failed", detail: "The API didn't pass this check.", who: "unknown" },
};

export function explainErrorType(type: string | null | undefined): PlainReason {
  if (!type) return ERROR_TYPES.failure;
  return ERROR_TYPES[type] ?? { title: "The check failed", detail: humanizeKey(type), who: "unknown" };
}

function humanizeKey(k: string) {
  const s = k.replace(/[_.-]+/g, " ").trim();
  return s.charAt(0).toUpperCase() + s.slice(1) + ".";
}

/** "Whose side" chip text. */
export function whoLabel(who: DiagnosisWho | null | undefined): string | null {
  if (who === "api_provider") return "The API provider's side";
  if (who === "your_settings") return "Your settings";
  if (who === "network") return "Network";
  if (who === "third_party") return "A third-party service (not yours)";
  return null;
}

/* ------------------------------------------------------------------ speed */

export type SpeedVerdict = "fast" | "ok" | "slow";

/** 312 → "0.3 s", 1500 → "1.5 s", 12000 → "12 s", 45 → "0.05 s". */
export function secondsText(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return "—";
  const s = ms / 1000;
  if (s < 0.1) return `${Math.max(0.01, Math.round(s * 100) / 100)} s`;
  if (s < 10) return `${Math.round(s * 10) / 10} s`;
  return `${Math.round(s)} s`;
}

/** Fast ≤ half the limit, OK ≤ limit, Slow above it. Limit defaults to 1 second. */
export function speedVerdict(ms: number | null | undefined, limitMs?: number | null): SpeedVerdict | null {
  if (ms == null) return null;
  const limit = limitMs && limitMs > 0 ? limitMs : 1000;
  if (ms <= limit / 2) return "fast";
  if (ms <= limit) return "ok";
  return "slow";
}

export const SPEED_WORD: Record<SpeedVerdict, string> = { fast: "fast", ok: "OK", slow: "slow" };

/** "answers in 0.3 s (fast)". */
export function speedSentence(ms: number | null | undefined, limitMs?: number | null): string | null {
  const v = speedVerdict(ms, limitMs);
  if (!v) return null;
  return `answers in ${secondsText(ms)} (${SPEED_WORD[v]})`;
}

/** "1 second", "2.5 seconds", "500 ms" style limit text for sentences. */
export function limitText(ms: number): string {
  if (ms < 1000) return `${(ms / 1000).toString()} seconds`.replace(/^0\./, "0.");
  const s = Math.round((ms / 1000) * 10) / 10;
  return s === 1 ? "1 second" : `${s} seconds`;
}

/* ------------------------------------------------------------------ uptime and durations */

/** 99.96 → "99.9%", 100 → "100%", 97.25 → "97.3%". Never rounds a non-perfect score up to 100. */
export function pctText(p: number | null | undefined): string {
  if (p == null) return "—";
  if (p >= 100) return "100%";
  const r = Math.round(p * 10) / 10;
  return `${r >= 100 ? 99.9 : r}%`;
}

export function uptimeSentence(p: number | null | undefined, period = "this week"): string {
  if (p == null) return `No checks ${period} yet`;
  return `Worked ${pctText(p)} of the time ${period}`;
}

/** 25 → "less than a minute", 840 → "14 minutes", 4500 → "1 hour 15 minutes", 200000 → "2 days 7 hours". */
export function durationWords(totalSeconds: number | null | undefined): string {
  if (totalSeconds == null) return "—";
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return "less than a minute";
  const m = Math.round(s / 60);
  if (m < 60) return plural(m, "minute");
  const h = Math.floor(m / 60);
  const rm = m % 60;
  if (h < 24) return rm ? `${plural(h, "hour")} ${plural(rm, "minute")}` : plural(h, "hour");
  const d = Math.floor(h / 24);
  const rh = h % 24;
  return rh ? `${plural(d, "day")} ${plural(rh, "hour")}` : plural(d, "day");
}

/** Compact version for chips: "25 min", "2 h 5 min", "3 days". */
export function durationShort(totalSeconds: number | null | undefined): string {
  if (totalSeconds == null) return "—";
  const s = Math.max(0, Math.round(totalSeconds));
  if (s < 60) return "under 1 min";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
  const d = Math.floor(h / 24);
  return d === 1 ? "1 day" : `${d} days`;
}

export function downtimeWords(seconds: number | null | undefined): string {
  if (seconds == null) return "";
  if (seconds <= 0) return "no downtime";
  return `down about ${durationWords(seconds)} in total`;
}

/* ------------------------------------------------------------------ relative times */

export function relTime(iso: string | null | undefined, now: number): string {
  if (!iso) return "never";
  const s = Math.round((now - new Date(iso).getTime()) / 1000);
  if (s < -30) return `in ${durationShort(-s)}`;
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  if (d === 1) return "yesterday";
  return `${d} days ago`;
}

function dayKey(d: Date, tz?: string) {
  return d.toLocaleDateString("en-CA", { timeZone: tz });
}

/** "10:42 today", "10:42 yesterday", "10:42 on 12 Dec". */
export function clockWords(iso: string, now: number, tz?: string): string {
  const d = new Date(iso);
  const time = d.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: tz });
  const today = dayKey(new Date(now), tz);
  const yesterday = dayKey(new Date(now - 86400000), tz);
  const k = dayKey(d, tz);
  if (k === today) return `${time} today`;
  if (k === yesterday) return `${time} yesterday`;
  return `${time} on ${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: tz })}`;
}

export function sinceWords(iso: string | null | undefined, now: number, tz?: string): string {
  if (!iso) return "";
  return `since ${clockWords(iso, now, tz)}`;
}

/** "every 5 minutes" / "every minute" / "every 1 hour". */
export function intervalWords(seconds: number): string {
  if (seconds < 60) return `every ${plural(seconds, "second")}`;
  if (seconds === 60) return "every minute";
  if (seconds < 3600) return `every ${plural(Math.round(seconds / 60), "minute")}`;
  return seconds === 3600 ? "every hour" : `every ${plural(Math.round(seconds / 3600), "hour")}`;
}

/* ------------------------------------------------------------------ field paths and values */

/** "$.data.items[0].id" → "data.items[0].id". */
export function fieldName(path: string | null | undefined): string {
  if (!path) return "the answer";
  const p = path.replace(/^\$\.?/, "");
  return p || "the answer";
}

const TYPE_WORD: Record<string, string> = {
  string: "text",
  integer: "a whole number",
  number: "a number",
  boolean: "true or false",
  array: "a list",
  object: "a group of fields",
  null: "empty",
  missing: "missing",
};

export function typeWord(t: string | null | undefined): string {
  if (!t) return "something else";
  return TYPE_WORD[t.trim().toLowerCase()] ?? t;
}

function valueText(v: unknown): string {
  if (typeof v === "string") return `"${v}"`;
  if (v === null) return "empty";
  if (Array.isArray(v)) return v.map(valueText).join(" and ");
  return String(v);
}

/* ------------------------------------------------------------------ what we check (sentences) */

export type CheckSentence = { id: string; text: string; field?: string; kind: "status" | "speed" | "format" | "shape" | "assertion" | "changes" };

/** One plain sentence describing an assertion (the rule, not its result). */
export function assertionSentence(a: Pick<Assertion, "source" | "path" | "operator" | "expected">): string {
  const f = a.source === "header" ? `header ${a.path}` : fieldName(a.path);
  const subj = `\`${f}\``;
  const e = a.expected;
  switch (a.operator) {
    case "exists":
      return a.source === "header" ? `Includes the ${subj}` : `Includes the field ${subj}`;
    case "not_exists":
      return `Doesn't include ${subj}`;
    case "type":
      return `${subj} is ${typeWord(String(e))}`;
    case "equals":
      return `${subj} is ${valueText(e)}`;
    case "not_equals":
      return `${subj} is not ${valueText(e)}`;
    case "contains":
      return `${subj} contains ${valueText(e)}`;
    case "not_contains":
      return `${subj} doesn't contain ${valueText(e)}`;
    case "matches":
      return `${subj} has the expected pattern`;
    case "is_email":
      return `${subj} is an email address`;
    case "is_uuid":
      return `${subj} is a valid ID`;
    case "is_url":
      return `${subj} is a web address`;
    case "not_empty":
      return `${subj} isn't empty`;
    case "gt":
      return `${subj} is more than ${valueText(e)}`;
    case "gte":
      return `${subj} is at least ${valueText(e)}`;
    case "lt":
      return `${subj} is less than ${valueText(e)}`;
    case "lte":
      return `${subj} is at most ${valueText(e)}`;
    case "between":
      return Array.isArray(e) ? `${subj} is between ${valueText(e[0])} and ${valueText(e[1])}` : `${subj} is in the expected range`;
    case "length_eq":
      return `${subj} has exactly ${valueText(e)} items`;
    case "length_gte":
      return `${subj} has at least ${valueText(e)} items`;
    case "length_lte":
      return `${subj} has at most ${valueText(e)} items`;
    default:
      return `${subj} passes the "${(a.operator || "check").replace(/_/g, " ")}" check`;
  }
}

type CheckableMonitor = {
  expected_statuses?: number[] | null;
  max_response_ms?: number | null;
  timeout_ms?: number | null;
  expected_content_type?: string | null;
  json_schema?: Record<string, unknown> | null;
  assertions?: Assertion[] | null;
  baseline_enabled?: boolean | null;
  baseline?: unknown;
  change_policy?: string | null;
};

/** Everything we check on every run, as sentences. */
export function checkSentences(m: CheckableMonitor): CheckSentence[] {
  const out: CheckSentence[] = [];
  const st = m.expected_statuses ?? [];
  out.push({
    id: "status",
    kind: "status",
    text: !st.length ? "Responds successfully" : st.length === 1 ? `Responds successfully (status ${st[0]})` : `Responds successfully (status ${st.slice(0, -1).join(", ")} or ${st[st.length - 1]})`,
  });
  if (m.max_response_ms) out.push({ id: "speed", kind: "speed", text: `Answers within ${limitText(m.max_response_ms)}` });
  else if (m.timeout_ms) out.push({ id: "speed", kind: "speed", text: `Answers before we give up waiting (${limitText(m.timeout_ms)})` });
  if (m.expected_content_type) {
    const ct = m.expected_content_type.toLowerCase();
    out.push({ id: "format", kind: "format", text: ct.includes("json") ? "Sends its answer as data (JSON)" : `Sends its answer as ${m.expected_content_type}` });
  }
  if (m.json_schema) {
    const req = Array.isArray((m.json_schema as { required?: unknown }).required) ? ((m.json_schema as { required: string[] }).required) : [];
    const shown = req.slice(0, 4).map((r) => `\`${r}\``);
    out.push({
      id: "shape",
      kind: "shape",
      text: shown.length ? `Includes the expected fields (${shown.join(", ")}${req.length > 4 ? ` and ${req.length - 4} more` : ""})` : "Has the expected layout of fields",
    });
  }
  (m.assertions ?? [])
    .filter((a) => a.enabled !== false)
    .forEach((a, i) => out.push({ id: `a:${a.id ?? i}`, kind: "assertion", field: a.path, text: assertionSentence(a) }));
  if (m.baseline_enabled && m.baseline) {
    out.push({
      id: "changes",
      kind: "changes",
      text: m.change_policy === "fail" ? "The response format stays the same (a change counts as a problem)" : "Warns us if the response format changes",
    });
  }
  return out;
}

export type CheckVerdict = "pass" | "fail" | "unknown";

type LastCheck = {
  outcome?: string | null;
  latency_ms?: number | null;
  failures?: Failure[] | null;
  change_severity?: string | null;
};

/** Pass/fail tick for one sentence, judged from the most recent check. */
export function verdictFor(s: CheckSentence, last: LastCheck | null | undefined, m: CheckableMonitor, assertion?: Assertion): CheckVerdict {
  if (!last) return "unknown";
  const fails = last.failures ?? [];
  if (fails.some((f) => f.rule === "request")) return s.kind === "status" ? "fail" : "unknown";
  switch (s.kind) {
    case "status":
      return fails.some((f) => f.rule === "status") ? "fail" : "pass";
    case "speed":
      if (last.latency_ms == null) return "unknown";
      return last.latency_ms > (m.max_response_ms ?? m.timeout_ms ?? Infinity) ? "fail" : "pass";
    case "format":
      return fails.some((f) => f.rule === "content_type") ? "fail" : "pass";
    case "shape":
      return fails.some((f) => f.rule === "schema" || f.rule === "json") ? "fail" : "pass";
    case "assertion":
      if (fails.some((f) => f.rule === "json")) return "fail";
      return fails.some((f) => f.rule === "assertion" && (f.path ?? "") === (assertion?.path ?? s.field ?? "") && (!assertion || !(f as { operator?: string }).operator || (f as { operator?: string }).operator === assertion.operator))
        ? "fail"
        : "pass";
    case "changes":
      return last.change_severity === "breaking" ? "fail" : "pass";
  }
}

/* ------------------------------------------------------------------ failures as sentences */

/** One failed rule as a plain sentence (without the ✗; the UI adds the icon). */
export function failureSentence(f: Failure): string {
  const msg = f.message ?? "";
  switch (f.rule) {
    case "request":
      return explainErrorType(f.kind).title;
    case "status": {
      const got = msg.match(/got\s+(\d{3})/i);
      const code = got ? Number(got[1]) : null;
      return code ? `Got status ${code}: ${lowerFirst(explainStatusCode(code))}` : "Didn't answer with a success status";
    }
    case "content_type": {
      const got = msg.match(/got\s+(.+)$/i)?.[1];
      return `Answered in the wrong format${got ? ` (${got.split(";")[0]})` : ""}`;
    }
    case "json":
      return /empty/i.test(msg) ? "The answer was empty, but data was expected" : "The answer was garbled: it wasn't valid data (JSON)";
    case "schema": {
      const path = fieldName(f.path);
      if (f.kind === "missing") return `The field \`${path}\` is missing`;
      if (f.kind === "type") {
        const m = msg.match(/expected\s+(.+?),\s*got\s+(\w+)/i);
        if (m) return `\`${path}\` should be ${typeWord(firstType(m[1]))} but was ${typeWord(m[2])}`;
        return `\`${path}\` has the wrong kind of value`;
      }
      if (f.kind === "unexpected") return `The answer has fields we didn't expect${path !== "the answer" ? ` in \`${path}\`` : ""}`;
      return `\`${path}\` isn't in the expected format`;
    }
    case "assertion":
      return assertionFailureSentence(f);
    default:
      return msg || "A check didn't pass";
  }
}

function firstType(s: string) {
  // "'integer'" or "['integer', 'null']" → "integer"
  const m = s.match(/[a-z]+/i);
  return m ? m[0] : s;
}

function lowerFirst(s: string) {
  return s.charAt(0).toLowerCase() + s.slice(1);
}

function assertionFailureSentence(f: Failure): string {
  const msg = f.message ?? "";
  const path = fieldName(f.path);
  const subj = `\`${path}\``;
  let m: RegExpMatchArray | null;
  if (/^Missing field/i.test(msg)) return `The field ${subj} is missing`;
  if (/^Field should not exist/i.test(msg)) return `${subj} shouldn't be there, but it is`;
  if ((m = msg.match(/should be (\w+), got (\w+)/i))) return `${subj} should be ${typeWord(m[1])} but was ${typeWord(m[2])}`;
  if ((m = msg.match(/should equal (.+), got (.+)$/i))) return `${subj} should be ${m[1]} but was ${m[2]}`;
  if ((m = msg.match(/should not equal (.+)$/i))) return `${subj} shouldn't be ${m[1]}`;
  if ((m = msg.match(/should contain (.+)$/i))) return `${subj} should contain ${m[1]}`;
  if ((m = msg.match(/should not contain (.+)$/i))) return `${subj} shouldn't contain ${m[1]}`;
  if (/does not match/i.test(msg)) return `${subj} doesn't have the expected pattern`;
  if (/is not a valid email/i.test(msg)) return `${subj} isn't an email address`;
  if (/is not a valid UUID/i.test(msg)) return `${subj} isn't a valid ID`;
  if (/is not a valid URL/i.test(msg)) return `${subj} isn't a web address`;
  if (/is empty/i.test(msg)) return `${subj} is empty`;
  if ((m = msg.match(/is not a number \(got (\w+)\)/i))) return `${subj} should be a number but was ${typeWord(m[1])}`;
  if ((m = msg.match(/=\s*(\S+) is outside (\S+)–(\S+)/))) return `${subj} should be between ${m[2]} and ${m[3]} but was ${m[1]}`;
  if ((m = msg.match(/=\s*(\S+), expected (>|≥|<|≤) (\S+)/))) {
    const w = { ">": "more than", "≥": "at least", "<": "less than", "≤": "at most" }[m[2]];
    return `${subj} should be ${w} ${m[3]} but was ${m[1]}`;
  }
  if (/has no length/i.test(msg)) return `${subj} should be a list or text`;
  return msg ? msg.replace(/^\$\.?/, "") : `${subj} didn't pass its check`;
}

/* ------------------------------------------------------------------ breaking changes */

export function changeSentence(c: Pick<Change, "kind" | "path"> & { message?: string; from?: unknown; to?: unknown }): string {
  const f = `\`${fieldName(c.path)}\``;
  if (c.kind === "removed") return `The response format changed: field ${f} was removed`;
  if (c.kind === "added") return `The response format changed: a new field ${f} appeared`;
  if (c.kind === "type_changed") {
    if (c.from != null && c.to != null) return `The response format changed: ${f} went from ${typeWord(String(c.from))} to ${typeWord(String(c.to))}`;
    return `The response format changed: ${f} now holds a different kind of value`;
  }
  return `The response format changed at ${f}`;
}

/* ------------------------------------------------------------------ the reason for a problem */

export type ProblemReason = {
  headline: string;
  explanation?: string;
  who: DiagnosisWho | null;
  suggestions: string[];
  /** True when the text came from the backend diagnosis rather than our own translation. */
  fromDiagnosis: boolean;
};

const SUGGEST: Record<string, string[]> = {
  dns_error: ["Check the web address for typos.", "Ask the API provider whether their domain or DNS settings changed."],
  connect_timeout: ["Ask the API provider whether their server is up.", "If it's behind a firewall, make sure our checks are allowed in."],
  timeout: ["Ask the API provider whether they're having a slowdown.", "If it's normally slow, raise the time limit in Edit checks."],
  connection_error: ["Ask the API provider whether their server is running.", "Check the address and port are right."],
  tls_error: ["Ask the API provider to renew or fix their security certificate.", "Check the address uses the right domain."],
  blocked_destination: ["Use the API's public web address instead."],
  setup_failed: ["Check the login details in Edit checks.", "Ask the API provider whether the sign-in step changed."],
  "401": ["Check the API key or login is still valid.", "Update the key in Edit checks if it was changed."],
  "403": ["Check the API key has permission for this endpoint.", "Ask the API provider whether access rules changed."],
  "404": ["Check the web address is still right.", "Ask the API provider whether the endpoint moved."],
  "429": ["Check less often, or ask the provider to raise the limit.", "Make sure other tools aren't using the same key heavily."],
  "5xx": ["Ask the API provider whether they're having an outage.", "We'll keep checking and tell you when it recovers."],
  validation_failed: ["Ask the API provider whether the data format changed.", "If the change is expected, update the checks in Edit checks."],
  breaking_change: ["Ask the API provider about the change.", "If it's expected, accept the new format in the technical details."],
  degraded: ["Ask the API provider whether they're under heavy load.", "If it's normally this slow, raise the speed limit in Edit checks."],
};

type ReasonInput = {
  diagnosis?: Diagnosis | null;
  error_type?: string | null;
  status_code?: number | null;
  failures?: Failure[] | null;
  outcome?: string | null;
  latency_ms?: number | null;
  latency_limit_ms?: number | null;
  /** Free-text last error (e.g. monitor.last_error), used only as a last resort. */
  message?: string | null;
  cause?: string | null;
};

/** The single best plain-English reason for a failed or slow check. Backend diagnosis wins. */
export function problemReason(x: ReasonInput): ProblemReason {
  const d = x.diagnosis;
  if (d && d.headline) {
    return {
      headline: d.headline,
      explanation: d.explanation,
      who: d.who && d.who !== "unknown" ? d.who : null,
      suggestions: (d.suggestions ?? []).filter(Boolean),
      fromDiagnosis: true,
    };
  }
  const fails = x.failures ?? [];
  const errType = x.error_type ?? fails.find((f) => f.rule === "request")?.kind ?? null;
  if (errType) {
    const r = explainErrorType(errType);
    return { headline: r.title, explanation: r.detail, who: r.who, suggestions: SUGGEST[errType] ?? [], fromDiagnosis: false };
  }
  const statusFail = fails.find((f) => f.rule === "status");
  const code = x.status_code ?? (statusFail ? Number(statusFail.message?.match(/got\s+(\d{3})/i)?.[1]) || null : null);
  if (statusFail || (code != null && code >= 400)) {
    const key = code == null ? "5xx" : code >= 500 ? "5xx" : String(code);
    return {
      headline: code ? `${explainStatusCode(code)} (status ${code})` : "The API answered with an error",
      explanation: code && code >= 500 ? "The problem is on the API's side, not in your setup." : undefined,
      who: code == null || code >= 500 ? "api_provider" : code === 401 || code === 403 || code === 404 ? "your_settings" : "api_provider",
      suggestions: SUGGEST[key] ?? SUGGEST["5xx"],
      fromDiagnosis: false,
    };
  }
  const contentFails = fails.filter((f) => f.rule !== "status");
  if (contentFails.length) {
    const first = failureSentence(contentFails[0]);
    return {
      headline: `The answer wasn't what we expected: ${lowerFirst(first)}`,
      explanation: contentFails.length > 1 ? `${plural(contentFails.length - 1, "other check")} also failed.` : undefined,
      who: "api_provider",
      suggestions: SUGGEST.validation_failed,
      fromDiagnosis: false,
    };
  }
  if (x.cause === "breaking_change") {
    const r = explainErrorType("breaking_change");
    return { headline: r.title, explanation: r.detail, who: r.who, suggestions: SUGGEST.breaking_change, fromDiagnosis: false };
  }
  if (x.outcome === "degraded" || x.cause === "degraded") {
    const limit = x.latency_limit_ms;
    return {
      headline: x.latency_ms != null ? `Slow: took ${secondsText(x.latency_ms)}${limit ? ` (limit ${secondsText(limit)})` : ""}` : "The API is slower than its limit",
      explanation: "It still answers, just more slowly than it should.",
      who: "api_provider",
      suggestions: SUGGEST.degraded,
      fromDiagnosis: false,
    };
  }
  if (x.cause) {
    const r = explainErrorType(x.cause);
    return { headline: r.title, explanation: r.detail, who: r.who, suggestions: SUGGEST[x.cause] ?? [], fromDiagnosis: false };
  }
  if (x.message) {
    const slow = x.message.match(/Slow response: (\d+) ms \(threshold (\d+) ms\)/);
    if (slow) return problemReason({ outcome: "degraded", latency_ms: Number(slow[1]), latency_limit_ms: Number(slow[2]) });
    const got = x.message.match(/got (\d{3})/);
    if (got) return problemReason({ status_code: Number(got[1]) });
    const known: [RegExp, string][] = [
      [/could not resolve|name or service not known|nodename nor servname|getaddrinfo/i, "dns_error"],
      [/timed out while connecting/i, "connect_timeout"],
      [/did not respond before the timeout|timed? ?out/i, "timeout"],
      [/TLS|SSL|certificate/i, "tls_error"],
      [/refused|could not connect/i, "connection_error"],
      [/not valid JSON/i, "invalid_json"],
      [/private|internal network|blocked/i, "blocked_destination"],
    ];
    const hit = known.find(([re]) => re.test(x.message ?? ""));
    if (hit) return problemReason({ error_type: hit[1] });
    return { headline: x.message, who: null, suggestions: [], fromDiagnosis: false };
  }
  return { headline: "The last check didn't pass", who: null, suggestions: [], fromDiagnosis: false };
}

/** Short reason for brackets in a sentence: "the server wasn't responding". */
export function shortReason(r: ProblemReason): string {
  return lowerFirst(r.headline.replace(/\.$/, ""));
}

/* ------------------------------------------------------------------ incidents as stories */

type StoryIncident = {
  monitor_name?: string | null;
  title?: string;
  status: string;
  cause?: string | null;
  started_at: string;
  resolved_at?: string | null;
  duration_seconds?: number | null;
  last_failure_reason?: string | null;
  failed_rules?: Failure[] | null;
  root_cause?: Diagnosis | null;
  latest_cause?: Diagnosis | null;
};

export function isOngoing(status: string) {
  return status === "open" || status === "acknowledged" || status === "investigating";
}

/** "We emailed you and Priya." / "We emailed ops@acme.com." / "" */
export function alertedSentence(names: string[]): string {
  const n = names.filter(Boolean);
  if (!n.length) return "";
  const list = n.length === 1 ? n[0] : n.length === 2 ? `${n[0]} and ${n[1]}` : `${n.slice(0, -1).join(", ")} and ${n[n.length - 1]}`;
  return `We emailed ${list}.`;
}

export function incidentReason(i: StoryIncident): ProblemReason {
  return problemReason({
    diagnosis: i.latest_cause ?? i.root_cause,
    error_type: i.failed_rules?.find((f) => f.rule === "request")?.kind ?? null,
    failures: i.failed_rules,
    cause: i.cause,
    outcome: i.cause === "degraded" ? "degraded" : "down",
    message: i.last_failure_reason,
  });
}

/**
 * "Booking API stopped working at 10:42 today (the server wasn't responding). It's been down for 25 min. We emailed you and Priya."
 */
export function incidentStory(i: StoryIncident, opts: { now: number; tz?: string; alerted?: string[]; withReason?: boolean }): { headline: string; sentence: string } {
  const name = i.monitor_name || (i.title ?? "This API").replace(/ is (down|degraded)$/, "");
  const slow = i.cause === "degraded";
  const verb = slow ? "got slow" : "stopped working";
  const reason = shortReason(incidentReason(i));
  const at = clockWords(i.started_at, opts.now, opts.tz);
  const ongoing = isOngoing(i.status);
  const parts: string[] = [];
  parts.push(opts.withReason === false ? `${name} ${verb} at ${at}.` : `${name} ${verb} at ${at} (${reason}).`);
  if (ongoing) {
    const secs = (opts.now - new Date(i.started_at).getTime()) / 1000;
    parts.push(slow ? `It's been slow for ${durationShort(secs)}.` : `It's been down for ${durationShort(secs)}.`);
  } else {
    parts.push(`It recovered after ${durationShort(i.duration_seconds)}.`);
  }
  const alerted = alertedSentence(opts.alerted ?? []);
  if (alerted) parts.push(alerted);
  const headline = ongoing ? `${name} ${slow ? "is slow" : "is not working"}` : `${name} ${slow ? "was slow" : "was down"} for ${durationShort(i.duration_seconds)}`;
  return { headline, sentence: parts.join(" ") };
}

/** One line for "What happened recently". */
export function incidentEventLine(i: StoryIncident): { text: string; at: string; tone: PlainTone } {
  const name = i.monitor_name || (i.title ?? "An API").replace(/ is (down|degraded)$/, "");
  const slow = i.cause === "degraded";
  if (!isOngoing(i.status) && i.resolved_at) {
    return { text: `${name} ${slow ? "is back to normal speed" : "recovered"} after ${durationShort(i.duration_seconds)}`, at: i.resolved_at, tone: "ok" };
  }
  return { text: `${name} ${slow ? "got slow" : "stopped working"} (${shortReason(incidentReason(i))})`, at: i.started_at, tone: slow ? "warn" : "bad" };
}

/* ------------------------------------------------------------------ headline for a group */

export type GroupCounts = { working: number; slow: number; down: number; setup: number; paused: number; pending: number };

export function countStatuses(items: StatusLike[]): GroupCounts {
  const c: GroupCounts = { working: 0, slow: 0, down: 0, setup: 0, paused: 0, pending: 0 };
  for (const m of items) c[statusKeyOf(m)] += 1;
  return c;
}

/** Big banner text: "All 23 APIs are working" / "2 APIs need attention" / "No APIs yet". */
export function groupHeadline(c: GroupCounts): { tone: PlainTone; title: string; key: PlainStatusKey | "empty" } {
  const total = c.working + c.slow + c.down + c.setup + c.paused + c.pending;
  if (total === 0) return { tone: "muted", title: "No APIs yet", key: "empty" };
  const attention = c.down + c.slow + c.setup;
  if (attention > 0) {
    return { tone: c.down ? "bad" : "warn", title: `${attention} ${apisWord(attention)} need${attention === 1 ? "s" : ""} attention`, key: c.down ? "down" : c.slow ? "slow" : "setup" };
  }
  const checked = c.working;
  if (checked === 0) {
    if (c.pending) return { tone: "muted", title: `${plural(c.pending, "API")} waiting for the first check`, key: "pending" };
    return { tone: "muted", title: c.paused === 1 ? "Your API is paused" : `All ${c.paused} APIs are paused`, key: "paused" };
  }
  return { tone: "ok", title: checked === 1 ? "Your API is working" : checked === 2 ? "Both APIs are working" : `All ${checked} APIs are working`, key: "working" };
}

/** "4 of 5 APIs working". */
export function workingOf(c: GroupCounts): string {
  const active = c.working + c.slow + c.down + c.setup + c.pending;
  if (active === 0) return c.paused ? `${plural(c.paused, "API")} paused` : "No APIs yet";
  return `${c.working} of ${active} ${apisWord(active)} working`;
}

/** "All 5 APIs are working." / "1 of 5 APIs is not working." */
export function groupSentence(c: GroupCounts): string {
  const active = c.working + c.slow + c.down + c.setup + c.pending;
  if (active === 0) return c.paused ? `All ${plural(c.paused, "API")} are paused.` : "No APIs yet.";
  const bits: string[] = [];
  if (c.down) bits.push(`${c.down} ${c.down === 1 ? "is" : "are"} not working`);
  if (c.slow) bits.push(`${c.slow} ${c.slow === 1 ? "is" : "are"} slow`);
  if (c.setup) bits.push(`${c.setup} ${c.setup === 1 ? "needs" : "need"} setup`);
  if (!bits.length) return active === 1 ? "The API is working." : `All ${active} APIs are working.`;
  return `${c.working} of ${active} ${apisWord(active)} working; ${bits.join(", ")}.`;
}

/* ------------------------------------------------------------------ jargon */

/** One-line explanations for the few technical words that still appear in Simple mode. */
export const JARGON: Record<string, string> = {
  API: "A way for apps to talk to each other. We send it a request and check the answer.",
  endpoint: "One specific address of an API, like a single page of a website.",
  uptime: "The share of checks where the API worked.",
  JSON: "The common data format most APIs answer in.",
  "status code": "A 3-digit number every web answer starts with. 200 means OK; 4xx and 5xx mean something went wrong.",
  "response format": "The layout of fields in the API's answer. Apps break if fields disappear or change type.",
  "API key": "A secret password that lets an app use an API.",
};
