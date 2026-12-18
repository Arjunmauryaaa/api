import Link from "next/link";
import { ArrowUpRight, Mail, ShieldCheck } from "lucide-react";
import { SITE } from "@/lib/site";
import { Container } from "./container";
import { CookieSettingsButton } from "./cookie-consent";
import { Logo } from "./logo";
import "./shade.css";

const LEGAL: { href: string; label: string }[] = [
  { href: "/acceptable-use", label: "Acceptable use" },
  { href: "/refund-policy", label: "Refunds" },
  { href: "/dpa", label: "DPA" },
  { href: "/subprocessors", label: "Subprocessors" },
];

const COLUMNS: { title: string; links: { href: string; label: string }[] }[] = [
  {
    title: "Product",
    links: [
      { href: "/features", label: "Features" },
      { href: "/pricing", label: "Pricing" },
      { href: "/solutions", label: "Solutions" },
      { href: "/security", label: "Security" },
      { href: "/status", label: "System status" },
    ],
  },
  {
    title: "Free tools",
    links: [
      { href: "/tools/json-formatter", label: "JSON Formatter" },
      { href: "/tools/json-diff", label: "JSON Diff" },
      { href: "/tools/api-response-validator", label: "API Validator" },
      { href: "/tools/http-status-code-lookup", label: "HTTP Status Lookup" },
      { href: "/tools", label: "All tools" },
    ],
  },
  {
    title: "Resources",
    links: [
      { href: "/docs", label: "Documentation" },
      { href: "/resources", label: "Guides" },
      { href: "/compare", label: "Compare tools" },
    ],
  },
  {
    title: "Company",
    links: [
      { href: "/about", label: "About" },
      { href: "/contact", label: "Contact" },
      { href: "/privacy", label: "Privacy" },
      { href: "/terms", label: "Terms" },
      { href: "/cookies", label: "Cookie policy" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="shade-dark relative isolate overflow-hidden">
      <div aria-hidden className="shade-aurora pointer-events-none absolute inset-0 -z-10" />
      <div aria-hidden className="shade-grid pointer-events-none absolute inset-0 -z-10" />
      <div aria-hidden className="shade-fade-top pointer-events-none absolute inset-x-0 top-0 -z-10 h-56" />

      <Container className="relative pt-40 pb-8 sm:pt-44">
        <div className="grid gap-12 md:grid-cols-[1.4fr_repeat(4,1fr)] md:gap-8">
          <div className="max-w-xs">
            <Logo invert />
            <p className="mt-4 text-[13.5px] leading-relaxed text-white/60">
              API uptime monitoring, response validation and client reliability reports for agencies and small teams.
            </p>
            <div className="mt-6 flex flex-col gap-2.5 text-[13px]">
              <a
                href={`mailto:${SITE.supportEmail}`}
                className="inline-flex w-fit items-center gap-2 rounded-full bg-white/[0.06] px-3 py-1.5 text-white/80 ring-1 ring-white/10 transition-colors duration-300 hover:bg-white/[0.1] hover:text-white"
              >
                <Mail className="size-3.5 text-[#9fb2ff]" aria-hidden />
                {SITE.supportEmail}
              </a>
              <span className="inline-flex items-center gap-2 px-1 text-white/50">
                <ShieldCheck className="size-3.5 text-[#33d9a6]" aria-hidden />
                Credentials encrypted at rest
              </span>
            </div>
          </div>
          {COLUMNS.map((col) => (
            <nav key={col.title} aria-label={col.title}>
              <h2 className="text-[12px] font-semibold uppercase tracking-[0.12em] text-white/40">{col.title}</h2>
              <ul className="mt-4 flex flex-col gap-2.5">
                {col.links.map((l) => (
                  <li key={l.label}>
                    <Link href={l.href} className="shade-link text-[13.5px] text-white/70 hover:text-white">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>

        <div className="mt-14 flex flex-col gap-3 border-t border-white/10 pt-6 text-[12.5px] text-white/45 sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {new Date().getFullYear()} {SITE.name}. All rights reserved.
          </p>
          <nav aria-label="Legal" className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
            {LEGAL.map((l) => (
              <Link key={l.href} href={l.href} className="text-white/55 transition-colors hover:text-white">
                {l.label}
              </Link>
            ))}
            <CookieSettingsButton className="text-white/55 transition-colors hover:text-white" />
          </nav>
          <Link href="/status" className="group inline-flex items-center gap-1.5 text-white/55 transition-colors hover:text-white">
            View system status
            <ArrowUpRight className="size-3.5 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" aria-hidden />
          </Link>
        </div>

        <p
          aria-hidden
          className="shade-wordmark pointer-events-none mt-6 select-none text-center text-[clamp(64px,15vw,210px)] font-semibold leading-[0.8] tracking-[-0.05em]"
        >
          {SITE.name}
        </p>
      </Container>
    </footer>
  );
}
