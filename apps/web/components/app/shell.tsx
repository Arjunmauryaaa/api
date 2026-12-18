"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Activity,
  BarChart3,
  Building2,
  ChartNoAxesCombined,
  Check,
  ChevronsUpDown,
  CreditCard,
  FileText,
  FolderKanban,
  HelpCircle,
  Inbox,
  LayoutDashboard,
  LogOut,
  Menu,
  Plug,
  Plus,
  Search,
  Settings,
  Siren,
  Users,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { SITE } from "@/lib/site";
import { useSession } from "./session";
import { CommandPalette } from "./command-palette";
import { PageTransition } from "@/components/motion/page-transition";
import { ViewModeProvider, ViewModeSwitch, useViewMode } from "./view-mode";
import { SimpleSideNav } from "./simple/nav";
import { WelcomeTour } from "./simple/tour";

const NAV = [
  { href: "/app/overview", label: "Overview", icon: LayoutDashboard },
  { href: "/app/analytics", label: "Analytics", icon: ChartNoAxesCombined },
  { sep: true },
  { href: "/app/clients", label: "Clients", icon: Building2 },
  { href: "/app/projects", label: "Projects", icon: FolderKanban },
  { href: "/app/monitors", label: "Monitors", icon: Activity },
  { href: "/app/incidents", label: "Incidents", icon: Siren },
  { href: "/app/reports", label: "Reports", icon: BarChart3 },
  { sep: true },
  { href: "/app/integrations", label: "Integrations", icon: Plug },
  { href: "/app/team", label: "Team", icon: Users },
  { href: "/app/billing", label: "Billing", icon: CreditCard },
  { href: "/app/settings", label: "Settings", icon: Settings },
  // Dev-only helper to read verification / invite emails without SMTP.
  ...(process.env.NODE_ENV === "development" ? ([{ sep: true }, { href: "/app/dev-mailbox", label: "Dev mailbox", icon: Inbox, dev: true }] as const) : []),
] as const;

export function Logo({ dark }: { dark?: boolean }) {
  return (
    <span className="flex items-center gap-2">
      <span
        className={cn(
          "relative grid size-7 place-items-center rounded-[8px]",
          dark ? "bg-gradient-to-br from-[#5574ea] to-accent shadow-[0_0_0_1px_rgb(255_255_255/0.12)_inset,0_6px_16px_-4px_rgb(56_89_214/0.8)]" : "bg-gradient-to-br from-[#2a3040] to-ink shadow-[0_4px_12px_-4px_rgb(23_26_34/0.5)]",
        )}
        aria-hidden
      >
        <svg viewBox="0 0 20 20" className="size-4" fill="none" stroke="white" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 11h3.5l2-5 3 9 2.5-6 1.5 2H18" />
        </svg>
      </span>
      <span className={cn("text-[15px] font-semibold tracking-tight", dark ? "text-side-ink" : "text-ink")}>{SITE.name}</span>
    </span>
  );
}

function SideNav({ onNavigate, variant = "desktop" }: { onNavigate?: () => void; variant?: "desktop" | "mobile" }) {
  const { mode } = useViewMode();
  if (mode === "simple") return <SimpleSideNav onNavigate={onNavigate} variant={variant} />;
  return <DetailedSideNav onNavigate={onNavigate} variant={variant} />;
}

function DetailedSideNav({ onNavigate, variant = "desktop" }: { onNavigate?: () => void; variant?: "desktop" | "mobile" }) {
  const pathname = usePathname();
  const reduce = useReducedMotion();
  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5 px-3">
      {NAV.map((item, i) =>
        "sep" in item ? (
          <div key={i} className="mx-1 my-2 h-px bg-gradient-to-r from-transparent via-white/[0.09] to-transparent" />
        ) : (
          (() => {
            const active = pathname === item.href || pathname.startsWith(item.href + "/");
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={onNavigate}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "group relative flex h-9 items-center gap-2.5 rounded-[8px] px-2.5 text-[13.5px] font-medium transition-colors duration-150",
                  active ? "text-white" : "text-side-muted hover:text-side-ink hover:bg-white/[0.04]",
                )}
              >
                {active && (
                  <motion.span
                    layoutId={`nav-active-${variant}`}
                    className="side-active absolute inset-0 rounded-[8px]"
                    transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 480, damping: 38 }}
                  >
                    <span className="absolute inset-y-2 -left-3 w-[3px] rounded-r-full bg-[#8da3ff] shadow-[0_0_12px_2px_rgb(111_140_255/0.7)]" />
                  </motion.span>
                )}
                <Icon
                  className={cn("relative size-4 transition-transform duration-200 group-hover:scale-110", active && "text-[#b7c5ff] drop-shadow-[0_0_6px_rgb(111_140_255/0.7)]")}
                  aria-hidden
                />
                <span className="relative">{item.label}</span>
                {"dev" in item && <span className="relative ml-auto rounded bg-white/[0.08] px-1.5 text-[10px] font-semibold uppercase tracking-wide text-side-muted">dev</span>}
              </Link>
            );
          })()
        ),
      )}
    </nav>
  );
}

function WorkspaceSwitcher() {
  const { user, workspace, switchWorkspace } = useSession();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  const initials = workspace.name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        className="surface-elevated flex h-9 items-center gap-2 rounded-[9px] border border-line pl-1.5 pr-2 text-left transition-all hover:-translate-y-px hover:border-line-strong hover:shadow-[var(--shadow-lift)]"
      >
        <span className="grid size-6 place-items-center rounded-[6px] bg-gradient-to-br from-accent to-[#6f8cff] text-[11px] font-semibold text-white shadow-[0_2px_6px_-1px_rgb(56_89_214/0.6)]">{initials}</span>
        <span className="hidden max-w-[160px] truncate text-[13px] font-medium text-ink sm:block">{workspace.name}</span>
        <span className="hidden sm:inline rounded bg-bg px-1.5 text-[11px] font-medium text-muted">{workspace.plan_name}</span>
        <ChevronsUpDown className="size-3.5 text-muted" aria-hidden />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98, transition: { duration: 0.1 } }}
            transition={{ type: "spring", stiffness: 500, damping: 34 }}
            style={{ transformOrigin: "top left" }}
            className="absolute left-0 top-11 z-50 w-72 rounded-[12px] border border-line bg-surface/95 p-1.5 shadow-[0_24px_60px_-20px_rgb(18_23_37/0.4)] backdrop-blur"
          >
            <p className="px-2 pb-1 pt-1 text-[11px] font-medium uppercase tracking-wide text-muted">Workspaces</p>
            {user.workspaces.map((w) => (
              <button
                key={w.id}
                role="menuitem"
                onClick={() => (w.id === workspace.id ? setOpen(false) : switchWorkspace(w.id))}
                className="flex w-full items-center gap-2 rounded-[7px] px-2 py-1.5 text-left text-[13px] hover:bg-bg"
              >
                <span className="grid size-6 place-items-center rounded-[6px] bg-bg text-[11px] font-semibold text-muted">
                  {w.name.slice(0, 1).toUpperCase()}
                </span>
                <span className="flex-1 truncate">{w.name}</span>
                <span className="text-[11px] capitalize text-muted">{w.role}</span>
                {w.id === workspace.id && <Check className="size-3.5 text-accent" aria-label="Current" />}
              </button>
            ))}
            <div className="my-1 h-px bg-line" />
            <Link role="menuitem" href="/app/onboarding?new=1" className="flex items-center gap-2 rounded-[7px] px-2 py-1.5 text-[13px] hover:bg-bg">
              <Plus className="size-3.5" /> Create workspace
            </Link>
            <Link role="menuitem" href="/app/settings" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-[7px] px-2 py-1.5 text-[13px] hover:bg-bg">
              <Settings className="size-3.5" /> Workspace settings
            </Link>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function UserMenu() {
  const { user } = useSession();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);
  const initials = user.full_name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Account menu"
        className="grid size-8 place-items-center rounded-full bg-gradient-to-br from-[#2d3548] to-ink text-[12px] font-semibold text-white shadow-[0_0_0_2px_#fff,0_0_0_3px_rgb(56_89_214/0.25),0_4px_10px_-2px_rgb(23_26_34/0.4)] transition-transform hover:scale-105"
      >
        {initials}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            initial={{ opacity: 0, y: -6, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -4, scale: 0.98, transition: { duration: 0.1 } }}
            transition={{ type: "spring", stiffness: 500, damping: 34 }}
            style={{ transformOrigin: "top right" }}
            className="absolute right-0 top-10 z-50 w-60 rounded-[12px] border border-line bg-surface/95 p-1.5 shadow-[0_24px_60px_-20px_rgb(18_23_37/0.4)] backdrop-blur"
          >
            <div className="px-2 py-1.5">
              <p className="truncate text-[13px] font-medium">{user.full_name}</p>
              <p className="truncate text-[12px] text-muted">{user.email}</p>
            </div>
            <div className="my-1 h-px bg-line" />
            <Link role="menuitem" href="/app/settings?tab=profile" onClick={() => setOpen(false)} className="flex items-center gap-2 rounded-[7px] px-2 py-1.5 text-[13px] hover:bg-bg">
              <Settings className="size-3.5" /> Profile & security
            </Link>
            <button
              role="menuitem"
              onClick={async () => {
                await api("/auth/logout", { method: "POST", noRedirect: true }).catch(() => {});
                localStorage.removeItem("pb_workspace");
                router.replace("/login");
              }}
              className="flex w-full items-center gap-2 rounded-[7px] px-2 py-1.5 text-left text-[13px] hover:bg-bg"
            >
              <LogOut className="size-3.5" /> Sign out
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user } = useSession();
  return (
    <ViewModeProvider userId={user.id}>
      <AppShellInner>{children}</AppShellInner>
      <WelcomeTour userId={user.id} />
    </ViewModeProvider>
  );
}

function AppShellInner({ children }: { children: React.ReactNode }) {
  const { mode } = useViewMode();
  const [drawer, setDrawer] = useState(false);
  const [palette, setPalette] = useState(false);
  const reduce = useReducedMotion();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPalette((p) => !p);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="relative flex min-h-screen">
      <div aria-hidden className="app-backdrop pointer-events-none fixed inset-0 -z-10" />
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[200] focus:rounded focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      {/* Desktop sidebar: fixed to the viewport so it always spans the full height; the spacer reserves its width. */}
      <div aria-hidden className="hidden w-[248px] shrink-0 lg:block" />
      <aside className="side-surface fixed inset-y-0 left-0 z-30 hidden w-[248px] border-r border-white/[0.04] lg:block">
        <div className="flex h-full flex-col overflow-y-auto">
          <div className="flex h-16 items-center px-5">
            <Link href="/app/overview" aria-label="Overview"><Logo dark /></Link>
          </div>
          <SideNav />
          <SideFooter />
        </div>
      </aside>

      {/* Mobile drawer */}
      <AnimatePresence>
        {drawer && (
          <div className="fixed inset-0 z-[80] lg:hidden">
            <motion.div className="absolute inset-0 bg-[#0d1220]/50 backdrop-blur-[3px]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setDrawer(false)} />
            <motion.aside
              className="side-surface absolute inset-y-0 left-0 flex w-[264px] flex-col shadow-[24px_0_60px_-20px_rgb(0_0_0/0.5)]"
              initial={reduce ? { opacity: 0 } : { x: -280 }}
              animate={reduce ? { opacity: 1 } : { x: 0 }}
              exit={reduce ? { opacity: 0 } : { x: -280 }}
              transition={reduce ? { duration: 0.15 } : { type: "spring", stiffness: 420, damping: 40 }}
              aria-label="Navigation"
            >
              <div className="flex h-16 items-center justify-between px-5">
                <Logo dark />
                <button onClick={() => setDrawer(false)} className="text-side-muted hover:text-white" aria-label="Close navigation">
                  <X className="size-5" />
                </button>
              </div>
              <SideNav onNavigate={() => setDrawer(false)} variant="mobile" />
              <SideFooter />
            </motion.aside>
          </div>
        )}
      </AnimatePresence>

      <div className="relative flex min-w-0 flex-1 flex-col">
        <header className="glass-bar sticky top-0 z-40 flex h-16 items-center gap-2 px-3 sm:gap-3 sm:px-6">
          <button onClick={() => setDrawer(true)} className="rounded-md p-1.5 text-muted hover:bg-surface hover:text-ink lg:hidden" aria-label="Open navigation">
            <Menu className="size-5" />
          </button>
          <WorkspaceSwitcher />
          <ViewModeSwitch className="ml-auto sm:ml-2" data-tour="view-switch" />
          <button
            onClick={() => setPalette(true)}
            className="group surface-elevated flex h-9 w-9 shrink-0 items-center sm:ml-auto gap-2 rounded-[9px] border border-line px-2.5 text-[13px] text-muted transition-all hover:-translate-y-px hover:border-[#c9d3f5] hover:shadow-[0_0_0_3px_rgb(56_89_214/0.08),var(--shadow-lift)] sm:w-56 xl:w-72"
            aria-label="Search (Ctrl+K)"
          >
            <Search className="size-4 shrink-0 transition-colors group-hover:text-accent" aria-hidden />
            <span className="hidden flex-1 text-left sm:inline">{mode === "simple" ? "Search clients, APIs…" : "Search clients, monitors…"}</span>
            <kbd className="hidden rounded-[5px] border border-line bg-bg px-1.5 font-mono text-[11px] shadow-[inset_0_-1px_0_rgb(23_26_34/0.08)] sm:inline">Ctrl K</kbd>
          </button>
          <Link href="/docs" target="_blank" className="hidden rounded-md p-1.5 text-muted hover:bg-surface hover:text-ink sm:block" aria-label="Help and documentation">
            <HelpCircle className="size-5" />
          </Link>
          <UserMenu />
        </header>
        <main id="main" className="mx-auto w-full max-w-[1440px] flex-1 px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          <PageTransition>{children}</PageTransition>
        </main>
      </div>
      <CommandPalette open={palette} onClose={() => setPalette(false)} />
    </div>
  );
}

/** Sidebar footer: live indicator for the check scheduler. */
function SideFooter() {
  return (
    <div className="mt-auto p-3">
      <div className="rounded-[10px] border border-white/[0.06] bg-white/[0.03] px-3 py-2.5">
        <p className="flex items-center gap-2 text-[12px] font-medium text-side-ink">
          <span className="dot-ping size-1.5 rounded-full bg-[#3ccf9f] text-[#3ccf9f]" aria-hidden />
          Checks running
        </p>
        <p className="mt-0.5 text-[11.5px] leading-relaxed text-side-muted">From a single monitoring region.</p>
      </div>
    </div>
  );
}

export { FileText };
