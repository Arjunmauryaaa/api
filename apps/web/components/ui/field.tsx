"use client";
import { forwardRef, useId } from "react";
import { cn } from "@/lib/cn";

export const inputClass =
  "w-full h-9 rounded-[8px] border border-line bg-surface px-3 text-sm text-ink placeholder:text-[#a0a6b3] transition-colors duration-150 hover:border-line-strong focus:border-accent focus:outline-none focus:ring-3 focus:ring-accent/15 disabled:bg-bg disabled:text-muted aria-[invalid=true]:border-bad aria-[invalid=true]:focus:ring-bad/15";

export const Input = forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(function Input(
  { className, ...rest },
  ref,
) {
  return <input ref={ref} className={cn(inputClass, className)} {...rest} />;
});

export const Textarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement>>(
  function Textarea({ className, ...rest }, ref) {
    return <textarea ref={ref} className={cn(inputClass, "h-auto py-2 leading-relaxed", className)} {...rest} />;
  },
);

export const Select = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(function Select(
  { className, children, ...rest },
  ref,
) {
  return (
    <select ref={ref} className={cn(inputClass, "pr-8 appearance-auto", className)} {...rest}>
      {children}
    </select>
  );
});

/** Label + control + hint/error, wired for accessibility. Pass a render function to receive the generated id. */
export function Field({
  label,
  hint,
  error,
  required,
  className,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  error?: string;
  required?: boolean;
  className?: string;
  children: (props: { id: string; "aria-invalid"?: boolean; "aria-describedby"?: string }) => React.ReactNode;
}) {
  const id = useId();
  const descId = `${id}-desc`;
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-[13px] font-medium text-ink">
        {label}
        {required && <span className="text-bad ml-0.5" aria-hidden>*</span>}
      </label>
      {children({ id, "aria-invalid": error ? true : undefined, "aria-describedby": hint || error ? descId : undefined })}
      {error ? (
        <p id={descId} className="text-[12px] text-bad" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p id={descId} className="text-[12px] text-muted">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
