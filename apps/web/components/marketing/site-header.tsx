"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight, ArrowUpRight, ChevronDown, Menu, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { TOOLS } from "@/lib/tools/registry";
import { Logo } from "./logo";
import { SOLUTIONS } from "./nav-data";
import "./site-header.css";

const NAV = [
  { href: "/features", label: "Features" },
  { href: "/tools", label: "Free tools", badge: String(TOOLS.length) },
  { href: "/resources", label: "Resources" },
  { href: "/pricing", label: "Pricing" },
];

const EASE = [0.16, 1, 0.3, 1] as const;

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** Pages whose hero is dark: the header starts transparent with light text. */
function hasDarkHero(pathname: string) {
  return pathname === "/";
}

type Tone = "dark" | "light";

function linkTone(tone: Tone, active: boolean) {
  if (tone === "dark") return active ? "text-white" : "text-white/65 hover:text-white";
  return active ? "text-ink" : "text-muted hover:text-ink";
}

/** Hover pill that glides between nav items (shared layout animation). */
function HoverPill({ tone }: { tone: Tone }) {
  return (
    <motion.span
      layoutId="nav-hover-pill"
      aria-hidden
      className={cn("absolute inset-0 -z-10 rounded-full", tone === "dark" ? "bg-white/[0.09]" : "bg-[#eef0f6]")}
      transition={{ type: "spring", stiffness: 420, damping: 34 }}
    />
  );
}

function ActiveDot({ tone }: { tone: Tone }) {
  return (
    <motion.span
      layoutId="nav-active-dot"
      aria-hidden
      className={cn(
        "absolute -bottom-0.5 left-1/2 size-1 -translate-x-1/2 rounded-full",
        tone === "dark" ? "bg-[#7f9bff] shadow-[0_0_8px_2px_rgba(127,155,255,0.7)]" : "bg-accent",
      )}
      transition={{ type: "spring", stiffness: 380, damping: 30 }}
    />
  );
}

function SolutionsDropdown({
  pathname,
  tone,
  hovered,
  onHover,
}: {
  pathname: string;
  tone: Tone;
  hovered: boolean;
  onHover: () => void;
}) {
  const [open, setOpen] = useState(false);
  const reduce = useReducedMotion();
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<number | undefined>(undefined);
  const menuId = useId();
  const active = isActive(pathname, "/solutions");

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        btn.current?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => () => window.clearTimeout(closeTimer.current), []);

  return (
    <div
      ref={wrap}
      className="relative"
      onMouseEnter={() => {
        window.clearTimeout(closeTimer.current);
        onHover();
        setOpen(true);
      }}
      onMouseLeave={() => {
        closeTimer.current = window.setTimeout(() => setOpen(false), 140);
      }}
      onBlur={(e) => {
        if (!wrap.current?.contains(e.relatedTarget as Node)) setOpen(false);
      }}
    >
      <button
        ref={btn}
        type="button"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((o) => !o)}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setOpen(true);
            requestAnimationFrame(() => wrap.current?.querySelector<HTMLAnchorElement>("a")?.focus());
          }
        }}
        className={cn(
          "relative isolate inline-flex h-9 items-center gap-1 rounded-full px-3.5 text-[14px] font-medium transition-colors duration-300",
          linkTone(tone, active || open),
        )}
      >
        {hovered && <HoverPill tone={tone} />}
        Solutions
        <ChevronDown className={cn("size-3.5 opacity-70 transition-transform duration-300", open && "rotate-180")} aria-hidden />
        {active && <ActiveDot tone={tone} />}
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            id={menuId}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.98 }}
            transition={{ duration: 0.22, ease: EASE }}
            style={{ transformOrigin: "top center" }}
            className="absolute left-1/2 top-full z-50 w-[560px] -translate-x-1/2 pt-3"
          >
            <div className="hdr-menu grid grid-cols-[1fr_190px] gap-1.5 rounded-[18px] p-2">
              <ul className="p-1">
                {SOLUTIONS.map(({ href, label, desc, Icon }, i) => (
                  <motion.li
                    key={href}
                    initial={reduce ? false : { opacity: 0, x: -6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.04 + i * 0.04, duration: 0.25, ease: EASE }}
                  >
                    <Link
                      href={href}
                      onClick={() => setOpen(false)}
                      onKeyDown={(e) => {
                        if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
                        e.preventDefault();
                        const links = Array.from(wrap.current?.querySelectorAll<HTMLAnchorElement>("a") ?? []);
                        const idx = links.indexOf(e.currentTarget);
                        links[(idx + (e.key === "ArrowDown" ? 1 : links.length - 1)) % links.length]?.focus();
                      }}
                      aria-current={pathname === href ? "page" : undefined}
                      className="group flex gap-3 rounded-[12px] p-2.5 transition-colors duration-200 hover:bg-[#f3f5fb]"
                    >
                      <span className="hdr-icon mt-0.5 grid size-9 shrink-0 place-items-center rounded-[10px] text-white">
                        <Icon className="size-[17px]" aria-hidden />
                      </span>
                      <span className="min-w-0">
                        <span className="flex items-center gap-1 text-[14px] font-semibold text-ink">
                          {label}
                          <ArrowRight
                            className="size-3.5 -translate-x-1 text-accent opacity-0 transition-all duration-300 group-hover:translate-x-0 group-hover:opacity-100"
                            aria-hidden
                          />
                        </span>
                        <span className="mt-0.5 block text-[12.5px] leading-snug text-muted">{desc}</span>
                      </span>
                    </Link>
                  </motion.li>
                ))}
              </ul>
              <Link
                href="/solutions"
                onClick={() => setOpen(false)}
                className="hdr-menu-feature group relative flex flex-col justify-end overflow-hidden rounded-[14px] p-4 text-white"
              >
                <span aria-hidden className="hdr-menu-feature-grid absolute inset-0" />
                <span className="relative text-[11px] font-medium uppercase tracking-[0.12em] text-white/60">Compare</span>
                <span className="relative mt-1 text-[15px] font-semibold leading-snug">Which setup fits your team?</span>
                <span className="relative mt-3 inline-flex items-center gap-1 text-[12.5px] font-medium text-[#a9bbff]">
                  All solutions
                  <ArrowUpRight className="size-3.5 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden />
                </span>
              </Link>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function MobileDrawer({ open, onClose, pathname }: { open: boolean; onClose: () => void; pathname: string }) {
  const reduce = useReducedMotion();
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const t = setTimeout(() => panel.current?.querySelector<HTMLElement>("a,button")?.focus(), 30);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "Tab" && panel.current) {
        const f = panel.current.querySelectorAll<HTMLElement>("a[href],button:not([disabled])");
        if (!f.length) return;
        const first = f[0];
        const last = f[f.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      clearTimeout(t);
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
      prev?.focus?.();
    };
  }, [open, onClose]);

  const linkCls = (href: string) =>
    cn(
      "flex items-center justify-between rounded-[10px] px-3 py-3 text-[15.5px] font-medium transition-colors",
      isActive(pathname, href) ? "bg-[#eef1fb] text-accent" : "text-ink hover:bg-bg",
    );

  const items = [
    { href: "/features", label: "Features" },
    ...SOLUTIONS.map((s) => ({ href: s.href, label: s.label, sub: true })),
    ...NAV.slice(1),
  ] as { href: string; label: string; sub?: boolean; badge?: string }[];

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[80] lg:hidden">
          <motion.div
            className="absolute inset-0 bg-[#070b18]/50 backdrop-blur-[3px]"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            onClick={onClose}
          />
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-label="Site navigation"
            initial={reduce ? { opacity: 0 } : { x: "100%" }}
            animate={reduce ? { opacity: 1 } : { x: 0 }}
            exit={reduce ? { opacity: 0 } : { x: "100%" }}
            transition={{ duration: 0.38, ease: EASE }}
            className="absolute right-0 top-0 flex h-full w-[min(380px,90vw)] flex-col bg-surface shadow-[-20px_0_60px_-20px_rgba(7,11,24,0.45)]"
          >
            <div className="flex h-16 items-center justify-between border-b border-line px-4">
              <Logo />
              <button
                type="button"
                onClick={onClose}
                className="grid size-9 place-items-center rounded-full text-muted transition-colors hover:bg-bg hover:text-ink"
                aria-label="Close navigation"
              >
                <X className="size-5" aria-hidden />
              </button>
            </div>
            <nav aria-label="Mobile" className="flex-1 overflow-y-auto px-3 py-4">
              <ul className="flex flex-col gap-0.5">
                {items.map((n, i) => (
                  <motion.li
                    key={n.href}
                    initial={reduce ? false : { opacity: 0, x: 18 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: 0.08 + i * 0.035, duration: 0.35, ease: EASE }}
                  >
                    {i === 1 && <p className="px-3 pt-3 pb-1 text-[11.5px] font-semibold uppercase tracking-[0.1em] text-muted">Solutions</p>}
                    <Link href={n.href} onClick={onClose} className={cn(linkCls(n.href), n.sub && "pl-5 text-[14.5px]")}>
                      {n.label}
                      {n.badge && <span className="rounded-full bg-[#eef1fb] px-2 py-0.5 text-[11px] font-semibold text-accent">{n.badge}</span>}
                    </Link>
                  </motion.li>
                ))}
              </ul>
            </nav>
            <div className="flex flex-col gap-2 border-t border-line p-4">
              <ButtonLink href="/signup" size="lg" onClick={onClose}>
                Start for free
              </ButtonLink>
              <ButtonLink href="/login" size="lg" variant="secondary" onClick={onClose}>
                Sign in
              </ButtonLink>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

export function SiteHeader() {
  const pathname = usePathname() ?? "/";
  const [scrolled, setScrolled] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [hovered, setHovered] = useState<string | null>(null);
  const closeDrawer = useCallback(() => setDrawer(false), []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 12);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const darkHero = hasDarkHero(pathname);
  // Over a dark hero the header stays dark (transparent, then dark glass); elsewhere light.
  const tone: Tone = darkHero ? "dark" : "light";

  return (
    <header className={cn("sticky top-0 z-40", darkHero && "-mb-[76px]")}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-[8px] focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:shadow-[var(--shadow-pop)]"
      >
        Skip to content
      </a>
      <div className={cn("hdr-shell mx-auto w-full px-3 pt-3 sm:px-4", scrolled ? "max-w-[1140px]" : "max-w-[1248px]")}>
        <div
          className={cn(
            "hdr-bar flex h-16 items-center gap-3 rounded-[18px] border pl-4 pr-2.5 sm:pl-5",
            scrolled ? (tone === "dark" ? "hdr-glass-dark" : "hdr-glass-light") : "border-transparent",
          )}
        >
          <Logo invert={tone === "dark"} />

          <nav
            aria-label="Main"
            className="ml-4 hidden flex-1 items-center gap-0.5 lg:flex"
            onMouseLeave={() => setHovered(null)}
          >
            <Link
              href="/features"
              aria-current={pathname === "/features" ? "page" : undefined}
              onMouseEnter={() => setHovered("/features")}
              onFocus={() => setHovered("/features")}
              className={cn(
                "relative isolate inline-flex h-9 items-center rounded-full px-3.5 text-[14px] font-medium transition-colors duration-300",
                linkTone(tone, isActive(pathname, "/features")),
              )}
            >
              {hovered === "/features" && <HoverPill tone={tone} />}
              Features
              {isActive(pathname, "/features") && <ActiveDot tone={tone} />}
            </Link>
            <SolutionsDropdown
              pathname={pathname}
              tone={tone}
              hovered={hovered === "/solutions"}
              onHover={() => setHovered("/solutions")}
            />
            {NAV.slice(1).map((n) => {
              const active = isActive(pathname, n.href);
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  aria-current={pathname === n.href ? "page" : undefined}
                  onMouseEnter={() => setHovered(n.href)}
                  onFocus={() => setHovered(n.href)}
                  className={cn(
                    "relative isolate inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[14px] font-medium transition-colors duration-300",
                    linkTone(tone, active),
                  )}
                >
                  {hovered === n.href && <HoverPill tone={tone} />}
                  {n.label}
                  {n.badge && (
                    <span
                      className={cn(
                        "rounded-full px-1.5 py-px text-[10.5px] font-semibold tabular-nums",
                        tone === "dark" ? "bg-[#33d9a6]/15 text-[#7ef0cb]" : "bg-[#e6f6f1] text-[#11856e]",
                      )}
                    >
                      {n.badge}
                    </span>
                  )}
                  {active && <ActiveDot tone={tone} />}
                </Link>
              );
            })}
          </nav>

          <div className="ml-auto hidden items-center gap-1.5 lg:flex">
            <Link
              href="/login"
              className={cn(
                "inline-flex h-10 items-center rounded-full px-4 text-[14px] font-medium transition-colors duration-300",
                tone === "dark" ? "text-white/75 hover:bg-white/[0.08] hover:text-white" : "text-muted hover:bg-[#eef0f6] hover:text-ink",
              )}
            >
              Sign in
            </Link>
            <Link href="/signup" className="hdr-cta group inline-flex h-10 items-center gap-1.5 rounded-[12px] pl-4 pr-3.5 text-[14px] font-semibold text-white">
              Start for free
              <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-0.5" aria-hidden />
            </Link>
          </div>

          <div className="ml-auto flex items-center gap-2 lg:hidden">
            <Link href="/signup" className="hdr-cta hidden h-9 items-center rounded-[10px] px-3.5 text-[13.5px] font-semibold text-white sm:inline-flex">
              Start for free
            </Link>
            <button
              type="button"
              onClick={() => setDrawer(true)}
              aria-expanded={drawer}
              aria-haspopup="dialog"
              className={cn(
                "grid size-10 place-items-center rounded-full transition-colors",
                tone === "dark" ? "text-white hover:bg-white/10" : "text-ink hover:bg-[#eef0f4]",
              )}
              aria-label="Open navigation"
            >
              <Menu className="size-5" aria-hidden />
            </button>
          </div>
        </div>
      </div>
      <MobileDrawer open={drawer} onClose={closeDrawer} pathname={pathname} />
    </header>
  );
}
