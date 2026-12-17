"use client";
import Link from "next/link";
import { forwardRef } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/cn";

type Variant = "primary" | "secondary" | "ghost" | "danger" | "dark";
type Size = "sm" | "md" | "lg";

const base =
  "inline-flex items-center justify-center gap-2 font-medium whitespace-nowrap rounded-[8px] transition-[color,background-color,border-color,box-shadow,transform] duration-150 ease-out disabled:opacity-50 disabled:pointer-events-none select-none btn-press";
const variants: Record<Variant, string> = {
  primary: "bg-accent text-white hover:bg-accent-hover btn-sheen hover:-translate-y-px",
  secondary:
    "bg-surface text-ink border border-line shadow-[0_1px_2px_rgb(23_26_34/0.04),inset_0_1px_0_rgb(255_255_255/0.9)] hover:border-line-strong hover:bg-[#fbfbfc] hover:-translate-y-px hover:shadow-[0_4px_12px_-6px_rgb(23_26_34/0.18)]",
  ghost: "text-muted hover:text-ink hover:bg-[#eef0f4]",
  danger: "bg-bad text-white hover:bg-[#c43f3f] shadow-[inset_0_1px_0_rgb(255_255_255/0.16),0_4px_12px_-4px_rgb(217_75_75/0.5)] hover:-translate-y-px",
  dark: "bg-ink text-white hover:bg-[#2a2f3b] shadow-[inset_0_1px_0_rgb(255_255_255/0.12),0_4px_12px_-6px_rgb(23_26_34/0.5)] hover:-translate-y-px",
};
const sizes: Record<Size, string> = {
  sm: "h-8 px-3 text-[13px]",
  md: "h-9 px-3.5 text-sm",
  lg: "h-11 px-5 text-[15px]",
};

export function buttonClass(variant: Variant = "primary", size: Size = "md", className?: string) {
  return cn(base, variants[variant], sizes[size], className);
}

type ButtonProps = React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  size?: Size;
  loading?: boolean;
};

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = "primary", size = "md", loading, className, children, disabled, type = "button", ...rest },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={buttonClass(variant, size, className)}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      {...rest}
    >
      {loading && <Loader2 className="size-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
});

export function ButtonLink({
  href,
  variant = "primary",
  size = "md",
  className,
  children,
  ...rest
}: { href: string; variant?: Variant; size?: Size; className?: string; children: React.ReactNode } & Omit<
  React.AnchorHTMLAttributes<HTMLAnchorElement>,
  "href"
>) {
  return (
    <Link href={href} className={buttonClass(variant, size, className)} {...rest}>
      {children}
    </Link>
  );
}
