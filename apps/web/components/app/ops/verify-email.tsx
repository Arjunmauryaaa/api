"use client";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, ExternalLink, Mail, XCircle } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { User } from "@/lib/types";
import { Button, ButtonLink } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { FormError } from "@/components/app/ui";
import { AuthCard, AuthLoading } from "./auth-ui";
import { AFTER_VERIFY_KEY, safeNext, useDevMailbox } from "./hooks";

function destinationFor(user: User | null) {
  const stored = typeof window !== "undefined" ? localStorage.getItem(AFTER_VERIFY_KEY) : null;
  if (stored) return safeNext(stored);
  return user && user.workspaces.length ? "/app/overview" : "/app/onboarding";
}

export function VerifyEmail() {
  const token = useSearchParams().get("token");
  return token ? <ConfirmToken token={token} /> : <CheckInbox />;
}

/* ------------------------------------------------------------------ ?token= */
function ConfirmToken({ token }: { token: string }) {
  const router = useRouter();
  const ran = useRef(false);
  const [state, setState] = useState<{ phase: "verifying" | "done" | "error"; error?: unknown; user?: User | null }>({ phase: "verifying" });

  useEffect(() => {
    // Tokens are single-use: guard against the dev double-invoke of effects.
    if (ran.current) return;
    ran.current = true;
    (async () => {
      try {
        await api("/auth/verify-email", { body: { token }, noRedirect: true });
      } catch (e) {
        setState({ phase: "error", error: e });
        return;
      }
      let user: User | null = null;
      try {
        user = (await api<User>("/auth/me", { noRedirect: true })).data;
      } catch {
        user = null;
      }
      setState({ phase: "done", user });
    })();
  }, [token]);

  const dest = state.phase === "done" ? destinationFor(state.user ?? null) : "/app/overview";
  const signedIn = state.phase === "done" && !!state.user;

  useEffect(() => {
    if (!signedIn) return;
    const t = setTimeout(() => {
      localStorage.removeItem(AFTER_VERIFY_KEY);
      router.replace(dest);
    }, 1400);
    return () => clearTimeout(t);
  }, [signedIn, dest, router]);

  if (state.phase === "verifying") {
    return (
      <AuthCard title="Verifying your email">
        <AuthLoading label="Confirming your link…" />
      </AuthCard>
    );
  }
  if (state.phase === "error") {
    return (
      <AuthCard title="This link didn't work" description="Verification links expire after 48 hours and can be used once.">
        <div className="flex items-start gap-2.5 text-[13.5px] text-ink">
          <XCircle className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden />
          <p>{state.error instanceof Error ? state.error.message : "This link is invalid or has expired."}</p>
        </div>
        <ButtonLink href="/verify-email" className="mt-5 w-full">
          Send a new link
        </ButtonLink>
      </AuthCard>
    );
  }
  return (
    <AuthCard title="Email verified" description={signedIn ? "Taking you to your workspace…" : "Sign in to continue."}>
      <div className="flex items-center gap-2.5 text-[13.5px] text-ink">
        <CheckCircle2 className="size-4 shrink-0 text-ok" aria-hidden />
        Your email address is confirmed.
      </div>
      {signedIn ? (
        <ButtonLink href={dest} className="mt-5 w-full" onClick={() => localStorage.removeItem(AFTER_VERIFY_KEY)}>
          Continue
        </ButtonLink>
      ) : (
        <ButtonLink href={`/login?next=${encodeURIComponent(dest)}`} className="mt-5 w-full">
          Sign in
        </ButtonLink>
      )}
    </AuthCard>
  );
}

/* ------------------------------------------------------------------ no token: check inbox */
function CheckInbox() {
  const router = useRouter();
  const toast = useToast();
  const [me, setMe] = useState<{ loading: boolean; user?: User; error?: unknown }>({ loading: true });
  const [sending, setSending] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const load = useCallback(async () => {
    try {
      const u = (await api<User>("/auth/me", { noRedirect: true })).data;
      setMe({ loading: false, user: u });
      return u;
    } catch (e) {
      setMe({ loading: false, error: e });
      return null;
    }
  }, []);

  useEffect(() => {
    let alive = true;
    api<User>("/auth/me", { noRedirect: true })
      .then((r) => alive && setMe({ loading: false, user: r.data }))
      .catch((e) => alive && setMe({ loading: false, error: e }));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  if (me.loading) {
    return (
      <AuthCard title="Verify your email">
        <AuthLoading label="Loading…" />
      </AuthCard>
    );
  }
  if (!me.user) {
    const unauth = me.error instanceof ApiError && me.error.status === 401;
    return (
      <AuthCard
        title="Verify your email"
        description={unauth ? "Sign in to resend your verification email, or open the link we emailed you." : undefined}
      >
        {!unauth && <FormError error={me.error} />}
        <ButtonLink href="/login?next=/verify-email" className="mt-1 w-full">
          Sign in
        </ButtonLink>
      </AuthCard>
    );
  }

  const user = me.user;
  if (user.email_verified) {
    const dest = destinationFor(user);
    return (
      <AuthCard title="You're verified" description="Your email address is already confirmed.">
        <ButtonLink href={dest} className="w-full" onClick={() => localStorage.removeItem(AFTER_VERIFY_KEY)}>
          Continue
        </ButtonLink>
      </AuthCard>
    );
  }

  const resend = async () => {
    setSending(true);
    setError(null);
    try {
      const r = await api("/auth/resend-verification", { method: "POST", noRedirect: true });
      toast({ kind: "success", title: r.message ?? "Verification email sent." });
      setCooldown(30);
    } catch (e) {
      setError(e);
    } finally {
      setSending(false);
    }
  };

  const recheck = async () => {
    setChecking(true);
    const u = await load();
    setChecking(false);
    if (u?.email_verified) {
      const dest = destinationFor(u);
      localStorage.removeItem(AFTER_VERIFY_KEY);
      router.replace(dest);
    } else if (u) {
      toast({ kind: "info", title: "Not verified yet", description: "Open the link in the email we sent you." });
    }
  };

  const signOut = async () => {
    try {
      await api("/auth/logout", { method: "POST", noRedirect: true });
    } finally {
      router.replace("/login");
    }
  };

  return (
    <AuthCard
      title="Check your inbox"
      description={
        <>
          We sent a verification link to <span className="font-medium text-ink">{user.email}</span>. Open it to activate your account.
        </>
      }
      footer={
        <>
          Wrong account?{" "}
          <button onClick={signOut} className="font-medium text-accent hover:underline">
            Sign out
          </button>
        </>
      }
    >
      <div className="flex items-start gap-3 rounded-[8px] border border-line bg-bg px-3.5 py-3 text-[13px] text-muted">
        <Mail className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden />
        <p>The link expires in 48 hours. If it isn&apos;t there in a minute, check spam or send a new one.</p>
      </div>
      <div className="mt-5 flex flex-col gap-2">
        <Button onClick={recheck} loading={checking} className="w-full">
          I&apos;ve verified, continue
        </Button>
        <Button variant="secondary" onClick={resend} loading={sending} disabled={cooldown > 0} className="w-full">
          {cooldown > 0 ? `Resend available in ${cooldown}s` : "Resend email"}
        </Button>
      </div>
      {error ? (
        <div className="mt-3">
          <FormError error={error} />
        </div>
      ) : null}
      <DevVerifyLink email={user.email} />
    </AuthCard>
  );
}

/** Local development only (GET /dev/mailbox 404s elsewhere): surfaces the newest verification link. */
function DevVerifyLink({ email }: { email: string }) {
  const box = useDevMailbox(email, 5000);
  if (!box.available) return null;
  const mail = box.items.find((m) => /\/verify-email\?token=/.test(m.body_text));
  const token = mail?.body_text.match(/\/verify-email\?token=([A-Za-z0-9_\-.~%]+)/)?.[1];
  return (
    <div className="mt-5 rounded-[8px] border border-dashed border-line-strong bg-bg px-3.5 py-3">
      <p className="text-[11.5px] font-semibold uppercase tracking-[0.06em] text-muted">Development mailbox · local only</p>
      {token ? (
        <>
          <p className="mt-1.5 text-[12.5px] text-muted">
            No SMTP locally. Latest email: <span className="text-ink">{mail?.subject}</span>
          </p>
          <Link
            href={`/verify-email?token=${token}`}
            className="mt-1.5 inline-flex max-w-full items-center gap-1 break-all font-mono text-[12px] text-accent hover:underline"
          >
            /verify-email?token={token.slice(0, 12)}… <ExternalLink className="size-3 shrink-0" aria-hidden />
          </Link>
        </>
      ) : (
        <p className="mt-1.5 text-[12.5px] text-muted">No verification email for {email} yet.</p>
      )}
    </div>
  );
}
