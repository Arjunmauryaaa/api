import type { Metadata } from "next";
import { Globe, Lock, ShieldOff, Wrench } from "lucide-react";
import { Breadcrumb } from "@/components/marketing/breadcrumb";
import { Container } from "@/components/marketing/container";
import { CtaBand } from "@/components/marketing/cta-band";
import { JsonLd } from "@/components/marketing/json-ld";
import { ToolsDirectory } from "@/components/tools/tools-directory";
import { TOOLS } from "@/lib/tools/registry";
import { absUrl, pageMetadata } from "@/lib/seo";

export const metadata: Metadata = pageMetadata({
  title: "Free API and JSON developer tools",
  description:
    "Free online tools for API developers: JSON formatter, validator, diff and schema generator, API status and response time checkers, JWT decoder, cURL converters, cron parser and OpenAPI viewer.",
  path: "/tools",
});

const browserCount = TOOLS.filter((t) => t.privacy === "browser").length;
const serverCount = TOOLS.length - browserCount;

export default function ToolsPage() {
  return (
    <>
      <JsonLd
        data={{
          "@context": "https://schema.org",
          "@type": "ItemList",
          name: "Free API and JSON developer tools",
          itemListElement: TOOLS.map((t, i) => ({
            "@type": "ListItem",
            position: i + 1,
            name: t.name,
            url: absUrl(`/tools/${t.slug}`),
          })),
        }}
      />
      <ToolsDirectory
        hero={
          <>
            <Breadcrumb
              items={[
                { label: "Home", href: "/" },
                { label: "Free tools", href: "/tools" },
              ]}
            />
            <p className="mt-6 inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[12.5px] font-medium text-accent">
              <Wrench className="size-3.5" aria-hidden /> {TOOLS.length} free tools
            </p>
            <h1 className="mt-4 max-w-3xl text-[30px] font-semibold leading-[1.1] tracking-[-0.02em] text-ink sm:text-[38px] lg:text-[44px]">
              Free API and JSON tools
            </h1>
            <p className="mt-4 max-w-2xl text-[15.5px] leading-relaxed text-muted sm:text-[17px]">
              Format, validate, compare and debug API data. No account, no limits on output and no pop-ups. Each tool shows
              exactly where your data goes.
            </p>
          </>
        }
      />

      <section aria-labelledby="privacy-how" className="border-t border-line bg-surface">
        <Container className="py-14 sm:py-16">
          <div className="max-w-2xl">
            <p className="text-[13px] font-medium text-accent">Privacy</p>
            <h2 id="privacy-how" className="mt-1.5 text-[22px] font-semibold tracking-tight text-ink sm:text-2xl">
              How your data is handled
            </h2>
            <p className="mt-2 text-[15px] leading-relaxed text-muted">
              Every tool carries one of two labels, so you know before you paste anything.
            </p>
          </div>
          <ul className="mt-8 grid gap-4 md:grid-cols-3">
            <li className="rounded-[12px] border border-line bg-bg p-5">
              <span className="grid size-9 place-items-center rounded-[9px] border border-[#cde8dc] bg-ok-soft text-ok">
                <Lock className="size-4" aria-hidden />
              </span>
              <h3 className="mt-3 text-[15.5px] font-semibold text-ink">Runs in your browser</h3>
              <p className="mt-1.5 text-[14px] leading-relaxed text-muted">
                {browserCount} tools process everything locally in your tab. Nothing you paste is uploaded, so they also work
                with the network disconnected once the page has loaded.
              </p>
            </li>
            <li className="rounded-[12px] border border-line bg-bg p-5">
              <span className="grid size-9 place-items-center rounded-[9px] border border-[#cfdcf1] bg-info-soft text-info">
                <Globe className="size-4" aria-hidden />
              </span>
              <h3 className="mt-3 text-[15.5px] font-semibold text-ink">Sent through our secure checker</h3>
              <p className="mt-1.5 text-[14px] leading-relaxed text-muted">
                {serverCount} tools make an HTTP request on your behalf from our server in a single region. Private and
                internal addresses are blocked, requests are rate-limited, and request and response data are not stored.
              </p>
            </li>
            <li className="rounded-[12px] border border-line bg-bg p-5">
              <span className="grid size-9 place-items-center rounded-[9px] border border-[#f0d6b2] bg-warn-soft text-[#a86513]">
                <ShieldOff className="size-4" aria-hidden />
              </span>
              <h3 className="mt-3 text-[15.5px] font-semibold text-ink">Keep secrets out</h3>
              <p className="mt-1.5 text-[14px] leading-relaxed text-muted">
                Even with local processing, avoid pasting production tokens or customer data. Use test credentials and
                sample payloads where you can.
              </p>
            </li>
          </ul>
        </Container>
      </section>

      <CtaBand
        title="Checking the same API by hand again and again?"
        body="A free workspace runs these checks on a schedule and tells you when something breaks."
        secondary={{ href: "/features", label: "See how monitoring works" }}
      />
    </>
  );
}
