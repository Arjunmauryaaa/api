"use client";
import { animate, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef } from "react";

/**
 * Animated number. The final value is server-rendered (crawlers and no-JS users see it); after
 * hydration, if the number is still below the fold, it counts up once when scrolled into view.
 */
export function Counter({
  value,
  decimals = 0,
  prefix = "",
  suffix = "",
  duration = 1.1,
  className,
}: {
  value: number;
  decimals?: number;
  prefix?: string;
  suffix?: string;
  duration?: number;
  className?: string;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  const inView = useInView(ref, { once: true, margin: "0px 0px -40px 0px" });
  const armed = useRef<boolean | null>(null);
  const fmt = (n: number) =>
    `${prefix}${n.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`;

  useEffect(() => {
    const el = ref.current;
    if (!el || reduce) return;
    if (armed.current === null) {
      // Only animate numbers that start off-screen, so nothing visible ever flashes to 0.
      const below = el.getBoundingClientRect().top > window.innerHeight * 0.9;
      armed.current = below;
      if (below) el.textContent = fmt(0);
    }
  });

  useEffect(() => {
    const el = ref.current;
    if (!el || reduce || !inView || !armed.current) return;
    armed.current = false;
    const c = animate(0, value, {
      duration,
      ease: [0.16, 1, 0.3, 1],
      onUpdate: (v) => {
        el.textContent = fmt(v);
      },
    });
    return () => c.stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inView, reduce, value, duration]);

  return (
    <span ref={ref} className={className}>
      {fmt(value)}
    </span>
  );
}
