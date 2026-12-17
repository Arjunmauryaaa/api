"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Building2, XCircle } from "lucide-react";
import { api, ApiError } from "@/lib/api";
import type { User } from "@/lib/types";
import { fmtDate } from "@/lib/format";
import { Button, ButtonLink } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { FormError } from "@/components/app/ui";
import { AuthCard, AuthLoading, Notice } from "./auth-ui";
import { AFTER_VERIFY_KEY, WS_KEY } from "./hooks";
import { InfoList, ROLE_INFO } from "./shared";

type Preview = { workspace_name: string; email: string; role: string; expires_at: string };

export function InviteView() {
  const token = useSearchParams().get("token");
  if (!token) {
    return (
      <AuthCard title="Invitation link missing" description="Open the link from your invitation email, or ask your team to send a new one.">
        <ButtonLink href="/login" variant="secondary" className="w-full">
          Go to sign in
        </ButtonLink>
      </AuthCard>
    );
  }
  return <InviteWithToken token={token} />;
}

function InviteWithToken({ token }: { token: string }) {
  const router = useRouter();
  const toast = useToast();
  const [state, setState] = useState<{ loading: boolean; preview?: Preview; error?: unknown; user?: User | null }>({ loading: true });
  const [accepting, setAccepting] = useState(false);
  const [error, setError] = useState<unknown>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      let preview: Preview;
      try {
        preview = (await api<Preview>(`/invitations/${encodeURIComponent(token)}`, { noRedirect: true })).data;
      } catch (e) {
        if (alive) setState({ loading: false, error: e });
        return;
      }
      let user: User | null = null;
      try {
        user = (await api<User>("/auth/me", { noRedirect: true })).data;
      } catch {
        user = null;
      }
      if (alive) setState({ loading: false, preview, user });
    })();
    return () => {
      alive = false;
    };
  }, [token]);

  const here = `/invite?token=${encodeURIComponent(token)}`;

  if (state.loading) {
    return (
      <AuthCard title="Workspace invitation">
        <AuthLoading label="Checking your invitation…" />
      </AuthCard>
    );
  }
  if (!state.preview) {
    return (
      <AuthCard title="This invitation can't be used" description="Invitations expire after 7 days and work once.">
        <div className="flex items-start gap-2.5 text-[13.5px] text-ink">
          <XCircle className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden />
          <p>{state.error instanceof Error ? state.error.message : "This invitation is invalid or has expired."}</p>
        </div>
        <p className="mt-3 text-[13px] text-muted">Ask the person who invited you to send a new invitation.</p>
      </AuthCard>
    );
  }

  const p = state.preview;
  const user = state.user;
  const mismatch = !!user && user.email.toLowerCase() !== p.email.toLowerCase();
  const role = ROLE_INFO[p.role];

  const accept = async () => {
    setAccepting(true);
    setError(null);
    try {
      const r = await api<{ workspace_id: string }>(`/invitations/${encodeURIComponent(token)}/accept`, { method: "POST", noRedirect: true });
      localStorage.setItem(WS_KEY, r.data.workspace_id);
      toast({ kind: "success", title: `Welcome to ${p.workspace_name}` });
      // Full reload so the dashboard session loads the newly joined workspace.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.href = "/app/overview";
    } catch (e) {
      if (e instanceof ApiError && e.code === "EMAIL_NOT_VERIFIED") {
        localStorage.setItem(AFTER_VERIFY_KEY, here);
        router.replace("/verify-email");
        return;
      }
      setError(e);
      setAccepting(false);
    }
  };

  const switchAccount = async () => {
    try {
      await api("/auth/logout", { method: "POST", noRedirect: true });
    } finally {
      router.replace(`/login?next=${encodeURIComponent(here)}&email=${encodeURIComponent(p.email)}`);
    }
  };

  return (
    <AuthCard
      title={
        <span className="flex items-center gap-2.5">
          <span className="grid size-8 place-items-center rounded-[8px] border border-line bg-bg" aria-hidden>
            <Building2 className="size-4 text-muted" />
          </span>
          Join {p.workspace_name}
        </span>
      }
      description="You've been invited to collaborate on this workspace."
    >
      <InfoList
        className="-mt-2"
        items={[
          { label: "Invited email", value: p.email },
          { label: "Role", value: role ? role.label : p.role },
          { label: "Expires", value: fmtDate(p.expires_at) },
        ]}
      />
      {role && <p className="mt-3 text-[12.5px] leading-relaxed text-muted">{role.text}</p>}

      <div className="mt-5 flex flex-col gap-2">
        {user ? (
          mismatch ? (
            <>
              <Notice tone="warn">
                You&apos;re signed in as <span className="font-medium">{user.email}</span>, but this invitation is for{" "}
                <span className="font-medium">{p.email}</span>.
              </Notice>
              <Button onClick={switchAccount} className="mt-1 w-full">
                Sign in as {p.email}
              </Button>
            </>
          ) : (
            <>
              <p className="text-[12.5px] text-muted">
                Signed in as <span className="font-medium text-ink">{user.email}</span>
              </p>
              <Button onClick={accept} loading={accepting} className="w-full">
                Accept invitation
              </Button>
            </>
          )
        ) : (
          <>
            <ButtonLink href={`/signup?next=${encodeURIComponent(here)}&email=${encodeURIComponent(p.email)}`} className="w-full">
              Create an account to join
            </ButtonLink>
            <ButtonLink href={`/login?next=${encodeURIComponent(here)}&email=${encodeURIComponent(p.email)}`} variant="secondary" className="w-full">
              I already have an account
            </ButtonLink>
          </>
        )}
        <FormError error={error} />
      </div>
    </AuthCard>
  );
}
