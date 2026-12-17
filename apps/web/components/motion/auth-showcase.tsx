"use client";
/**
 * Auth side panel: a looping request -> response explainer. A GET request travels to an API, a
 * 200 response returns, the JSON body appears line by line, then assertion checks tick in.
 * Flat 2D, transform/opacity only; the final frame is shown statically under reduced motion.
 */
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Check, Server } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { useActive } from "./visibility";

const BODY = ["{", '  "userId": 1,', '  "id": 1,', '  "name": "Leanne Graham",', '  "plan": "agency",', '  "active": true', "}"];
const CHECKS = ["status is 200", "userId exists", "response < 500 ms", "schema matches"];

const MESSAGES: Record<string, { title: string; body: string }> = {
  "/login": { title: "Welcome back.", body: "Every client API, checked on schedule and validated on every response." },
  "/signup": { title: "Every client API. One reliability dashboard.", body: "Catch broken responses, not just downtime. Then send clients a report that proves it." },
  "/verify-email": { title: "Almost there.", body: "Confirm your email and your first monitor is two minutes away." },
  "/forgot-password": { title: "Locked out?", body: "We'll email you a secure link to set a new password." },
  "/reset-password": { title: "Set a new password.", body: "Your monitors kept running while you were away." },
  "/invite": { title: "Your team is waiting.", body: "Join the workspace to share incident response and client reporting." },
};

/* Phases: 0 idle, 1 request in flight, 2 api working, 3 response returning, 4 body, 5 checks. */
const STEPS = [600, 1000, 500, 1000, BODY.length * 160 + 200, CHECKS.length * 320 + 2200];

function useLoop(enabled: boolean) {
  const [phase, setPhase] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const t = setTimeout(() => setPhase((p) => (p + 1) % STEPS.length), STEPS[phase]);
    return () => clearTimeout(t);
  }, [phase, enabled]);
  return phase;
}

function Explainer() {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLDivElement>(null);
  const active = useActive(ref);
  const loop = useLoop(!reduce && active);
  const phase = reduce ? 5 : loop;
  const ease = [0.16, 1, 0.3, 1] as const;

  return (
    <div ref={ref} className="relative w-full max-w-[440px]">
      {/* Request / API lane */}
      <div className="relative flex items-center justify-between rounded-[14px] border border-white/10 bg-white/[0.04] p-3 backdrop-blur">
        <div className="z-[1] rounded-[9px] border border-white/10 bg-[#141b2e] px-2.5 py-1.5 font-mono text-[11.5px]">
          <span className="font-semibold text-[#7fb0ff]">GET</span> <span className="text-white">/v1/users/1</span>
        </div>
        <div className="relative mx-3 h-px flex-1 bg-gradient-to-r from-white/10 via-white/25 to-white/10">
          <AnimatePresence>
            {(phase === 1 || phase === 3) && (
              <motion.span
                key={phase}
                className="absolute inset-x-0 -top-[4px] h-2"
                initial={{ x: phase === 1 ? "0%" : "100%", opacity: 0 }}
                animate={{ x: phase === 1 ? "100%" : "0%", opacity: [0, 1, 1, 0] }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.95, ease: "easeInOut" }}
              >
                <span
                  className={
                    phase === 1
                      ? "absolute -left-1 size-2 rounded-full bg-[#8da3ff] shadow-[0_0_10px_2px_rgb(141_163_255/0.8)]"
                      : "absolute -left-1 size-2 rounded-full bg-[#3ccf9f] shadow-[0_0_10px_2px_rgb(60_207_159/0.8)]"
                  }
                />
              </motion.span>
            )}
          </AnimatePresence>
        </div>
        <div className="z-[1] flex items-center gap-2 rounded-[9px] border border-white/10 bg-[#141b2e] px-2.5 py-1.5 text-[11.5px] text-white">
          <span className="relative grid size-5 place-items-center rounded-[5px] bg-[#3859d6]/40">
            <Server className="size-3 text-[#b7c5ff]" aria-hidden />
            {phase === 2 && (
              <motion.span
                className="absolute inset-0 rounded-[5px] ring-2 ring-[#8da3ff]"
                initial={{ opacity: 0.9, scale: 1 }}
                animate={{ opacity: 0, scale: 1.8 }}
                transition={{ duration: 0.5, ease: "easeOut" }}
              />
            )}
          </span>
          Client API
        </div>
      </div>

      {/* Response */}
      <div className="mt-3 overflow-hidden rounded-[14px] border border-white/10 bg-[#0b1020]/80 shadow-[0_30px_60px_-30px_rgb(0_0_0/0.8)]">
        <div className="flex items-center justify-between border-b border-white/[0.07] px-3.5 py-2 text-[11.5px]">
          <span className="text-side-muted">Response</span>
          <AnimatePresence mode="wait">
            {phase >= 4 ? (
              <motion.span
                key="ok"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.25, ease }}
                className="flex items-center gap-1.5 rounded-full bg-[#3ccf9f]/15 px-2 py-0.5 font-mono font-semibold text-[#5be0b3]"
              >
                <span className="size-1.5 rounded-full bg-[#3ccf9f]" aria-hidden />
                200 OK · 182 ms
              </motion.span>
            ) : (
              <motion.span key="wait" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="font-mono text-side-muted">
                {phase === 0 ? "idle" : "waiting…"}
              </motion.span>
            )}
          </AnimatePresence>
        </div>
        <pre className="min-h-[148px] px-3.5 py-2.5 font-mono text-[12px] leading-[1.65]">
          {BODY.map((line, i) => (
            <motion.span
              key={i}
              className="block"
              initial={false}
              animate={phase >= 4 ? { opacity: 1, x: 0 } : { opacity: 0, x: -6 }}
              transition={{ duration: 0.25, delay: phase === 4 ? i * 0.16 : 0, ease }}
            >
              <JsonLine line={line} />
            </motion.span>
          ))}
        </pre>
      </div>

      {/* Assertions */}
      <ul className="mt-3 grid grid-cols-2 gap-2">
        {CHECKS.map((c, i) => (
          <motion.li
            key={c}
            initial={false}
            animate={phase >= 5 ? { opacity: 1, y: 0 } : { opacity: 0.35, y: 0 }}
            transition={{ duration: 0.3, delay: phase === 5 ? i * 0.32 : 0, ease }}
            className="flex items-center gap-2 rounded-[10px] border border-white/10 bg-white/[0.04] px-2.5 py-2 text-[12px] text-white"
          >
            <motion.span
              className="grid size-4 shrink-0 place-items-center rounded-full bg-[#3ccf9f]"
              initial={false}
              animate={phase >= 5 ? { scale: 1, opacity: 1 } : { scale: 0.4, opacity: 0 }}
              transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 500, damping: 20, delay: phase === 5 ? i * 0.32 + 0.1 : 0 }}
            >
              <Check className="size-3 text-[#0b1020]" strokeWidth={3} aria-hidden />
            </motion.span>
            <span className="truncate font-mono text-[11.5px]">{c}</span>
          </motion.li>
        ))}
      </ul>
    </div>
  );
}

function JsonLine({ line }: { line: string }) {
  const m = /^(\s*)"([^"]+)": (.+?)(,?)$/.exec(line);
  if (!m) return <span className="text-side-muted">{line}</span>;
  const v = m[3];
  const vc = v.startsWith('"') ? "text-[#5be0b3]" : v === "true" || v === "false" ? "text-[#f0a43a]" : "text-[#7fb0ff]";
  return (
    <>
      {m[1]}
      <span className="text-[#b7c5ff]">&quot;{m[2]}&quot;</span>
      <span className="text-side-muted">: </span>
      <span className={vc}>{v}</span>
      <span className="text-side-muted">{m[4]}</span>
    </>
  );
}

export function AuthShowcase() {
  const pathname = usePathname();
  const msg = MESSAGES[Object.keys(MESSAGES).find((k) => pathname.startsWith(k)) ?? "/login"];
  return (
    <div className="auth-panel relative flex h-full flex-col justify-between overflow-hidden px-10 py-12 text-white xl:px-14">
      <div aria-hidden className="auth-grid pointer-events-none absolute inset-0" />
      <div className="relative">
        <p className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] px-3 py-1 text-[12px] text-side-ink">
          <span className="dot-ping size-1.5 rounded-full bg-[#3ccf9f] text-[#3ccf9f]" aria-hidden /> API reliability for software agencies
        </p>
        <h2 className="mt-5 max-w-md text-[30px] font-semibold leading-[1.15] tracking-[-0.025em]">{msg.title}</h2>
        <p className="mt-3 max-w-md text-[14.5px] leading-relaxed text-side-muted">{msg.body}</p>
      </div>
      <div className="relative my-10 flex justify-center">
        <Explainer />
      </div>
      <p className="relative text-[12px] text-side-muted">Uptime · response validation · breaking-change detection · client reports</p>
    </div>
  );
}

/** Compact static band for small screens. */
export function AuthMobileBand() {
  const pathname = usePathname();
  const msg = MESSAGES[Object.keys(MESSAGES).find((k) => pathname.startsWith(k)) ?? "/login"];
  return (
    <div className="auth-panel relative overflow-hidden rounded-[14px] px-5 py-4 text-white lg:hidden">
      <div aria-hidden className="auth-grid pointer-events-none absolute inset-0" />
      <p className="relative text-[15px] font-semibold tracking-[-0.01em]">{msg.title}</p>
      <p className="relative mt-1 font-mono text-[11.5px] text-side-muted">
        <span className="text-[#7fb0ff]">GET</span> /v1/users/1 → <span className="text-[#5be0b3]">200 OK · 182 ms</span> · 4/4 checks
      </p>
    </div>
  );
}
