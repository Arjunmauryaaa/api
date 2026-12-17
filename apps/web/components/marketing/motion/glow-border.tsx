import { cn } from "@/lib/cn";
import s from "./motion.module.css";

/** Slowly rotating accent→teal border glow. Static accent border under reduced motion. */
export function GlowBorder({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn(s.glowWrap, "shadow-[0_12px_32px_-16px_rgb(56_89_214/0.45)]", className)}>
      <span aria-hidden className={s.glowStatic} />
      <span aria-hidden className={s.glowSpin} />
      {children}
    </div>
  );
}

/**
 * Drop-in glow ring for an existing card: place as the first child of a `relative isolate` card with a
 * solid background. It sits 1.5px outside the card edge, behind it.
 */
export function GlowRing() {
  return (
    <span aria-hidden className="pointer-events-none absolute -inset-[1.5px] -z-10 overflow-hidden rounded-[13px]">
      <span className={s.glowStatic} />
      <span className={s.glowSpin} />
      <span className="absolute inset-[1.5px] rounded-[11.5px] bg-surface" />
    </span>
  );
}
