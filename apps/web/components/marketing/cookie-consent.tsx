"use client";
/**
 * Lightweight cookie consent: strictly necessary cookies are always on; optional analytics only
 * after the visitor allows it. The choice is remembered in localStorage and mirrored in a
 * first-party `pb_consent` cookie (so a server-side analytics loader can read it too).
 *
 * Any analytics script added later MUST check `analyticsAllowed()` (and listen for the
 * `pb:consent` window event) before loading.
 */
import Link from "next/link";
import { useSyncExternalStore } from "react";
import { Cookie } from "lucide-react";

const KEY = "pb_cookie_consent";
const OPEN_EVENT = "pb:open-cookie-settings";
export const CONSENT_EVENT = "pb:consent";

type Consent = { v: 1; analytics: boolean; at: string };

let forcedOpen = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());

function read(): Consent | null {
  try {
    const raw = localStorage.getItem(KEY);
    const c = raw ? (JSON.parse(raw) as Consent) : null;
    return c && c.v === 1 ? c : null;
  } catch {
    return null;
  }
}

export function analyticsAllowed(): boolean {
  return typeof window !== "undefined" && !!read()?.analytics;
}

function save(analytics: boolean) {
  const c: Consent = { v: 1, analytics, at: new Date().toISOString() };
  try {
    localStorage.setItem(KEY, JSON.stringify(c));
  } catch {
    /* private mode: the cookie below still records it */
  }
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `pb_consent=${analytics ? "analytics" : "essential"}; Max-Age=${60 * 60 * 24 * 365}; Path=/; SameSite=Lax${secure}`;
  forcedOpen = false;
  window.dispatchEvent(new CustomEvent(CONSENT_EVENT, { detail: c }));
  notify();
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  const open = () => {
    forcedOpen = true;
    notify();
  };
  window.addEventListener("storage", cb);
  window.addEventListener(OPEN_EVENT, open);
  return () => {
    listeners.delete(cb);
    window.removeEventListener("storage", cb);
    window.removeEventListener(OPEN_EVENT, open);
  };
}

/** "hidden" on the server and until the visitor's saved choice is known. */
function snapshot(): "show" | "hidden" {
  return forcedOpen || read() === null ? "show" : "hidden";
}

export function CookieConsent() {
  const state = useSyncExternalStore(subscribe, snapshot, () => "hidden" as const);
  if (state !== "show") return null;
  return (
    <div
      role="dialog"
      aria-modal="false"
      aria-labelledby="cookie-consent-title"
      className="fixed inset-x-3 bottom-3 z-[60] mx-auto max-w-[560px] rounded-[12px] border border-line bg-surface p-4 shadow-[0_18px_48px_-16px_rgb(23_26_34/0.35)] sm:bottom-5 sm:p-5"
    >
      <div className="flex items-start gap-3">
        <Cookie className="mt-0.5 size-5 shrink-0 text-accent" aria-hidden />
        <div className="min-w-0">
          <p id="cookie-consent-title" className="text-[14px] font-semibold text-ink">
            Cookies
          </p>
          <p className="mt-1 text-[13px] leading-relaxed text-muted">
            We use essential cookies to keep you signed in and secure. With your OK we&apos;d also use privacy-friendly analytics to see which pages
            help people. No advertising or cross-site tracking.{" "}
            <Link href="/cookies" className="font-medium text-accent underline underline-offset-2">
              Cookie policy
            </Link>
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => save(true)}
              className="inline-flex h-8 items-center rounded-[8px] bg-accent px-3 text-[13px] font-medium text-white hover:bg-accent-hover"
            >
              Allow analytics
            </button>
            <button
              type="button"
              onClick={() => save(false)}
              className="inline-flex h-8 items-center rounded-[8px] border border-line bg-surface px-3 text-[13px] font-medium text-ink hover:border-line-strong"
            >
              Essential only
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/** Footer link that reopens the banner so visitors can change their choice. */
export function CookieSettingsButton({ className }: { className?: string }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event(OPEN_EVENT))}>
      Cookie settings
    </button>
  );
}
