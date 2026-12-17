import Link from "next/link";
import { ArrowRight, ShieldCheck, Sparkles, Webhook, Wrench } from "lucide-react";
import { Container } from "@/components/marketing/container";
import { ProductPreview } from "@/components/marketing/product-preview";
import { ApiFlow } from "./api-flow";
import { RiseIn } from "./rise-in";
import "./hero.css";

const FACTS = [
  { Icon: Wrench, label: "13 free developer tools" },
  { Icon: ShieldCheck, label: "20 response validation rules" },
  { Icon: Webhook, label: "Signed webhook alerts" },
];

/** Homepage hero: copy renders immediately; the API-flow illustration animates beside it. */
export function HomeHero() {
  return (
    <section className="hero-dark relative isolate overflow-hidden">
      <div aria-hidden className="hero-aurora pointer-events-none absolute -inset-[10%] -z-10" />
      <div aria-hidden className="hero-grid pointer-events-none absolute inset-0 -z-10" />

      <Container className="relative grid items-center gap-12 pt-[132px] pb-14 sm:pt-[164px] lg:grid-cols-[1fr_minmax(0,560px)] lg:gap-14 lg:pt-[156px] lg:pb-20">
        <div className="max-w-[600px]">
          <p className="hero-chip hero-rise inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-[12.5px] font-medium text-white/85">
            <span className="flow-live relative inline-block size-2 rounded-full bg-[#33d9a6] text-[#33d9a6]" />
            Live checks · response validation · client reports
          </p>
          <h1
            className="hero-rise mt-6 text-[40px] font-semibold leading-[1.04] tracking-[-0.03em] sm:text-[54px] lg:text-[60px]"
            style={{ animationDelay: "80ms" }}
          >
            Every client API.
            <br />
            <span className="hero-title-gradient">One reliability dashboard.</span>
          </h1>
          <p
            className="hero-rise mt-6 max-w-[520px] text-[16px] leading-relaxed text-white/70 sm:text-[18px]"
            style={{ animationDelay: "160ms" }}
          >
            Monitor API uptime, validate responses and detect breaking changes across all your client projects from one place.
          </p>
          <div className="hero-rise mt-9 flex flex-col gap-3 sm:flex-row" style={{ animationDelay: "240ms" }}>
            <Link
              href="/signup"
              className="hero-cta group inline-flex h-12 items-center justify-center gap-2 rounded-[10px] px-6 text-[15px] font-semibold text-white"
            >
              Start for free
              <ArrowRight className="size-4 transition-transform duration-300 group-hover:translate-x-1" aria-hidden />
            </Link>
            <Link
              href="/tools"
              className="hero-ghost inline-flex h-12 items-center justify-center gap-2 rounded-[10px] px-6 text-[15px] font-medium text-white"
            >
              <Sparkles className="size-4 text-[#9fb2ff]" aria-hidden />
              Explore free tools
            </Link>
          </div>
          <ul className="hero-rise mt-9 flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-white/60" style={{ animationDelay: "320ms" }}>
            {FACTS.map(({ Icon, label }) => (
              <li key={label} className="inline-flex items-center gap-2">
                <Icon className="size-4 text-[#7f9bff]" aria-hidden />
                {label}
              </li>
            ))}
          </ul>
        </div>

        <div className="hero-rise relative" style={{ animationDelay: "200ms" }}>
          <div aria-hidden className="hero-flow-glow" />
          <ApiFlow />
        </div>
      </Container>

      <Container className="relative pb-20 sm:pb-28">
        <RiseIn className="relative mx-auto max-w-5xl">
          <div aria-hidden className="hero-preview-glow" />
          <div className="relative overflow-hidden rounded-[14px] shadow-[0_40px_80px_-30px_rgba(0,0,0,0.6)]">
            <ProductPreview />
          </div>
        </RiseIn>
      </Container>
      <div aria-hidden className="hero-fade-bottom pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-48" />
    </section>
  );
}
