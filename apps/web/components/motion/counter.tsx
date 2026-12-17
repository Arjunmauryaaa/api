"use client";
import { animate, motion, useMotionValue, useReducedMotion } from "motion/react";
import { useEffect } from "react";

/** Split "99.95%" / "120 ms" / "1,204" into prefix, number, suffix so the number can animate. */
function parse(v: string) {
  const m = /^([^\d-]*)(-?[\d,]*\.?\d+)(.*)$/.exec(v);
  if (!m) return null;
  const raw = m[2];
  const decimals = raw.includes(".") ? raw.split(".")[1].length : 0;
  return { prefix: m[1], n: Number(raw.replace(/,/g, "")), suffix: m[3], decimals, grouped: raw.includes(",") };
}

function fmt(n: number, decimals: number, grouped: boolean) {
  return grouped || Math.abs(n) >= 10000
    ? n.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })
    : n.toFixed(decimals);
}

/**
 * Animated metric value. Numbers (or strings with a leading number like "99.9%") count up on
 * mount and tween when they change; anything else renders as-is. Ends on the exact real text.
 */
export function AnimatedValue({ value, duration = 0.9 }: { value: React.ReactNode; duration?: number }) {
  const reduce = useReducedMotion();
  const text = typeof value === "number" ? String(value) : typeof value === "string" ? value : null;
  const parsed = text != null ? parse(text) : null;
  const start = parsed && !reduce ? `${parsed.prefix}${fmt(0, parsed.decimals, parsed.grouped)}${parsed.suffix}` : (text ?? "");
  const mv = useMotionValue(start);
  useEffect(() => {
    if (text == null || !parsed) return;
    // Start from whatever is on screen now (0 on mount, the old value on change).
    const from = parse(String(mv.get()))?.n ?? 0;
    if (reduce || from === parsed.n) {
      mv.set(text);
      return;
    }
    const ctl = animate(from, parsed.n, {
      duration,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => mv.set(`${parsed.prefix}${fmt(v, parsed.decimals, parsed.grouped)}${parsed.suffix}`),
      onComplete: () => mv.set(text),
    });
    return () => ctl.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, reduce]);

  if (text == null || !parsed) return <>{value}</>;
  return (
    <>
      <span className="sr-only">{text}</span>
      <motion.span aria-hidden>{mv}</motion.span>
    </>
  );
}
