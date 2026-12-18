"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CheckCircle2, ChevronDown, FileUp, Loader2, Play, XCircle } from "lucide-react";
import { api, ApiError, useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { explainStatusCode, intervalWords, limitText, problemReason, secondsText, speedVerdict, SPEED_WORD } from "@/lib/plain";
import type { Client, Diagnosis, MonitorSummary, Subscription } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { FormError, UpgradeNotice } from "@/components/app/ui";
import { browserTimezone, INTERVAL_OPTIONS, type TestResult } from "@/components/app/monitoring/common";
import { ReasonBlock, Rich, SimplePage, SoftCard, Term } from "./kit";
import { ensureHome, recipientsFor, suggestName, useAlertChannels } from "./data";

const HELP = [
  { q: "What link do I paste?", a: "The web address of the API, usually given by a developer or in the API's documentation. It often looks like https://api.example.com/v1/orders." },
  { q: "What happens when I paste it?", a: "We call it once, right away, and tell you in plain words whether it works. Nothing is saved until you click “Start checking”." },
  { q: "What are the suggested checks?", a: "Rules every check must pass, based on what the API just answered: that it responds successfully, fast enough, and includes its main fields. Untick any you don't want." },
  { q: "It needs a key or password.", a: "Open “More options” and fill in “Sign-in details”. We store it encrypted and never show it again." },
  { q: "I have lots of APIs.", a: "Use “Import instead” to bring them all from a Postman collection, a Swagger/OpenAPI file or a spreadsheet." },
];

type AuthType = "none" | "bearer" | "api_key" | "basic";
type Suggestion = { id: string; text: string; on: boolean; payload: { kind: "status"; codes: number[] } | { kind: "speed"; ms: number } | { kind: "field"; path: string } };

function isUrl(s: string) {
  try {
    const u = new URL(s.trim());
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
}

function suggestionsFrom(t: TestResult): Suggestion[] {
  const r = t.response;
  const out: Suggestion[] = [];
  if (r.status_code != null && r.status_code < 400) {
    out.push({ id: "status", text: `Responds successfully (status ${r.status_code})`, on: true, payload: { kind: "status", codes: [r.status_code] } });
  } else {
    out.push({ id: "status", text: "Responds successfully (any 2xx status)", on: true, payload: { kind: "status", codes: [] } });
  }
  const lat = r.latency_ms ?? 300;
  const limit = Math.min(10000, Math.max(1000, Math.ceil((lat * 3) / 500) * 500));
  out.push({ id: "speed", text: `Answers within ${limitText(limit)}`, on: true, payload: { kind: "speed", ms: limit } });
  if (r.body) {
    try {
      const doc = JSON.parse(r.body);
      const obj = Array.isArray(doc) ? null : doc && typeof doc === "object" ? (doc as Record<string, unknown>) : null;
      if (obj) {
        const keys = Object.keys(obj);
        const pref = ["id", "name", "email", "status", "data", "items", "results"].filter((k) => keys.includes(k));
        const pick = [...pref, ...keys.filter((k) => !pref.includes(k))].slice(0, 3);
        for (const k of pick) out.push({ id: `f:${k}`, text: `Includes the field \`${k}\``, on: true, payload: { kind: "field", path: k } });
      }
    } catch {
      /* not JSON: no field checks */
    }
  }
  return out;
}

export function SimpleAddApi({ initialClientId }: { initialClientId?: string }) {
  const { user, can } = useSession();
  const router = useRouter();
  const toast = useToast();
  const reduce = useReducedMotion();
  const inputId = useId();
  const [url, setUrl] = useState("");
  const [tested, setTested] = useState<{ url: string; res: TestResult } | null>(null);
  const [testing, setTesting] = useState(false);
  const [testErr, setTestErr] = useState<unknown>(null);
  const [checks, setChecks] = useState<Suggestion[]>([]);
  const [more, setMore] = useState(false);
  const [name, setName] = useState("");
  const [clientId, setClientId] = useState(() => initialClientId ?? (typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("client_id") ?? "" : ""));
  const [every, setEvery] = useState(300);
  const [auth, setAuth] = useState<{ type: AuthType; token: string; header_name: string; api_key: string; username: string; password: string }>({ type: "none", token: "", header_name: "X-API-Key", api_key: "", username: "", password: "" });
  const [saving, setSaving] = useState(false);
  const [saveErr, setSaveErr] = useState<unknown>(null);

  const clients = useApi<Client[]>("/clients", { page_size: 200, status: "active" });
  const sub = useApi<Subscription>("/billing/subscription");
  const channels = useAlertChannels();
  const minInterval = sub.data?.limits?.min_interval_seconds ?? 60;
  const intervals = INTERVAL_OPTIONS.filter((s) => s >= minInterval);
  const effInterval = Math.max(every, minInterval);
  const alertTo = recipientsFor(channels.data, clientId || null, user.email);

  const authBody = useMemo(() => {
    if (auth.type === "bearer") return { type: "bearer", token: auth.token };
    if (auth.type === "api_key") return { type: "api_key", header_name: auth.header_name || "X-API-Key", api_key: auth.api_key };
    if (auth.type === "basic") return { type: "basic", username: auth.username, password: auth.password };
    return { type: "none" };
  }, [auth]);

  async function runTest(force = false) {
    const u = url.trim();
    if (!isUrl(u)) {
      if (u) setTestErr(new Error("That doesn't look like a web address. It should start with https:// or http://"));
      return;
    }
    if (!force && tested?.url === u) return;
    setTesting(true);
    setTestErr(null);
    try {
      const r = (await api<TestResult>("/monitors/test", { body: { url: u, method: "GET", timeout_ms: 10000, auth: authBody } })).data;
      setTested({ url: u, res: r });
      setChecks(suggestionsFrom(r));
      if (!name.trim() || name === suggestName(tested?.url ?? "")) setName(suggestName(u));
    } catch (e) {
      setTestErr(e);
      setTested(null);
    } finally {
      setTesting(false);
    }
  }

  async function save() {
    if (!tested) return;
    setSaving(true);
    setSaveErr(null);
    try {
      const { project } = await ensureHome(clientId || null, user.timezone || browserTimezone());
      const on = checks.filter((c) => c.on);
      const status = on.find((c) => c.payload.kind === "status")?.payload;
      const speed = on.find((c) => c.payload.kind === "speed")?.payload;
      const fields = on.filter((c) => c.payload.kind === "field").map((c) => (c.payload as { path: string }).path);
      const m = (
        await api<MonitorSummary>("/monitors", {
          body: {
            name: name.trim() || suggestName(tested.url),
            project_id: project.id,
            url: tested.url,
            method: "GET",
            interval_seconds: effInterval,
            auth: authBody,
            expected_statuses: status && status.kind === "status" ? status.codes : [],
            max_response_ms: speed && speed.kind === "speed" ? speed.ms : null,
            assertions: fields.map((p) => ({ source: "body", path: p, operator: "exists", expected: null, enabled: true })),
          },
        })
      ).data;
      await api(`/monitors/${m.id}/run-now`, { method: "POST" }).catch(() => {});
      toast({ kind: "success", title: `We're now checking ${m.name}`, description: `${intervalWords(effInterval).replace(/^./, (c) => c.toUpperCase())}. We'll email you if it breaks.` });
      router.push("/app/overview");
    } catch (e) {
      setSaveErr(e);
    } finally {
      setSaving(false);
    }
  }

  if (!can("manage")) {
    return (
      <SimplePage title="Add an API" intro="Only company admins can add APIs." back={{ href: "/app/monitors", label: "All APIs" }}>
        <SoftCard className="text-[15px]">Ask an admin to add it, or to change your role.</SoftCard>
      </SimplePage>
    );
  }

  const res = tested?.res;
  const works = res && res.outcome !== "down";
  const reason = res && res.outcome === "down"
    ? problemReason({
        diagnosis: (res as TestResult & { diagnosis?: Diagnosis }).diagnosis,
        error_type: res.response.error_type,
        status_code: res.response.status_code,
        failures: res.failures,
        outcome: res.outcome,
        latency_ms: res.response.latency_ms,
      })
    : null;
  const v = res ? speedVerdict(res.response.latency_ms) : null;

  return (
    <SimplePage
      title="Add an API"
      intro="Paste the API's web address. We'll test it right away and set up sensible checks for you."
      help={HELP}
      back={{ href: "/app/monitors", label: "All APIs" }}
    >
      <div className="mx-auto max-w-[760px]">
        <SoftCard className="p-6 sm:p-7">
          <label htmlFor={inputId} className="text-[17px] font-semibold text-ink">
            Paste your API link
          </label>
          <form
            className="mt-3 flex flex-col gap-2 sm:flex-row"
            onSubmit={(e) => {
              e.preventDefault();
              runTest(true);
            }}
          >
            <input
              id={inputId}
              type="url"
              inputMode="url"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              onBlur={() => runTest()}
              onPaste={(e) => {
                const t = e.clipboardData.getData("text").trim();
                if (isUrl(t)) {
                  e.preventDefault();
                  setUrl(t);
                  setTimeout(() => document.getElementById(inputId)?.blur(), 0);
                }
              }}
              placeholder="https://api.example.com/v1/orders"
              className="h-12 min-w-0 flex-1 rounded-[10px] border border-line-strong bg-surface px-4 font-mono text-[15px] outline-none transition-shadow focus:border-accent focus:shadow-[0_0_0_4px_rgb(56_89_214/0.12)]"
              aria-describedby={`${inputId}-hint`}
            />
            <Button type="submit" size="lg" variant="secondary" loading={testing} className="h-12">
              {!testing && <Play className="size-4" />} Test it
            </Button>
          </form>
          <p id={`${inputId}-hint`} className="mt-2 text-[13.5px] text-muted">
            We call it once now, like a customer would. Nothing is saved yet.
          </p>

          <div aria-live="polite">
            {testing && (
              <p className="mt-5 flex items-center gap-2 text-[15px] text-muted">
                <Loader2 className="size-4 animate-spin" aria-hidden /> Testing {url.trim()}…
              </p>
            )}
            {testErr != null && !testing && (
              <div className="mt-4">
                <FormError error={testErr} />
              </div>
            )}
            <AnimatePresence mode="wait">
              {res && !testing && (
                <motion.div
                  key={tested?.url}
                  initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  className={cn("mt-5 rounded-[12px] border p-4", works ? "border-ok/25 bg-ok-soft" : "border-bad/25 bg-bad-soft")}
                >
                  {works ? (
                    <p className="flex items-start gap-2 text-[16px] font-semibold text-ink">
                      <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-ok" aria-hidden />
                      <span>
                        It works: answered in {secondsText(res.response.latency_ms)}
                        {v ? ` (${SPEED_WORD[v]})` : ""} with status {res.response.status_code}{" "}
                        <Term tip="A 3-digit code every web answer starts with. 200 means OK." />
                        <span className="block text-[14px] font-normal text-muted">{explainStatusCode(res.response.status_code)}.</span>
                      </span>
                    </p>
                  ) : (
                    <div className="flex items-start gap-2">
                      <XCircle className="mt-1 size-5 shrink-0 text-bad" aria-hidden />
                      {reason && (
                        <ReasonBlock
                          reason={{ ...reason, headline: `It doesn't work yet: ${reason.headline.charAt(0).toLowerCase()}${reason.headline.slice(1)}` }}
                          evidence={{ status_code: res.response.status_code, response_headers: res.response.headers, body_excerpt: res.response.body }}
                        />
                      )}
                    </div>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {res && !testing && (
            <div className="mt-6">
              <p className="text-[15px] font-semibold text-ink">Every check, we&apos;ll make sure it:</p>
              <ul className="mt-2 flex flex-col gap-1.5">
                {checks.map((c) => (
                  <li key={c.id}>
                    <label className="flex cursor-pointer items-center gap-3 rounded-[8px] px-2 py-1.5 text-[15px] hover:bg-bg">
                      <input type="checkbox" checked={c.on} onChange={(e) => setChecks((cs) => cs.map((x) => (x.id === c.id ? { ...x, on: e.target.checked } : x)))} className="size-4 accent-[#3859d6]" />
                      <Rich text={c.text} />
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-6 border-t border-line pt-4">
            <button type="button" onClick={() => setMore((m) => !m)} aria-expanded={more} className="inline-flex items-center gap-1.5 text-[15px] font-medium text-ink hover:text-accent">
              <ChevronDown className={cn("size-4 transition-transform", more && "rotate-180")} aria-hidden /> More options
              <span className="text-[13.5px] font-normal text-muted">(name, client, how often, alerts, sign-in)</span>
            </button>
            {more && (
              <div className="mt-4 grid gap-4 sm:grid-cols-2">
                <Fld label="Name" hint="What you'll see in lists and emails.">
                  {(id) => <input id={id} value={name} onChange={(e) => setName(e.target.value)} placeholder={tested ? suggestName(tested.url) : "Orders API"} className={inputCls} />}
                </Fld>
                <Fld label="Which client is it for?" hint="Leave as “My APIs” if it's your own.">
                  {(id) => (
                    <select id={id} value={clientId} onChange={(e) => setClientId(e.target.value)} className={inputCls}>
                      <option value="">My APIs</option>
                      {(clients.data ?? []).filter((c) => c.name.toLowerCase() !== "my apis").map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  )}
                </Fld>
                <Fld label="How often should we check?" hint={minInterval > 60 ? `Your plan allows every ${minInterval / 60} minutes or slower.` : undefined}>
                  {(id) => (
                    <select id={id} value={effInterval} onChange={(e) => setEvery(Number(e.target.value))} className={inputCls}>
                      {intervals.map((s) => (
                        <option key={s} value={s}>
                          {intervalWords(s).replace(/^./, (c) => c.toUpperCase())}
                        </option>
                      ))}
                    </select>
                  )}
                </Fld>
                <Fld label="Who do we alert?">
                  {() => (
                    <p className="flex min-h-10 items-center text-[14.5px] text-ink">
                      {alertTo.length ? `We'll email ${alertTo.join(", ")}.` : "No one yet."}{" "}
                      <Link href="/app/integrations" className="ml-1 text-[13.5px] font-medium text-accent hover:underline">
                        Change
                      </Link>
                    </p>
                  )}
                </Fld>
                <div className="sm:col-span-2">
                  <Fld label="Sign-in details" hint="Only if the API needs a key or password. We store it encrypted.">
                    {(id) => (
                      <div className="grid gap-2 sm:grid-cols-[200px_1fr]">
                        <select id={id} value={auth.type} onChange={(e) => setAuth((a) => ({ ...a, type: e.target.value as AuthType }))} className={inputCls}>
                          <option value="none">No sign-in needed</option>
                          <option value="api_key">API key</option>
                          <option value="bearer">Access token (Bearer)</option>
                          <option value="basic">Username and password</option>
                        </select>
                        {auth.type === "api_key" && (
                          <div className="grid gap-2 sm:grid-cols-[150px_1fr]">
                            <input aria-label="Header name" value={auth.header_name} onChange={(e) => setAuth((a) => ({ ...a, header_name: e.target.value }))} className={inputCls} />
                            <input aria-label="API key" type="password" value={auth.api_key} onChange={(e) => setAuth((a) => ({ ...a, api_key: e.target.value }))} placeholder="Paste the key" className={inputCls} />
                          </div>
                        )}
                        {auth.type === "bearer" && <input aria-label="Access token" type="password" value={auth.token} onChange={(e) => setAuth((a) => ({ ...a, token: e.target.value }))} placeholder="Paste the token" className={inputCls} />}
                        {auth.type === "basic" && (
                          <div className="grid gap-2 sm:grid-cols-2">
                            <input aria-label="Username" value={auth.username} onChange={(e) => setAuth((a) => ({ ...a, username: e.target.value }))} placeholder="Username" className={inputCls} />
                            <input aria-label="Password" type="password" value={auth.password} onChange={(e) => setAuth((a) => ({ ...a, password: e.target.value }))} placeholder="Password" className={inputCls} />
                          </div>
                        )}
                      </div>
                    )}
                  </Fld>
                  {auth.type !== "none" && tested && (
                    <button type="button" onClick={() => runTest(true)} className="mt-2 text-[13.5px] font-medium text-accent hover:underline">
                      Test again with these sign-in details
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>

          {saveErr != null && (
            <div className="mt-4">{saveErr instanceof ApiError && saveErr.status === 402 ? <UpgradeNotice error={saveErr} /> : <FormError error={saveErr} />}</div>
          )}

          <div className="mt-6 flex flex-col items-stretch gap-3 sm:flex-row sm:items-center sm:justify-between">
            <Link href="/app/monitors/import" className="inline-flex items-center gap-1.5 text-[14.5px] font-medium text-accent hover:underline">
              <FileUp className="size-4" aria-hidden /> Have a Postman/Swagger file? Import instead
            </Link>
            <Button size="lg" onClick={save} loading={saving} disabled={!tested || testing}>
              Start checking {intervalWords(effInterval)}
            </Button>
          </div>
          {!tested && <p className="mt-2 text-right text-[13px] text-muted">Paste a link and test it first.</p>}
          {tested && !works && <p className="mt-2 text-right text-[13px] text-muted">You can still start checking: we&apos;ll tell you as soon as it works.</p>}
        </SoftCard>
      </div>
    </SimplePage>
  );
}

const inputCls = "h-10 w-full rounded-[9px] border border-line-strong bg-surface px-3 text-[14.5px] outline-none focus:border-accent";

function Fld({ label, hint, children }: { label: string; hint?: string; children: (id: string) => React.ReactNode }) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-1 block text-[14px] font-medium text-ink">
        {label}
      </label>
      {children(id)}
      {hint && <p className="mt-1 text-[12.5px] text-muted">{hint}</p>}
    </div>
  );
}
