"use client";
/** Sidebar for Simple mode: five main places, a "More" group, and the two add actions up front. */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { Activity, BarChart3, Building2, ChartNoAxesCombined, ChevronDown, CreditCard, FolderKanban, Home, Inbox, Plug, Plus, Settings, Siren, Upload, Users } from "lucide-react";
import { useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import type { Incident } from "@/lib/types";
import { useSession } from "@/components/app/session";

const MAIN = [
  { href: "/app/overview", label: "Home", icon: Home },
  { href: "/app/clients", label: "Clients", icon: Building2 },
  { href: "/app/monitors", label: "APIs", icon: Activity },
  { href: "/app/incidents", label: "Problems", icon: Siren, badge: true },
  { href: "/app/reports", label: "Reports", icon: BarChart3 },
] as const;

const MORE = [
  { href: "/app/projects", label: "Apps", icon: FolderKanban },
  { href: "/app/analytics", label: "Analytics", icon: ChartNoAxesCombined },
  { href: "/app/integrations", label: "Alerts & integrations", icon: Plug },
  { href: "/app/team", label: "Team", icon: Users },
  { href: "/app/billing", label: "Billing", icon: CreditCard },
  { href: "/app/settings", label: "Settings", icon: Settings },
  ...(process.env.NODE_ENV === "development" ? [{ href: "/app/dev-mailbox", label: "Dev mailbox", icon: Inbox }] : []),
];

function isActive(pathname: string, href: string) {
  if (href === "/app/monitors") return pathname === href || (pathname.startsWith(href + "/") && !pathname.startsWith("/app/monitors/new") && !pathname.startsWith("/app/monitors/import"));
  return pathname === href || pathname.startsWith(href + "/");
}

export function SimpleSideNav({ onNavigate, variant = "desktop" }: { onNavigate?: () => void; variant?: "desktop" | "mobile" }) {
  const pathname = usePathname();
  const reduce = useReducedMotion();
  const { can } = useSession();
  const ongoing = useApi<Incident[]>("/incidents", { status: "active", page_size: 1 }, { refreshMs: 60000 });
  const problems = ongoing.meta?.total ?? 0;
  const moreActive = MORE.some((m) => isActive(pathname, m.href));
  const [moreOpen, setMoreOpen] = useState(moreActive);
  const open = moreOpen || moreActive;

  const item = (it: { href: string; label: string; icon: typeof Home }, badge?: number) => {
    const active = isActive(pathname, it.href);
    const Icon = it.icon;
    return (
      <Link
        key={it.href}
        href={it.href}
        onClick={onNavigate}
        aria-current={active ? "page" : undefined}
        className={cn(
          "group relative flex h-10 items-center gap-3 rounded-[9px] px-3 text-[14.5px] font-medium transition-colors duration-150",
          active ? "text-white" : "text-side-muted hover:bg-white/[0.04] hover:text-side-ink",
        )}
      >
        {active && (
          <motion.span layoutId={`snav-active-${variant}`} className="side-active absolute inset-0 rounded-[9px]" transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 480, damping: 38 }} />
        )}
        <Icon className={cn("relative size-[18px]", active && "text-[#b7c5ff]")} aria-hidden />
        <span className="relative">{it.label}</span>
        {badge ? (
          <span className="relative ml-auto rounded-full bg-bad px-2 text-[12px] font-semibold leading-5 text-white" aria-label={`${badge} ongoing`}>
            {badge}
          </span>
        ) : null}
      </Link>
    );
  };

  return (
    <nav aria-label="Main" className="flex flex-col gap-0.5 px-3">
      {can("manage") && (
        <div className="mb-3 flex flex-col gap-2">
          <Link href="/app/monitors/new" onClick={onNavigate} className="btn-press flex h-10 items-center justify-center gap-2 rounded-[9px] bg-accent text-[14px] font-semibold text-white shadow-[0_6px_16px_-6px_rgb(56_89_214/0.8)] hover:bg-accent-hover">
            <Plus className="size-4" aria-hidden /> Add an API
          </Link>
          <Link href="/app/monitors/import" onClick={onNavigate} className="flex h-9 items-center justify-center gap-2 rounded-[9px] border border-white/[0.1] text-[13.5px] font-medium text-side-ink hover:bg-white/[0.05]">
            <Upload className="size-4" aria-hidden /> Import APIs
          </Link>
        </div>
      )}
      {MAIN.map((it) => item(it, "badge" in it ? problems : undefined))}
      <div className="mx-1 my-2 h-px bg-gradient-to-r from-transparent via-white/[0.09] to-transparent" />
      <button
        type="button"
        onClick={() => setMoreOpen((o) => !o)}
        aria-expanded={open}
        className="flex h-9 items-center gap-3 rounded-[9px] px-3 text-[13.5px] font-medium text-side-muted hover:text-side-ink"
      >
        <ChevronDown className={cn("size-4 transition-transform", open && "rotate-180")} aria-hidden /> More
      </button>
      {open && <div className="flex flex-col gap-0.5">{MORE.map((it) => item(it))}</div>}
    </nav>
  );
}
