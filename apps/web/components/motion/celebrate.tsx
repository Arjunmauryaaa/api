"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CheckCircle2 } from "lucide-react";

const COLORS = ["#3859d6", "#17a78b", "#6f8cff", "#16845b", "#d88a24"];

/** Subtle success burst: a check that pops in with a ring of small particles. */
export function SuccessBurst({ show, size = 44, label }: { show: boolean; size?: number; label?: string }) {
  const reduce = useReducedMotion();
  return (
    <AnimatePresence>
      {show && (
        <motion.span
          className="relative inline-grid place-items-center"
          style={{ width: size, height: size }}
          initial={reduce ? { opacity: 0 } : { scale: 0.4, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={reduce ? { duration: 0.15 } : { type: "spring", stiffness: 420, damping: 18 }}
          role={label ? "status" : undefined}
          aria-label={label}
        >
          <span className="absolute inset-0 rounded-full bg-ok-soft ring-1 ring-ok/25" />
          <CheckCircle2 className="relative text-ok" style={{ width: size * 0.55, height: size * 0.55 }} aria-hidden />
          {!reduce &&
            Array.from({ length: 12 }).map((_, i) => (
              <span
                key={i}
                aria-hidden
                className="absolute left-1/2 top-1/2 size-1.5 rounded-full"
                style={
                  {
                    background: COLORS[i % COLORS.length],
                    "--r": `${i * 30}deg`,
                    animation: `pb-burst 700ms cubic-bezier(0.16,1,0.3,1) ${80 + (i % 3) * 40}ms both`,
                  } as React.CSSProperties
                }
              />
            ))}
        </motion.span>
      )}
    </AnimatePresence>
  );
}
