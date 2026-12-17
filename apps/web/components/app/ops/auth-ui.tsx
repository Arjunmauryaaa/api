"use client";
/** Building blocks for the signed-out auth screens. */
import { Check, Circle, Loader2 } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { z } from "zod";
import { cn } from "@/lib/cn";

export const PASSWORD_RULES = [
  { id: "len", label: "At least 10 characters", test: (v: string) => v.length >= 10 },
  { id: "upper", label: "One uppercase letter", test: (v: string) => v.toLowerCase() !== v },
  { id: "num", label: "One number", test: (v: string) => /\d/.test(v) },
] as const;

/** Mirrors `_password_ok` in apps/api/app/modules/auth.py. */
export const passwordSchema = z
  .string()
  .max(128, "Use at most 128 characters.")
  .refine((v) => PASSWORD_RULES.every((r) => r.test(v)), "Password doesn't meet the requirements below.");

export const emailSchema = z.string().trim().min(1, "Enter your email address.").email("Enter a valid email address.");

export function PasswordChecklist({ value, id }: { value: string; id?: string }) {
  return (
    <ul id={id} className="mt-1 grid gap-1" aria-label="Password requirements">
      {PASSWORD_RULES.map((r) => {
        const ok = r.test(value);
        return (
          <li key={r.id} className={cn("flex items-center gap-1.5 text-[12.5px] transition-colors", ok ? "text-ok" : "text-muted")}>
            {ok ? <Check className="size-3.5" aria-hidden /> : <Circle className="size-3 text-[#b6bcc8]" aria-hidden />}
            <span>{r.label}</span>
            <span className="sr-only">{ok ? "(met)" : "(not met)"}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function AuthCard({
  title,
  description,
  children,
  footer,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className="w-full"
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
    >
      <div className="surface-elevated rounded-[16px] border border-line px-6 py-7 shadow-[0_1px_0_rgb(255_255_255/0.9)_inset,0_24px_60px_-30px_rgb(30_45_110/0.35)] sm:px-8">
        <h1 className="text-[22px] font-semibold tracking-[-0.02em] text-ink">{title}</h1>
        {description && <div className="mt-1.5 text-[13.5px] leading-relaxed text-muted">{description}</div>}
        <div className="mt-6">{children}</div>
      </div>
      {footer && <div className="mt-5 text-center text-[13px] text-muted">{footer}</div>}
    </motion.div>
  );
}

export function AuthLoading({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-[13px] text-muted" aria-busy>
      <Loader2 className="size-4 animate-spin" aria-hidden /> {label}
    </div>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "ok" | "warn"; children: React.ReactNode }) {
  return (
    <div
      role="status"
      className={cn(
        "rounded-[8px] border px-3 py-2.5 text-[13px] leading-relaxed",
        tone === "ok" && "border-[#c6e6d6] bg-ok-soft text-[#0f6b49]",
        tone === "info" && "border-[#cddcf1] bg-info-soft text-[#285c9c]",
        tone === "warn" && "border-[#f0d9b5] bg-warn-soft text-[#8a5410]",
      )}
    >
      {children}
    </div>
  );
}
