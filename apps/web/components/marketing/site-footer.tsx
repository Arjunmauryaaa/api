import Link from "next/link";
import { SITE } from "@/lib/site";
import { Container } from "./container";
import { Logo } from "./logo";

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
      { href: "/resources", label: "Blog" },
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
    <footer className="border-t border-line bg-surface">
      <Container className="py-12">
        <div className="grid gap-10 md:grid-cols-[1.3fr_repeat(4,1fr)]">
          <div className="max-w-xs">
            <Logo />
            <p className="mt-3 text-[13px] leading-relaxed text-muted">
              API uptime monitoring, response validation and client reliability reports for agencies and small teams.
            </p>
          </div>
          {COLUMNS.map((col) => (
            <nav key={col.title} aria-label={col.title}>
              <h2 className="text-[13px] font-semibold text-ink">{col.title}</h2>
              <ul className="mt-3 flex flex-col gap-2">
                {col.links.map((l) => (
                  <li key={l.label}>
                    <Link href={l.href} className="rounded text-[13px] text-muted hover:text-ink">
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
        <div className="mt-12 flex flex-col gap-2 border-t border-line pt-6 text-[12.5px] text-muted sm:flex-row sm:items-center sm:justify-between">
          <p>
            © {new Date().getFullYear()} {SITE.name}. All rights reserved.
          </p>
          <p>
            Questions?{" "}
            <a href={`mailto:${SITE.supportEmail}`} className="text-ink hover:underline underline-offset-2">
              {SITE.supportEmail}
            </a>
          </p>
        </div>
      </Container>
    </footer>
  );
}
