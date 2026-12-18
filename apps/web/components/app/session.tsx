"use client";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, ApiError, setApiWorkspace } from "@/lib/api";
import { setDisplayTimezone } from "@/lib/format";
import type { Role, User, Workspace } from "@/lib/types";

const RANK: Record<Role, number> = { viewer: 0, member: 1, admin: 2, owner: 3 };
/** Mirrors app/core/permissions.py: UI hides what the backend would refuse anyway. */
const NEED: Record<string, Role> = {
  read: "viewer",
  "monitor.run": "member",
  "incident.update": "member",
  manage: "admin",
  "baseline.update": "admin",
  "members.manage": "admin",
  "workspace.settings": "admin",
  billing: "owner",
  "audit.read": "admin",
};

type Session = {
  user: User;
  workspace: Workspace;
  can: (perm: keyof typeof NEED | string) => boolean;
  switchWorkspace: (id: string) => void;
  refresh: () => Promise<void>;
};

const Ctx = createContext<Session | null>(null);
const TZ_KEY = "pb_tz_detected:";

/**
 * New accounts start on UTC. The first time a user signs in on a browser, save the browser's time zone
 * (once per user and browser, so a later deliberate choice of UTC in settings is never overwritten here).
 */
async function detectTimezone(me: User): Promise<User> {
  if (typeof window === "undefined") return me;
  try {
    if (localStorage.getItem(TZ_KEY + me.id)) return me;
    localStorage.setItem(TZ_KEY + me.id, "1");
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!zone || zone === "UTC" || (me.timezone && me.timezone !== "UTC")) return me;
    return (await api<User>("/auth/me", { method: "PATCH", body: { timezone: zone } })).data;
  } catch {
    return me; // never block sign-in on this
  }
}
const WS_KEY = "pb_workspace";

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();
  const [user, setUser] = useState<User | null>(null);
  const [workspace, setWorkspace] = useState<Workspace | null>(null);
  const [error, setError] = useState<string | null>(null);
  const onboarding = pathname.startsWith("/app/onboarding");

  const load = useCallback(async () => {
    try {
      const me = (await api<User>("/auth/me")).data;
      if (!me.email_verified) {
        router.replace("/verify-email");
        return;
      }
      const detected = await detectTimezone(me);
      setUser(detected);
      setDisplayTimezone(detected.timezone);
      if (!me.workspaces.length) {
        setWorkspace(null);
        if (!onboarding) router.replace("/app/onboarding");
        return;
      }
      const stored = typeof window !== "undefined" ? localStorage.getItem(WS_KEY) : null;
      const pick =
        me.workspaces.find((w) => w.id === stored) ??
        me.workspaces.find((w) => w.id === me.last_workspace_id) ??
        me.workspaces[0];
      setApiWorkspace(pick.id);
      const ws = (await api<Workspace>(`/workspaces/${pick.id}`)).data;
      localStorage.setItem(WS_KEY, ws.id);
      // Times use the user's own zone; a user still on the UTC default follows the company's zone.
      if (detected.timezone === "UTC" && ws.timezone) setDisplayTimezone(ws.timezone);
      setWorkspace(ws);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return; // api() redirects to /login
      setError(e instanceof Error ? e.message : "Something went wrong");
    }
  }, [router, onboarding]);

  useEffect(() => {
    // load() is async: it only sets state after awaiting the API, never synchronously.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  const switchWorkspace = useCallback((id: string) => {
    localStorage.setItem(WS_KEY, id);
    setApiWorkspace(id);
    // Full reload so every view refetches with the new tenant context and no stale data remains.
    window.location.href = "/app/overview";
  }, []);

  const value = useMemo<Session | null>(() => {
    if (!user || !workspace) return null;
    return {
      user,
      workspace,
      can: (perm) => RANK[workspace.role] >= RANK[NEED[perm] ?? "owner"],
      switchWorkspace,
      refresh: load,
    };
  }, [user, workspace, switchWorkspace, load]);

  if (error) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="max-w-sm text-center">
          <p className="text-sm font-medium text-ink">We couldn&apos;t load your workspace.</p>
          <p className="mt-1 text-[13px] text-muted">{error}</p>
          <button onClick={() => { setError(null); load(); }} className="mt-4 text-sm font-medium text-accent hover:underline">
            Try again
          </button>
        </div>
      </div>
    );
  }
  if (onboarding && user && !workspace) {
    return <OnboardingCtx.Provider value={{ user, reload: load }}>{children}</OnboardingCtx.Provider>;
  }
  if (!value) {
    return (
      <div className="flex min-h-screen items-center justify-center" aria-busy>
        <div className="flex items-center gap-3 text-[13px] text-muted">
          <span className="skeleton size-4 rounded-full" /> Loading your workspace…
        </div>
      </div>
    );
  }
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession() {
  const s = useContext(Ctx);
  if (!s) throw new Error("useSession must be used inside the app shell");
  return s;
}

export const OnboardingCtx = createContext<{ user: User; reload: () => Promise<void> } | null>(null);
