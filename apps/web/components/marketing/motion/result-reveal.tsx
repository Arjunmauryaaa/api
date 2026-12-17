import { cn } from "@/lib/cn";
import s from "./motion.module.css";

/** Fade + 6px rise when mounted (use a changing `key` to replay). Server-safe; no JS. */
export function ResultReveal({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn(s.resultReveal, className)}>{children}</div>;
}

export const resultRevealClass = s.resultReveal;
