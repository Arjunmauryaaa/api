"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ChevronDown, Menu, X } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { ButtonLink } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import { Logo } from "./logo";
import { SOLUTIONS } from "./nav-data";


const NAV = [
  { href: "/features", label: "Features" },
  { href: "/tools", label: "Free tools" },
  { href: "/resources", label: "Resources" },
  { href: "/pricing", label: "Pricing" },
];

function isActive(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function SolutionsDropdown({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  const reduce = useReducedMotion();
  const wrap = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menuId = useId();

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

  return (
    <div
      ref={wrap}
      className="relative"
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
          "inline-flex h-9 items-center gap-1 rounded-[8px] px-3 text-[14px] font-medium transition-colors",
          isActive(pathname, "/solutions") ? "text-ink" : "text-muted hover:text-ink",
        )}
      >
        Solutions
        <ChevronDown className={cn("size-3.5 transition-transform duration-150", open && "rotate-180")} aria-hidden />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            id={menuId}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -4 }}
            transition={{ duration: 0.15, ease: "easeOut" }}
            className="absolute left-1/2 top-full z-50 mt-2 w-[340px] -translate-x-1/2 rounded-[12px] border border-line bg-surface p-1.5 shadow-[var(--shadow-pop)]"
          >
            <ul>
              {SOLUTIONS.map(({ href, label, desc, Icon }) => (
                <li key={href}>
                  <Link
                    href={href}
                    onClick={() => setOpen(false)}
                    onKeyDown={(e) => {
                      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
                      e.preventDefault();
                      const links = Array.from(wrap.current?.querySelectorAll<HTMLAnchorElement>("a") ?? []);
                      const i = links.indexOf(e.currentTarget);
                      links[(i + (e.key === "ArrowDown" ? 1 : links.length - 1)) % links.length]?.focus();
                    }}
                    aria-current={pathname === href ? "page" : undefined}
                    className="flex gap-3 rounded-[8px] p-2.5 hover:bg-bg"
                  >
                    <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-[8px] border border-line bg-bg text-accent">
                      <Icon className="size-4" aria-hidden />
                    </span>
                    <span>
                      <span className="block text-[14px] font-medium text-ink">{label}</span>
                      <span className="block text-[12.5px] leading-snug text-muted">{desc}</span>
                    </span>
                  </Link>
                </li>
              ))}
              <li className="mt-1 border-t border-line pt-1">
                <Link
                  href="/solutions"
                  onClick={() => setOpen(false)}
                  className="block rounded-[8px] px-2.5 py-2 text-[13px] font-medium text-muted hover:bg-bg hover:text-ink"
                >
                  Compare all solutions
                </Link>
              </li>
            </ul>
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
      "block rounded-[8px] px-3 py-2.5 text-[15px] font-medium",
      isActive(pathname, href) ? "bg-bg text-ink" : "text-ink hover:bg-bg",
    );

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[80] lg:hidden">
          <motion.div
            className="absolute inset-0 bg-[#171a22]/40"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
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
            transition={{ duration: 0.22, ease: "easeOut" }}
            className="absolute right-0 top-0 flex h-full w-[min(360px,88vw)] flex-col border-l border-line bg-surface"
          >
            <div className="flex h-16 items-center justify-between border-b border-line px-4">
              <Logo />
              <button
                type="button"
                onClick={onClose}
                className="grid size-9 place-items-center rounded-[8px] text-muted hover:bg-bg hover:text-ink"
                aria-label="Close navigation"
              >
                <X className="size-5" aria-hidden />
              </button>
            </div>
            <nav aria-label="Mobile" className="flex-1 overflow-y-auto px-3 py-4">
              <ul className="flex flex-col gap-0.5">
                <li>
                  <Link href="/features" onClick={onClose} className={linkCls("/features")}>
                    Features
                  </Link>
                </li>
                <li>
                  <p className="px-3 pt-3 pb-1 text-[12px] font-medium uppercase tracking-wide text-muted">Solutions</p>
                  <ul>
                    {SOLUTIONS.map((s) => (
                      <li key={s.href}>
                        <Link href={s.href} onClick={onClose} className={cn(linkCls(s.href), "pl-5 text-[14.5px]")}>
                          {s.label}
                        </Link>
                      </li>
                    ))}
                  </ul>
                </li>
                {NAV.slice(1).map((n) => (
                  <li key={n.href}>
                    <Link href={n.href} onClick={onClose} className={linkCls(n.href)}>
                      {n.label}
                    </Link>
                  </li>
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
  const closeDrawer = useCallback(() => setDrawer(false), []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 4);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <header
      className={cn(
        "sticky top-0 z-40 border-b transition-colors duration-200",
        scrolled ? "border-line bg-surface/95 supports-[backdrop-filter]:bg-surface/90" : "border-transparent bg-bg",
      )}
    >
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-3 focus:z-50 focus:rounded-[8px] focus:bg-surface focus:px-3 focus:py-2 focus:text-sm focus:shadow-[var(--shadow-pop)]"
      >
        Skip to content
      </a>
      <div className="mx-auto flex h-16 w-full max-w-[1200px] items-center gap-6 px-4 sm:px-6 lg:px-8">
        <Logo />
        <nav aria-label="Main" className="hidden flex-1 items-center gap-0.5 lg:flex">
          <Link
            href="/features"
            aria-current={pathname === "/features" ? "page" : undefined}
            className={cn(
              "inline-flex h-9 items-center rounded-[8px] px-3 text-[14px] font-medium transition-colors",
              isActive(pathname, "/features") ? "text-ink" : "text-muted hover:text-ink",
            )}
          >
            Features
          </Link>
          <SolutionsDropdown pathname={pathname} />
          {NAV.slice(1).map((n) => (
            <Link
              key={n.href}
              href={n.href}
              aria-current={pathname === n.href ? "page" : undefined}
              className={cn(
                "inline-flex h-9 items-center rounded-[8px] px-3 text-[14px] font-medium transition-colors",
                isActive(pathname, n.href) ? "text-ink" : "text-muted hover:text-ink",
              )}
            >
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto hidden items-center gap-2 lg:flex">
          <ButtonLink href="/login" variant="ghost">
            Sign in
          </ButtonLink>
          <ButtonLink href="/signup">Start for free</ButtonLink>
        </div>
        <div className="ml-auto flex items-center gap-2 lg:hidden">
          <ButtonLink href="/signup" size="sm" className="hidden sm:inline-flex">
            Start for free
          </ButtonLink>
          <button
            type="button"
            onClick={() => setDrawer(true)}
            aria-expanded={drawer}
            aria-haspopup="dialog"
            className="grid size-9 place-items-center rounded-[8px] text-ink hover:bg-[#eef0f4]"
            aria-label="Open navigation"
          >
            <Menu className="size-5" aria-hidden />
          </button>
        </div>
      </div>
      <MobileDrawer open={drawer} onClose={closeDrawer} pathname={pathname} />
    </header>
  );
}
