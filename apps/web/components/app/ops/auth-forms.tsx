"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ArrowRight, MailCheck } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { User } from "@/lib/types";
import { SITE } from "@/lib/site";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { FormError } from "@/components/app/ui";
import { AuthCard, emailSchema, Notice, PasswordChecklist, passwordSchema } from "./auth-ui";
import { AFTER_VERIFY_KEY, applyFieldErrors, safeNext, useDevMailbox } from "./hooks";
import { Linkified } from "./shared";

/* ------------------------------------------------------------------ login */
const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password.").max(128),
});
type LoginValues = z.infer<typeof loginSchema>;

export function LoginForm() {
  const router = useRouter();
  const sp = useSearchParams();
  const rawNext = sp.get("next");
  const next = safeNext(rawNext);
  const [error, setError] = useState<unknown>(null);
  const [challenge, setChallenge] = useState<string | null>(null);
  const form = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { email: sp.get("email") ?? "", password: "" } });
  const { register, handleSubmit, formState } = form;

  const afterLogin = (data: User) => {
    // accepting an invitation verifies the address it was sent to: go straight back to it
    if (!data.email_verified && !(rawNext && next.startsWith("/invite"))) {
      if (rawNext) localStorage.setItem(AFTER_VERIFY_KEY, next);
      router.replace("/verify-email");
      return;
    }
    router.replace(rawNext ? next : data.workspaces.length ? "/app/overview" : "/app/onboarding");
  };

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    try {
      const { data } = await api<User | { two_factor_required: true; challenge: string }>("/auth/login", { body: values, noRedirect: true });
      if ("two_factor_required" in data) {
        setChallenge(data.challenge);
        return;
      }
      afterLogin(data);
    } catch (e) {
      if (!applyFieldErrors(e, form.setError, ["email", "password"])) setError(e);
    }
  });

  if (challenge) {
    return (
      <TwoFactorStep
        challenge={challenge}
        onDone={afterLogin}
        onRestart={() => {
          setChallenge(null);
          form.setValue("password", "");
        }}
      />
    );
  }

  const signupHref = rawNext ? `/signup?next=${encodeURIComponent(next)}` : "/signup";
  return (
    <AuthCard
      title="Sign in"
      description={`Welcome back to ${SITE.name}.`}
      footer={
        <>
          New to {SITE.name}?{" "}
          <Link href={signupHref} className="font-medium text-accent hover:underline">
            Create an account
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        {sp.get("reset") === "1" && <Notice tone="ok">Password updated. Sign in with your new password.</Notice>}
        <Field label="Email" error={formState.errors.email?.message}>
          {(p) => <Input {...p} type="email" autoComplete="email" autoFocus {...register("email")} />}
        </Field>
        <Field label="Password" error={formState.errors.password?.message}>
          {(p) => <Input {...p} type="password" autoComplete="current-password" {...register("password")} />}
        </Field>
        <div className="-mt-1 flex justify-end">
          <Link href="/forgot-password" className="text-[12.5px] font-medium text-muted hover:text-ink">
            Forgot password?
          </Link>
        </div>
        <FormError error={error} />
        <Button type="submit" loading={formState.isSubmitting} className="w-full">
          Sign in
        </Button>
      </form>
    </AuthCard>
  );
}

/* ------------------------------------------------------------------ 2FA step */
function TwoFactorStep({ challenge, onDone, onRestart }: { challenge: string; onDone: (u: User) => void; onRestart: () => void }) {
  const [code, setCode] = useState("");
  const [useRecovery, setUseRecovery] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const { data } = await api<User>("/auth/login/2fa", { body: { challenge, code: code.trim() }, noRedirect: true });
      onDone(data);
    } catch (err) {
      if (err instanceof ApiError && err.code === "CHALLENGE_EXPIRED") {
        onRestart();
        return;
      }
      setError(err);
      setBusy(false);
    }
  };

  return (
    <AuthCard
      title="Two-step verification"
      description={useRecovery ? "Enter one of the recovery codes you saved when you turned on two-step verification." : "Open your authenticator app and enter the 6-digit code for your account."}
      footer={
        <button type="button" onClick={onRestart} className="font-medium text-accent hover:underline">
          Use a different account
        </button>
      }
    >
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <Field label={useRecovery ? "Recovery code" : "6-digit code"}>
          {(p) => (
            <Input
              {...p}
              autoFocus
              value={code}
              onChange={(e) => setCode(useRecovery ? e.target.value : e.target.value.replace(/\D/g, "").slice(0, 6))}
              inputMode={useRecovery ? "text" : "numeric"}
              autoComplete="one-time-code"
              placeholder={useRecovery ? "abcde-fghjk" : "123456"}
              className="font-mono tracking-[0.2em]"
            />
          )}
        </Field>
        <FormError error={error} />
        <Button type="submit" loading={busy} disabled={useRecovery ? code.trim().length < 10 : code.length !== 6} className="w-full">
          Verify and sign in
        </Button>
        <button
          type="button"
          onClick={() => {
            setUseRecovery((v) => !v);
            setCode("");
            setError(null);
          }}
          className="text-[12.5px] font-medium text-muted hover:text-ink"
        >
          {useRecovery ? "Use a code from my authenticator app" : "Lost your phone? Use a recovery code"}
        </button>
      </form>
    </AuthCard>
  );
}

/* ------------------------------------------------------------------ signup */
const signupSchema = z.object({
  full_name: z.string().trim().min(1, "Enter your name.").max(120),
  email: emailSchema,
  password: passwordSchema,
});
type SignupValues = z.infer<typeof signupSchema>;

export function SignupForm() {
  const router = useRouter();
  const sp = useSearchParams();
  const rawNext = sp.get("next");
  const [error, setError] = useState<unknown>(null);
  const form = useForm<SignupValues>({
    resolver: zodResolver(signupSchema),
    defaultValues: { full_name: "", email: sp.get("email") ?? "", password: "" },
    mode: "onTouched",
  });
  const { register, handleSubmit, formState } = form;
  const password = useWatch({ control: form.control, name: "password" });

  const onSubmit = handleSubmit(async (values) => {
    setError(null);
    try {
      const { data } = await api<User>("/auth/signup", { body: values, noRedirect: true });
      const after = rawNext ? safeNext(rawNext) : null;
      // accepting an invitation verifies the address it was sent to: no separate verify step
      if (data.email_verified || after?.startsWith("/invite")) {
        router.replace(after ?? "/app/onboarding");
        return;
      }
      if (after) localStorage.setItem(AFTER_VERIFY_KEY, after);
      router.replace("/verify-email");
    } catch (e) {
      if (e instanceof ApiError && e.code === "EMAIL_TAKEN") {
        form.setError("email", { type: "server", message: e.message });
        return;
      }
      if (!applyFieldErrors(e, form.setError, ["full_name", "email", "password"])) setError(e);
    }
  });

  const loginHref = rawNext ? `/login?next=${encodeURIComponent(safeNext(rawNext))}` : "/login";
  return (
    <AuthCard
      title="Create your account"
      description="Monitor every client API from one place. Free plan, no card required."
      footer={
        <>
          Already have an account?{" "}
          <Link href={loginHref} className="font-medium text-accent hover:underline">
            Sign in
          </Link>
        </>
      }
    >
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <Field label="Full name" error={formState.errors.full_name?.message}>
          {(p) => <Input {...p} autoComplete="name" autoFocus {...register("full_name")} />}
        </Field>
        <Field label="Work email" error={formState.errors.email?.message}>
          {(p) => <Input {...p} type="email" autoComplete="email" {...register("email")} />}
        </Field>
        <Field label="Password" error={formState.errors.password?.message}>
          {(p) => (
            <>
              <Input {...p} type="password" autoComplete="new-password" {...register("password")} />
              <PasswordChecklist value={password ?? ""} />
            </>
          )}
        </Field>
        <FormError error={error} />
        <Button type="submit" loading={formState.isSubmitting} className="w-full">
          Create account
        </Button>
        <p className="text-center text-[12px] leading-relaxed text-muted">
          By continuing you agree to the{" "}
          <Link href="/terms" className="underline underline-offset-2 hover:text-ink">
            Terms
          </Link>{" "}
          and{" "}
          <Link href="/privacy" className="underline underline-offset-2 hover:text-ink">
            Privacy Policy
          </Link>
          .
        </p>
      </form>
    </AuthCard>
  );
}

/* ------------------------------------------------------------------ forgot password */
const forgotSchema = z.object({ email: emailSchema });

export function ForgotPasswordForm() {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [message, setMessage] = useState<string>("");
  const [error, setError] = useState<unknown>(null);
  const form = useForm<{ email: string }>({ resolver: zodResolver(forgotSchema), defaultValues: { email: "" } });

  const onSubmit = form.handleSubmit(async ({ email }) => {
    setError(null);
    try {
      const r = await api("/auth/forgot-password", { body: { email }, noRedirect: true });
      setMessage(r.message ?? "If an account exists for that email, a reset link is on its way.");
      setSentTo(email.toLowerCase());
    } catch (e) {
      if (!applyFieldErrors(e, form.setError, ["email"])) setError(e);
    }
  });

  if (sentTo) {
    return (
      <AuthCard
        title="Check your email"
        description={message}
        footer={
          <Link href="/login" className="font-medium text-accent hover:underline">
            Back to sign in
          </Link>
        }
      >
        <div className="flex items-start gap-3 rounded-[8px] border border-line bg-bg px-3.5 py-3 text-[13px] text-muted">
          <MailCheck className="mt-0.5 size-4 shrink-0 text-ok" aria-hidden />
          <p>
            We sent instructions to <span className="font-medium text-ink">{sentTo}</span> if it matches an account. The link expires in 1 hour.
          </p>
        </div>
        <DevResetLink email={sentTo} />
        <Button variant="ghost" size="sm" className="mt-4" onClick={() => setSentTo(null)}>
          Use a different email
        </Button>
      </AuthCard>
    );
  }

  return (
    <AuthCard
      title="Reset your password"
      description="Enter the email you sign in with and we'll send you a reset link."
      footer={
        <Link href="/login" className="font-medium text-accent hover:underline">
          Back to sign in
        </Link>
      }
    >
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <Field label="Email" error={form.formState.errors.email?.message}>
          {(p) => <Input {...p} type="email" autoComplete="email" autoFocus {...form.register("email")} />}
        </Field>
        <FormError error={error} />
        <Button type="submit" loading={form.formState.isSubmitting} className="w-full">
          Send reset link
        </Button>
      </form>
    </AuthCard>
  );
}

/** Local development only: surfaces the reset email from the dev mailbox. Renders nothing elsewhere. */
function DevResetLink({ email }: { email: string }) {
  const box = useDevMailbox(email, 4000);
  if (!box.available) return null;
  const mail = box.items.find((m) => m.body_text.includes("/reset-password?token="));
  return <DevHelper title="Development mailbox" empty="No reset email for this address yet." text={mail?.body_text} />;
}

export function DevHelper({ title, empty, text }: { title: string; empty: string; text?: string }) {
  return (
    <div className="mt-4 rounded-[8px] border border-dashed border-line-strong bg-bg px-3.5 py-3">
      <p className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-muted">{title} · local only</p>
      {text ? <Linkified text={text} className="mt-1.5 text-[12.5px] text-ink" /> : <p className="mt-1.5 text-[12.5px] text-muted">{empty}</p>}
    </div>
  );
}

/* ------------------------------------------------------------------ reset password */
const resetSchema = z
  .object({ password: passwordSchema, confirm: z.string() })
  .refine((v) => v.password === v.confirm, { path: ["confirm"], message: "Passwords don't match." });
type ResetValues = z.infer<typeof resetSchema>;

export function ResetPasswordForm() {
  const router = useRouter();
  const token = useSearchParams().get("token");
  const [error, setError] = useState<unknown>(null);
  const form = useForm<ResetValues>({ resolver: zodResolver(resetSchema), defaultValues: { password: "", confirm: "" }, mode: "onTouched" });
  const password = useWatch({ control: form.control, name: "password" });

  if (!token) {
    return (
      <AuthCard title="Reset link missing" description="This page needs the link from your reset email.">
        <ButtonLink href="/forgot-password" className="w-full">
          Request a new link
        </ButtonLink>
      </AuthCard>
    );
  }

  const onSubmit = form.handleSubmit(async ({ password }) => {
    setError(null);
    try {
      await api("/auth/reset-password", { body: { token, password }, noRedirect: true });
      router.replace("/login?reset=1");
    } catch (e) {
      if (!applyFieldErrors(e, form.setError, ["password"])) setError(e);
    }
  });

  const invalid = error instanceof ApiError && error.code === "INVALID_TOKEN";
  return (
    <AuthCard title="Choose a new password" description="Signing in again is required on every device after the change.">
      <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
        <Field label="New password" error={form.formState.errors.password?.message}>
          {(p) => (
            <>
              <Input {...p} type="password" autoComplete="new-password" autoFocus {...form.register("password")} />
              <PasswordChecklist value={password ?? ""} />
            </>
          )}
        </Field>
        <Field label="Confirm password" error={form.formState.errors.confirm?.message}>
          {(p) => <Input {...p} type="password" autoComplete="new-password" {...form.register("confirm")} />}
        </Field>
        <FormError error={error} />
        {invalid && (
          <Link href="/forgot-password" className="inline-flex items-center gap-1 text-[13px] font-medium text-accent hover:underline">
            Request a new reset link <ArrowRight className="size-3.5" />
          </Link>
        )}
        <Button type="submit" loading={form.formState.isSubmitting} className="w-full">
          Update password
        </Button>
      </form>
    </AuthCard>
  );
}
