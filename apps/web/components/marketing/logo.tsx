import Link from "next/link";
import { SITE } from "@/lib/site";
import { cn } from "@/lib/cn";

/** Mark: a pulse line inside a rounded square. Decorative; the name next to it carries the meaning. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-6", className)} aria-hidden>
      <rect width="24" height="24" rx="6" fill="#171d2b" />
      <path
        d="M4 12.5h4l2-5 3.2 9 2.3-6 1.2 2H20"
        fill="none"
        stroke="#17a78b"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Logo({ className, invert }: { className?: string; invert?: boolean }) {
  return (
    <Link href="/" className={cn("inline-flex items-center gap-2 rounded-md", className)} aria-label={`${SITE.name} home`}>
      <LogoMark />
      <span className={cn("text-[15px] font-semibold tracking-tight transition-colors duration-500", invert ? "text-white" : "text-ink")}>{SITE.name}</span>
    </Link>
  );
}
