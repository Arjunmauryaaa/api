"use client";
import { zodResolver } from "@hookform/resolvers/zod";
import { CheckCircle2, XCircle } from "lucide-react";
import { useState } from "react";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";

const schema = z.object({
  name: z.string().trim().min(2, "Please enter your name.").max(120, "Name is too long (120 characters max)."),
  email: z.string().trim().min(1, "Please enter your email address.").pipe(z.email("Please enter a valid email address.")),
  company: z.string().trim().max(160, "Company name is too long (160 characters max).").optional(),
  message: z
    .string()
    .trim()
    .min(10, "Please write at least 10 characters so we can help.")
    .max(5000, "Message is too long (5,000 characters max)."),
});

type Values = z.infer<typeof schema>;

type State = { kind: "idle" } | { kind: "success" } | { kind: "error"; message: string };

export function ContactForm() {
  const [state, setState] = useState<State>({ kind: "idle" });
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { name: "", email: "", company: "", message: "" } });

  const onSubmit = handleSubmit(async (v) => {
    setState({ kind: "idle" });
    const payload: { name: string; email: string; company?: string; message: string } = {
      name: v.name,
      email: v.email,
      message: v.message,
    };
    if (v.company) payload.company = v.company;
    try {
      const res = await fetch("/api/v1/public/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(payload),
      });
      let body: {
        success?: boolean;
        error?: { code?: string; message?: string; details?: { field?: string; message?: string }[] };
      } | null = null;
      try {
        body = await res.json();
      } catch {
        body = null;
      }
      if (res.ok && body?.success) {
        setState({ kind: "success" });
        reset();
        return;
      }
      if (res.status === 429 || body?.error?.code === "RATE_LIMITED") {
        setState({ kind: "error", message: "Too many messages from your network. Please wait a few minutes and try again." });
        return;
      }
      const fields = ["name", "email", "company", "message"] as const;
      let mapped = false;
      for (const d of body?.error?.details ?? []) {
        const f = fields.find((x) => x === d.field);
        if (f && d.message) {
          setError(f, { message: d.message });
          mapped = true;
        }
      }
      setState({
        kind: "error",
        message: mapped
          ? "Some fields need attention. Please check the highlighted fields."
          : body?.error?.message ?? "We could not send your message. Please try again in a moment.",
      });
    } catch {
      setState({ kind: "error", message: "Network error: your message was not sent. Check your connection and try again." });
    }
  });

  if (state.kind === "success") {
    return (
      <div role="status" className="rounded-[12px] border border-[#cde8dc] bg-ok-soft p-6">
        <p className="flex items-center gap-2 text-[16px] font-semibold text-ok">
          <CheckCircle2 className="size-5" aria-hidden /> Message sent
        </p>
        <p className="mt-2 text-[14.5px] leading-relaxed text-ink">
          Thanks for getting in touch. We read every message and will reply by email.
        </p>
        <Button variant="secondary" className="mt-4" onClick={() => setState({ kind: "idle" })}>
          Send another message
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4 rounded-[12px] border border-line-strong bg-surface p-5 shadow-[0_1px_2px_rgb(23_26_34/0.04),0_16px_40px_-28px_rgb(23_26_34/0.28)] sm:p-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" required error={errors.name?.message}>
          {(p) => <Input {...p} autoComplete="name" {...register("name")} />}
        </Field>
        <Field label="Work email" required error={errors.email?.message}>
          {(p) => <Input {...p} type="email" autoComplete="email" {...register("email")} />}
        </Field>
      </div>
      <Field label="Company" hint="Optional" error={errors.company?.message}>
        {(p) => <Input {...p} autoComplete="organization" {...register("company")} />}
      </Field>
      <Field label="Message" required error={errors.message?.message}>
        {(p) => <Textarea {...p} rows={6} {...register("message")} />}
      </Field>
      {state.kind === "error" && (
        <p role="alert" className="flex items-start gap-2 rounded-[8px] border border-[#f1cccc] bg-bad-soft px-3 py-2.5 text-[13.5px] text-bad">
          <XCircle className="mt-0.5 size-4 shrink-0" aria-hidden />
          {state.message}
        </p>
      )}
      <div className="flex flex-col-reverse items-start gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[12.5px] text-muted">We only use your details to reply to this message.</p>
        <Button type="submit" loading={isSubmitting}>
          Send message
        </Button>
      </div>
    </form>
  );
}
