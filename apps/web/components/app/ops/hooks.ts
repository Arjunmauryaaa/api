"use client";
/** Small hooks shared by the ops pages (incidents, reports, team, billing, ...). */
import { useCallback, useEffect, useState } from "react";
import type { FieldValues, Path, UseFormSetError } from "react-hook-form";
import { api, ApiError, useApi } from "@/lib/api";
import type { Client, Subscription } from "@/lib/types";

/** A ticking clock (ms epoch). Used for live durations; updates every `ms`. */
export function useNow(ms = 1000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

/** All clients the viewer can see (for filters and pickers). */
export function useClientOptions(includeArchived = false) {
  return useApi<Client[]>("/clients", { page_size: 200, status: includeArchived ? "all" : "active" });
}

/** The workspace subscription: plan, limits, features, usage. Readable by every role. */
export function useSubscription() {
  return useApi<Subscription>("/billing/subscription");
}

/**
 * Map a 422 VALIDATION_ERROR onto react-hook-form fields. Returns true when at least one
 * field error was applied, so callers can decide whether to also show a form-level error.
 */
export function applyFieldErrors<T extends FieldValues>(e: unknown, setError: UseFormSetError<T>, fields: readonly string[]) {
  if (!(e instanceof ApiError)) return false;
  const fe = e.fieldErrors;
  let applied = false;
  for (const [k, msg] of Object.entries(fe)) {
    const key = fields.find((f) => k === f || k.startsWith(f + "."));
    if (key) {
      setError(key as Path<T>, { type: "server", message: msg });
      applied = true;
    }
  }
  return applied;
}

/**
 * Probe the development mailbox. `available` is false when the endpoint 404s (any
 * environment other than local development).
 */
export type MailItem = {
  id: string;
  to: string;
  subject: string;
  body_text: string;
  category: string;
  status: string;
  created_at: string;
};

export function useDevMailbox(to?: string | null, refreshMs?: number) {
  const [state, setState] = useState<{ loading: boolean; available: boolean; items: MailItem[]; error?: ApiError }>({
    loading: true,
    available: false,
    items: [],
  });
  const [nonce, setNonce] = useState(0);
  const reload = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let alive = true;
    const run = () =>
      api<MailItem[]>("/dev/mailbox", { query: { to: to ?? undefined }, noRedirect: true })
        .then((r) => alive && setState({ loading: false, available: true, items: r.data }))
        .catch((e: ApiError) => {
          if (!alive) return;
          if (e.status === 404) setState({ loading: false, available: false, items: [] });
          else setState((s) => ({ ...s, loading: false, error: e }));
        });
    run();
    const t = refreshMs ? setInterval(run, refreshMs) : undefined;
    return () => {
      alive = false;
      if (t) clearInterval(t);
    };
  }, [to, refreshMs, nonce]);

  return { ...state, reload };
}

/** Extract absolute or relative URLs from plain text. */
export const URL_RE = /(https?:\/\/[^\s<>"')]+)/g;

/** Only allow same-site relative redirects (prevents open redirects through `?next=`). */
export function safeNext(next: string | null | undefined, fallback = "/app/overview") {
  if (!next) return fallback;
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return fallback;
  return next;
}

export const AFTER_VERIFY_KEY = "pb_after_verify";
export const WS_KEY = "pb_workspace";
