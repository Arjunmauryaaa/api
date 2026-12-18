"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Bell, CheckCircle2, Loader2, XCircle } from "lucide-react";

/** Re-fetch the server-rendered status page every N seconds (only while the tab is visible). */
export function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}

async function post(path: string, body: unknown) {
  const res = await fetch(`/api/v1${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const json = (await res.json().catch(() => null)) as { message?: string; data?: { name?: string; slug?: string | null }; error?: { message?: string } } | null;
  if (!res.ok) throw new Error(json?.error?.message ?? `Something went wrong (HTTP ${res.status}).`);
  return json;
}

export function SubscribeForm({ slug, brand }: { slug: string; brand: string }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [state, setState] = useState<{ kind: "idle" | "busy" | "done" | "error"; msg?: string }>({ kind: "idle" });
  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="inline-flex h-9 items-center gap-2 rounded-[9px] px-3.5 text-[13.5px] font-semibold text-white shadow-sm"
        style={{ background: brand }}
      >
        <Bell className="size-4" aria-hidden /> Get updates
      </button>
      {open && (
        <div className="absolute right-0 top-11 z-20 w-[min(340px,calc(100vw-40px))] rounded-[12px] border border-line bg-surface p-4 shadow-[0_12px_32px_-12px_rgb(23_26_34/0.35)]">
          {state.kind === "done" ? (
            <p className="flex items-start gap-2 text-[14px] text-ink">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden /> {state.msg}
            </p>
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!/^\S+@\S+\.\S+$/.test(email)) return setState({ kind: "error", msg: "Enter a valid email address." });
                setState({ kind: "busy" });
                try {
                  const r = await post(`/public/status-pages/${slug}/subscribe`, { email });
                  setState({ kind: "done", msg: r?.message ?? "Check your inbox to confirm." });
                } catch (err) {
                  setState({ kind: "error", msg: (err as Error).message });
                }
              }}
            >
              <label htmlFor="sub-email" className="text-[13.5px] font-medium text-ink">
                Email me when there&apos;s a problem
              </label>
              <p className="mb-2.5 mt-0.5 text-[12.5px] text-muted">We&apos;ll send a confirmation link first. Unsubscribe any time.</p>
              <div className="flex gap-2">
                <input
                  id="sub-email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  className="h-9 min-w-0 flex-1 rounded-[8px] border border-line px-3 text-[14px] outline-none focus:border-accent"
                />
                <button type="submit" disabled={state.kind === "busy"} className="h-9 rounded-[8px] px-3 text-[13.5px] font-semibold text-white disabled:opacity-60" style={{ background: brand }}>
                  {state.kind === "busy" ? <Loader2 className="size-4 animate-spin" aria-label="Subscribing" /> : "Subscribe"}
                </button>
              </div>
              {state.kind === "error" && (
                <p role="alert" className="mt-2 text-[12.5px] text-bad">
                  {state.msg}
                </p>
              )}
            </form>
          )}
        </div>
      )}
    </div>
  );
}

/** /s/subscription?action=confirm|unsubscribe&token=…: confirms on load (JS only, so link scanners don't). */
export function SubscriptionAction() {
  const params = useSearchParams();
  const action = params.get("action") === "unsubscribe" ? "unsubscribe" : "confirm";
  const token = params.get("token") ?? "";
  const [state, setState] = useState<{ kind: "busy" | "ok" | "error"; msg: string; slug?: string | null }>({ kind: "busy", msg: "" });
  const ran = useRef(false);
  useEffect(() => {
    if (ran.current) return;
    ran.current = true;
    (async () => {
      try {
        const r = await post(`/public/status-subscriptions/${action}`, { token });
        setState({ kind: "ok", msg: r?.message ?? "Done.", slug: r?.data?.slug });
      } catch (e) {
        setState({ kind: "error", msg: (e as Error).message });
      }
    })();
  }, [action, token]);
  return (
    <main className="mx-auto mt-24 w-full max-w-md px-5">
      <div className="rounded-[14px] border border-line bg-surface px-6 py-10 text-center">
        {state.kind === "busy" ? (
          <Loader2 className="mx-auto size-6 animate-spin text-muted" aria-label="Working" />
        ) : state.kind === "ok" ? (
          <CheckCircle2 className="mx-auto size-8 text-ok" aria-hidden />
        ) : (
          <XCircle className="mx-auto size-8 text-bad" aria-hidden />
        )}
        <h1 className="mt-4 text-[18px] font-semibold text-ink">
          {state.kind === "busy" ? (action === "confirm" ? "Confirming…" : "Unsubscribing…") : state.kind === "ok" ? (action === "confirm" ? "Subscription confirmed" : "Unsubscribed") : "That didn't work"}
        </h1>
        {state.msg && <p className="mt-2 text-[14px] text-muted">{state.msg}</p>}
        {state.slug && (
          <a href={`/s/${state.slug}`} className="mt-5 inline-block text-[14px] font-semibold text-accent hover:underline">
            View the status page
          </a>
        )}
      </div>
    </main>
  );
}
