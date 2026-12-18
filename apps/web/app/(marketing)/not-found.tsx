import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BookOpen, FileSearch, Wrench } from "lucide-react";
import { ButtonLink } from "@/components/ui/button";
import { Container } from "@/components/marketing/container";
import { DotPattern } from "@/components/marketing/page-hero";

const LINKS = [
  { href: "/tools", Icon: Wrench, label: "Free API and JSON tools", d: "Formatter, validator, diff, status checker and more" },
  { href: "/docs", Icon: BookOpen, label: "Documentation", d: "Set up clients, monitors, alerts and reports" },
  { href: "/tools/http-status-code-lookup", Icon: FileSearch, label: "HTTP status code reference", d: "What a 404 (and every other code) means" },
];

export const metadata: Metadata = { title: "Page not found", robots: { index: false, follow: true } };

export default function MarketingNotFound() {
  return (
    <section className="relative overflow-hidden border-b border-line">
      <DotPattern />
      <Container className="relative py-20 sm:py-28">
        <div className="mx-auto max-w-2xl text-center">
          <p className="inline-flex items-center gap-2 rounded-full border border-line bg-surface px-3 py-1 font-mono text-[12.5px] text-muted">
            <span className="font-semibold text-bad">404</span> Not Found
          </p>
          <h1 className="mt-5 text-[30px] font-semibold tracking-tight text-ink sm:text-[40px]">This endpoint returned nothing.</h1>
          <p className="mx-auto mt-3 max-w-lg text-[15.5px] leading-relaxed text-muted">
            The page you were looking for does not exist or has moved. Check the URL, or try one of these instead.
          </p>
          <div className="mx-auto mt-6 max-w-md overflow-hidden rounded-[10px] bg-[#141821] px-4 py-3 text-left font-mono text-[12.5px] leading-relaxed text-[#e3e7ef]">
            <span className="text-[#8f98ab]">HTTP/1.1</span> <span className="text-[#f08a8a]">404 Not Found</span>
            <br />
            <span className="text-[#8f98ab]">{"{"}</span> &quot;error&quot;: &quot;page_not_found&quot;,{" "}
            &quot;hint&quot;: &quot;try /tools&quot; <span className="text-[#8f98ab]">{"}"}</span>
          </div>
        </div>
        <ul className="mx-auto mt-10 grid max-w-4xl gap-3 sm:grid-cols-3">
          {LINKS.map(({ href, Icon, label, d }) => (
            <li key={href}>
              <Link
                href={href}
                className="group flex h-full flex-col rounded-[12px] border border-line bg-surface p-4 transition-[transform,box-shadow] duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_28px_-18px_rgb(23_26_34/0.3)] motion-reduce:transform-none"
              >
                <Icon className="size-5 text-accent" aria-hidden />
                <span className="mt-3 flex items-center justify-between gap-2 text-[14.5px] font-semibold text-ink">
                  {label}
                  <ArrowRight className="size-4 text-muted group-hover:text-ink" aria-hidden />
                </span>
                <span className="mt-1 text-[13px] leading-snug text-muted">{d}</span>
              </Link>
            </li>
          ))}
        </ul>
        <div className="mt-10 flex justify-center">
          <ButtonLink href="/" variant="secondary">
            Back to home
          </ButtonLink>
        </div>
      </Container>
    </section>
  );
}
