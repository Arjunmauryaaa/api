"use client";
/**
 * Simple / Detailed view mode.
 *
 * - Default is Simple. The user's choice is persisted in localStorage, keyed by user id.
 * - `?view=detailed` (or `?view=simple`) on any /app URL overrides the mode for that page only,
 *   without changing the saved preference. `showDetailedHere()` does the same from a button.
 * - Pages pick their body with <ByViewMode simple={…} detailed={…} />.
 */
import { usePathname } from "next/navigation";
import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Sparkles, SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/cn";

export type ViewMode = "simple" | "detailed";

type Ctx = {
  mode: ViewMode;
  /** The saved preference (ignores a per-page `?view=` override). */
  saved: ViewMode;
  /** True when this page shows a mode different from the saved preference via `?view=`. */
  overridden: boolean;
  setMode: (m: ViewMode) => void;
  /** Switch this page only to Detailed (adds `?view=detailed`). */
  showDetailedHere: () => void;
};

const ViewModeCtx = createContext<Ctx | null>(null);

export const VIEW_KEY_PREFIX = "pb_view_mode:";

function readUrlMode(): ViewMode | null {
  if (typeof window === "undefined") return null;
  const v = new URLSearchParams(window.location.search).get("view");
  return v === "detailed" || v === "simple" ? v : null;
}

function readSaved(userId: string): ViewMode {
  if (typeof window === "undefined") return "simple";
  try {
    const v = localStorage.getItem(VIEW_KEY_PREFIX + userId);
    return v === "detailed" ? "detailed" : "simple";
  } catch {
    return "simple";
  }
}

function setUrlParam(mode: ViewMode | null) {
  const url = new URL(window.location.href);
  if (mode) url.searchParams.set("view", mode);
  else url.searchParams.delete("view");
  window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
}

/**
 * Mounted inside the app shell, which renders only after the session has loaded on the client,
 * so reading localStorage / location in the initial state is safe (no SSR, no hydration mismatch).
 */
export function ViewModeProvider({ userId, children }: { userId: string; children: React.ReactNode }) {
  const pathname = usePathname();
  const [saved, setSaved] = useState<ViewMode>(() => readSaved(userId));
  const [urlMode, setUrlMode] = useState<ViewMode | null>(readUrlMode);
  const [seenPath, setSeenPath] = useState(pathname);
  // On navigation, re-read the URL override for the new page (React's "adjust state on prop change" pattern).
  if (seenPath !== pathname) {
    setSeenPath(pathname);
    setUrlMode(readUrlMode());
  }

  const setMode = useCallback(
    (m: ViewMode) => {
      setSaved(m);
      setUrlMode(null);
      try {
        localStorage.setItem(VIEW_KEY_PREFIX + userId, m);
      } catch {
        /* private mode: keep it in memory */
      }
      if (readUrlMode()) setUrlParam(null);
    },
    [userId],
  );

  const showDetailedHere = useCallback(() => {
    setUrlMode("detailed");
    setUrlParam("detailed");
    window.scrollTo({ top: 0 });
  }, []);

  const mode = urlMode ?? saved;
  const value = useMemo<Ctx>(() => ({ mode, saved, overridden: urlMode != null && urlMode !== saved, setMode, showDetailedHere }), [mode, saved, urlMode, setMode, showDetailedHere]);
  return <ViewModeCtx.Provider value={value}>{children}</ViewModeCtx.Provider>;
}

const FALLBACK: Ctx = { mode: "detailed", saved: "detailed", overridden: false, setMode: () => {}, showDetailedHere: () => {} };

/** Outside the provider (onboarding, checkout) everything behaves as Detailed. */
export function useViewMode(): Ctx {
  return useContext(ViewModeCtx) ?? FALLBACK;
}

export function useIsSimple() {
  return useViewMode().mode === "simple";
}

/** Render one of two bodies by view mode. Both are elements, so only the chosen one mounts. */
export function ByViewMode({ simple, detailed }: { simple: React.ReactNode; detailed: React.ReactNode }) {
  const { mode } = useViewMode();
  return <>{mode === "simple" ? simple : detailed}</>;
}

/** Segmented "Simple / Detailed" switch for the top bar. */
export function ViewModeSwitch({ className, ...rest }: { className?: string } & React.HTMLAttributes<HTMLDivElement>) {
  const { mode, setMode } = useViewMode();
  const reduce = useReducedMotion();
  const opts: { id: ViewMode; label: string; Icon: typeof Sparkles }[] = [
    { id: "simple", label: "Simple", Icon: Sparkles },
    { id: "detailed", label: "Detailed", Icon: SlidersHorizontal },
  ];
  return (
    <div className={cn("group/vm relative", className)} {...rest}>
      <div role="radiogroup" aria-label="View mode" aria-describedby="view-mode-tip" className="surface-elevated flex h-9 items-center rounded-[9px] border border-line p-0.5">
        {opts.map((o) => {
          const on = mode === o.id;
          return (
            <button
              key={o.id}
              type="button"
              role="radio"
              aria-checked={on}
              onClick={() => !on && setMode(o.id)}
              className={cn(
                "relative flex h-full items-center gap-1.5 rounded-[7px] px-2 text-[12.5px] font-medium transition-colors sm:px-2.5 sm:text-[13px]",
                on ? "text-white" : "text-muted hover:text-ink",
              )}
            >
              {on && (
                <motion.span
                  layoutId="view-mode-pill"
                  className="absolute inset-0 rounded-[7px] bg-accent shadow-[0_2px_8px_-2px_rgb(56_89_214/0.6)]"
                  transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 38 }}
                />
              )}
              <o.Icon className="relative hidden size-3.5 sm:block" aria-hidden />
              <span className="relative">{o.label}</span>
            </button>
          );
        })}
      </div>
      <span
        id="view-mode-tip"
        role="tooltip"
        className="pointer-events-none absolute right-0 top-11 z-50 w-64 rounded-[8px] bg-ink px-3 py-2 text-[12px] leading-snug text-white opacity-0 shadow-lg transition-opacity duration-150 group-focus-within/vm:opacity-100 group-hover/vm:opacity-100 sm:left-1/2 sm:right-auto sm:-translate-x-1/2"
      >
        <b>Simple</b>: plain-English status. <b>Detailed</b>: every technical metric.
      </span>
    </div>
  );
}
