"use client";
/** A short, dismissible welcome tour for Simple Home. Shown once per user (localStorage). */
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useViewMode } from "@/components/app/view-mode";

const STEPS = [
  { id: "hero", title: "Your answer, first", body: "This banner tells you at a glance whether your APIs are working. Green means all good." },
  { id: "attention", title: "What needs attention", body: "If something breaks, it shows up here with the reason in plain words and what to do about it." },
  { id: "add-api", title: "Add an API", body: "Paste a link and we test it right away. You can also import many at once from a file." },
  { id: "view-switch", title: "Simple or Detailed", body: "You're in Simple view. Switch to Detailed any time to see every technical number. Developers love it." },
];

export const TOUR_KEY_PREFIX = "pb_tour_done:";

type Rect = { top: number; left: number; width: number; height: number };

export function WelcomeTour({ userId }: { userId: string }) {
  const pathname = usePathname();
  const { mode } = useViewMode();
  const reduce = useReducedMotion();
  const [steps, setSteps] = useState<typeof STEPS>([]);
  const [i, setI] = useState(0);
  const [rect, setRect] = useState<Rect | null>(null);
  const key = TOUR_KEY_PREFIX + userId;
  const eligible = mode === "simple" && pathname === "/app/overview";

  // Wait for the page to render its targets, then pick the steps that exist.
  useEffect(() => {
    if (!eligible) return;
    try {
      if (localStorage.getItem(key)) return;
    } catch {
      return;
    }
    let tries = 0;
    const t = setInterval(() => {
      tries += 1;
      const present = STEPS.filter((s) => document.querySelector(`[data-tour="${s.id}"]`));
      if (present.some((s) => s.id === "hero" || s.id === "add-api") || tries > 20) {
        clearInterval(t);
        if (present.length >= 2) {
          setSteps(present);
          setI(0);
        }
      }
    }, 400);
    return () => clearInterval(t);
  }, [eligible, key]);

  const measure = useCallback(() => {
    const s = steps[i];
    const el = s && (Array.from(document.querySelectorAll(`[data-tour="${s.id}"]`)).find((e) => (e as HTMLElement).offsetParent !== null) as HTMLElement | undefined);
    if (!el) return setRect(null);
    const r = el.getBoundingClientRect();
    setRect({ top: r.top, left: r.left, width: r.width, height: r.height });
  }, [steps, i]);

  useEffect(() => {
    if (!steps.length) return;
    const s = steps[i];
    const el = document.querySelector(`[data-tour="${s.id}"]`) as HTMLElement | null;
    el?.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
    const t = setTimeout(measure, reduce ? 0 : 350);
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      clearTimeout(t);
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [steps, i, measure, reduce]);

  const done = useCallback(() => {
    try {
      localStorage.setItem(key, "1");
    } catch {}
    setSteps([]);
  }, [key]);

  useEffect(() => {
    if (!steps.length) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && done();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [steps.length, done]);

  if (!eligible || !steps.length) return null;
  const s = steps[i];
  const last = i === steps.length - 1;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
  const vh = typeof window !== "undefined" ? window.innerHeight : 800;
  const cardW = Math.min(340, vw - 24);
  const below = rect ? rect.top + rect.height + 12 + 190 < vh : true;
  const top = rect ? (below ? rect.top + rect.height + 12 : Math.max(12, rect.top - 12 - 190)) : vh / 2 - 95;
  const left = rect ? Math.min(Math.max(12, rect.left + rect.width / 2 - cardW / 2), vw - cardW - 12) : vw / 2 - cardW / 2;

  return (
    <div className="fixed inset-0 z-[120]" role="dialog" aria-modal="true" aria-labelledby="tour-title">
      {rect ? (
        <div
          aria-hidden
          className="pointer-events-none fixed rounded-[14px] ring-2 ring-accent transition-all duration-300"
          style={{ top: rect.top - 6, left: rect.left - 6, width: rect.width + 12, height: rect.height + 12, boxShadow: "0 0 0 9999px rgb(13 18 32 / 0.45)" }}
        />
      ) : (
        <div aria-hidden className="fixed inset-0 bg-[#0d1220]/45" />
      )}
      <motion.div
        key={s.id}
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed rounded-[14px] bg-surface p-5 shadow-[0_24px_60px_-20px_rgb(0_0_0/0.5)]"
        style={{ top, left, width: cardW }}
      >
        <div className="flex items-start justify-between gap-3">
          <p className="text-[12.5px] font-medium text-muted">
            Step {i + 1} of {steps.length}
          </p>
          <button onClick={done} className="-m-1 rounded p-1 text-muted hover:text-ink" aria-label="Close the tour">
            <X className="size-4" />
          </button>
        </div>
        <h2 id="tour-title" className="mt-1 text-[17px] font-semibold text-ink">
          {s.title}
        </h2>
        <p className="mt-1 text-[14.5px] leading-relaxed text-muted">{s.body}</p>
        <div className="mt-4 flex items-center justify-between">
          <button onClick={done} className="text-[13.5px] font-medium text-muted hover:text-ink">
            Skip tour
          </button>
          <div className="flex gap-2">
            {i > 0 && (
              <Button variant="secondary" size="sm" onClick={() => setI(i - 1)}>
                Back
              </Button>
            )}
            <Button size="sm" autoFocus onClick={() => (last ? done() : setI(i + 1))}>
              {last ? "Got it" : "Next"}
            </Button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
