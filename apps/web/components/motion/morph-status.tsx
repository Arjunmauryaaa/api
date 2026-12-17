"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { StatusBadge } from "@/components/ui/status";

/** StatusBadge whose colour and label crossfade when the status changes (icon + text kept). */
export function MorphStatus({ status, label, className }: { status: string; label?: string; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <span className="relative inline-grid">
      <AnimatePresence mode="popLayout" initial={false}>
        <motion.span
          key={status + (label ?? "")}
          initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.9, filter: "blur(2px)" }}
          animate={{ opacity: 1, scale: 1, filter: "blur(0px)" }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.9 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          className="inline-flex"
        >
          <StatusBadge status={status} label={label} className={className} />
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
