"use client";
/**
 * Homepage "Why Pulseboard": what makes the product different, shown with three small 2D loops
 * (failure → plain-English reason, Postman file → monitors, agency → clients → branded report)
 * and a grid of the seven differences. Sample data only; loops pause off-screen and are static
 * for users who prefer reduced motion.
 */
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useInView, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  BellRing,
  Building2,
  CheckCircle2,
  FileJson,
  FileText,
  GitPullRequest,
  Lightbulb,
  Network,
  ShieldCheck,
  Upload,
  Users,
  XCircle,
} from "lucide-react";
import { Container } from "./container";
import { Reveal } from "./reveal";
import { SITE } from "@/lib/site";
import "./shade.css";

const EASE = [0.16, 1, 0.3, 1] as const;

/** Step counter that advances while the element is on screen. Reduced motion: the last step, static. */
function useLoop(steps: number, ms: number) {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { margin: "-10% 0px -10% 0px" });
  const reduce = useReducedMotion();
  const [step, setStep] = useState(0);
  useEffect(() => {
    if (!inView || reduce) return;
    const id = window.setInterval(() => setStep((s) => (s + 1) % steps), ms);
    return () => window.clearInterval(id);
  }, [inView, reduce, steps, ms]);
  return { ref, step: reduce ? steps - 1 : step, reduce: !!reduce };
}

function DemoCard({ eyebrow, title, body, children }: { eyebrow: string; title: string; body: string; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col rounded-[18px] border border-white/10 bg-white/[0.035] p-5 sm:p-6">
      <p className="text-[12px] font-medium uppercase tracking-[0.12em] text-[#9fb2ff]">{eyebrow}</p>
      <h3 className="mt-2 text-[19px] font-semibold leading-snug text-white">{title}</h3>
      <p className="mt-1.5 text-[14px] leading-relaxed text-white/60">{body}</p>
      <div className="mt-5 flex-1">{children}</div>
    </div>
  );
}

/* ------------------------------------------------------------------ 1. failure → plain English */

function ExplainDemo() {
  const { ref, step, reduce } = useLoop(5, 1500);
  const fade = (on: boolean) => ({
    initial: reduce ? false : { opacity: 0, y: 6 },
    animate: on ? { opacity: 1, y: 0 } : { opacity: 0.12, y: 4 },
    transition: { duration: 0.4, ease: EASE },
  });
  return (
    <div ref={ref} aria-label="Example: a 502 error explained in plain English" role="img" className="rounded-[12px] border border-white/10 bg-[#0b1124] p-3.5 font-sans">
      <div className="flex items-center justify-between gap-2 rounded-[8px] bg-white/[0.04] px-3 py-2 font-mono text-[11.5px]">
        <span className="min-w-0 truncate text-white/70">GET /v2/orders</span>
        <AnimatePresence mode="wait" initial={false}>
          {step === 0 ? (
            <motion.span key="wait" className="shrink-0 text-white/40" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
              checking…
            </motion.span>
          ) : (
            <motion.span key="bad" className="inline-flex shrink-0 items-center gap-1 text-[#ff8a8a]" initial={{ opacity: 0, x: 6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }}>
              <XCircle className="size-3.5" aria-hidden /> 502 Bad Gateway
            </motion.span>
          )}
        </AnimatePresence>
      </div>
      <motion.div {...fade(step >= 2)} className="mt-3">
        <p className="text-[14px] font-semibold text-white">The server is up, but the service behind it didn&apos;t answer.</p>
        <p className="mt-1 text-[12.5px] leading-relaxed text-white/60">Usually a crashed app process or a deploy that hasn&apos;t finished.</p>
      </motion.div>
      <motion.p {...fade(step >= 3)} className="mt-2.5 inline-flex items-center rounded-full border border-white/15 px-2.5 py-0.5 text-[11.5px] font-medium text-white/85">
        Whose side: the API provider&apos;s
      </motion.p>
      <motion.div {...fade(step >= 4)} className="mt-2.5 rounded-[8px] bg-white/[0.05] px-3 py-2">
        <p className="flex items-center gap-1.5 text-[12px] font-semibold text-white">
          <Lightbulb className="size-3.5 text-[#ffc46b]" aria-hidden /> What you can do
        </p>
        <p className="mt-0.5 text-[12px] leading-relaxed text-white/60">Restart the app server and check its logs from the last few minutes.</p>
      </motion.div>
    </div>
  );
}

/* ------------------------------------------------------------------ 2. Postman file → monitors */

const IMPORTED = ["Log in", "List orders", "Create order", "Get customer", "Payment status"];

function ImportDemo() {
  const { ref, step, reduce } = useLoop(8, 900);
  const shown = Math.max(0, Math.min(IMPORTED.length, step - 1));
  return (
    <div ref={ref} role="img" aria-label="Example: a Postman collection becomes five monitored APIs" className="rounded-[12px] border border-white/10 bg-[#0b1124] p-3.5">
      <motion.div
        className="flex items-center gap-2.5 rounded-[8px] border border-dashed border-[#7f9bff]/50 bg-[#7f9bff]/10 px-3 py-2"
        animate={reduce ? undefined : { scale: step === 0 ? 1.02 : 1, opacity: step === 0 ? 1 : 0.75 }}
        transition={{ duration: 0.35, ease: EASE }}
      >
        <FileJson className="size-5 shrink-0 text-[#9fb2ff]" aria-hidden />
        <span className="min-w-0 truncate font-mono text-[12px] text-white/85">shop-api.postman_collection.json</span>
        <Upload className="ml-auto size-3.5 shrink-0 text-white/50" aria-hidden />
      </motion.div>
      <ul className="mt-3 flex flex-col gap-1.5">
        {IMPORTED.map((name, i) => {
          const on = i < shown;
          return (
            <motion.li
              key={name}
              initial={false}
              animate={{ opacity: on ? 1 : 0.18, x: on || reduce ? 0 : -6 }}
              transition={{ duration: 0.3, ease: EASE }}
              className="flex items-center justify-between gap-2 rounded-[7px] bg-white/[0.04] px-3 py-1.5 text-[12.5px]"
            >
              <span className="truncate text-white/85">{name}</span>
              <span className={`inline-flex shrink-0 items-center gap-1 text-[11.5px] ${on ? "text-[#33d9a6]" : "text-white/30"}`}>
                <CheckCircle2 className="size-3.5" aria-hidden /> {on ? "Working" : "…"}
              </span>
            </motion.li>
          );
        })}
      </ul>
      <p className="mt-3 text-[12px] text-white/55">{shown === IMPORTED.length ? "5 APIs watched. Nothing typed by hand." : "Reading the file…"}</p>
    </div>
  );
}

/* ------------------------------------------------------------------ 3. agency → clients → report */

const CLIENTS = [
  { name: "Northwind Retail", color: "#5b7cff", note: "8 of 8 APIs working" },
  { name: "Kestrel Health", color: "#33d9a6", note: "5 of 6 APIs working" },
  { name: "Harbor Travel", color: "#ffb35c", note: "4 of 4 APIs working" },
];

function AgencyDemo() {
  const { ref, step, reduce } = useLoop(6, 1300);
  const clients = Math.min(CLIENTS.length, step);
  const report = step >= 4;
  return (
    <div ref={ref} role="img" aria-label="Example: one agency workspace with three clients and a branded report" className="rounded-[12px] border border-white/10 bg-[#0b1124] p-3.5">
      <div className="flex items-center gap-2 text-[12.5px] font-semibold text-white">
        <span className="grid size-7 place-items-center rounded-[8px] bg-[#3859d6] text-white">
          <Building2 className="size-4" aria-hidden />
        </span>
        Your agency
      </div>
      <ul className="mt-2.5 flex flex-col gap-1.5 border-l border-white/15 pl-3">
        {CLIENTS.map((c, i) => (
          <motion.li
            key={c.name}
            initial={false}
            animate={{ opacity: i < clients ? 1 : 0.15, x: i < clients || reduce ? 0 : -6 }}
            transition={{ duration: 0.3, ease: EASE }}
            className="flex items-center justify-between gap-2 rounded-[7px] bg-white/[0.04] px-3 py-1.5 text-[12.5px]"
          >
            <span className="flex min-w-0 items-center gap-2">
              <span className="size-2 shrink-0 rounded-full" style={{ background: c.color }} aria-hidden />
              <span className="truncate text-white/85">{c.name}</span>
            </span>
            <span className="shrink-0 text-[11px] text-white/50">{c.note}</span>
          </motion.li>
        ))}
      </ul>
      <motion.div
        initial={false}
        animate={{ opacity: report ? 1 : 0.15, y: report || reduce ? 0 : 8 }}
        transition={{ duration: 0.45, ease: EASE }}
        className="mt-3 overflow-hidden rounded-[9px] bg-white text-[#171a22]"
      >
        <div className="h-1.5 bg-[#5b7cff]" aria-hidden />
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <span className="min-w-0">
            <span className="block truncate text-[12px] font-semibold">Northwind Retail · November</span>
            <span className="block text-[11px] text-[#5d6475]">Worked 99.98% of the time · 1 short problem</span>
          </span>
          <FileText className="size-4 shrink-0 text-[#3859d6]" aria-hidden />
        </div>
      </motion.div>
    </div>
  );
}

/* ------------------------------------------------------------------ the seven differences */

const DIFFERENCES = [
  { Icon: Building2, title: "Built for agencies", body: "Client → app → API, with alerts, reports and status pages kept per client." },
  { Icon: Upload, title: "Import, don't retype", body: "Bring a Postman collection, OpenAPI file, cURL command or HAR file and get monitors in one go." },
  { Icon: Lightbulb, title: "Every failure explained", body: "Plain English: what broke, whose side it is on, and what to try first." },
  { Icon: Users, title: "Usable by non-developers", body: "A Simple view for project managers, BAs and account managers. No status codes needed." },
  { Icon: BellRing, title: "Confirmed alerts", body: "Alerts after repeated failures, not after one dropped request, so your phone stays quiet." },
  { Icon: Network, title: "Watch what clients depend on", body: "Keep an eye on the third-party services your clients' apps rely on." },
  { Icon: GitPullRequest, title: "Checks in CI", body: "Run the same checks in your pipeline before a deploy reaches production." },
];

export function WhyPulseboard() {
  return (
    <section aria-labelledby="why" className="shade-dark relative isolate overflow-hidden">
      <div aria-hidden className="shade-aurora pointer-events-none absolute inset-0 -z-10" />
      <div aria-hidden className="shade-grid pointer-events-none absolute inset-0 -z-10" />
      <Container className="py-16 sm:py-24">
        <div className="max-w-2xl">
          <p className="text-[13px] font-medium text-[#9fb2ff]">Why {SITE.name}</p>
          <h2 id="why" className="mt-2 text-[28px] font-semibold leading-tight tracking-[-0.02em] text-white sm:text-[36px]">
            Not another uptime pinger. A reliability desk for every client you look after.
          </h2>
          <p className="mt-3 text-[15.5px] leading-relaxed text-white/65">
            Most monitoring tools tell you <em>that</em> something failed. {SITE.name} tells you what failed, whose problem it is and what to do,
            in words your project manager and your client can read.
          </p>
        </div>

        <div className="mt-10 grid gap-4 lg:grid-cols-3">
          <DemoCard eyebrow="Plain English" title="A 502 becomes a sentence" body="Every failure comes with the reason, whose side it is on and two things to try.">
            <ExplainDemo />
          </DemoCard>
          <DemoCard eyebrow="Import" title="A Postman file becomes monitors" body="Bring what you already have. We read it and set up the checks for you.">
            <ImportDemo />
          </DemoCard>
          <DemoCard eyebrow="Agencies" title="Many clients, one desk" body="Each client gets its own APIs, alerts and a report with your branding.">
            <AgencyDemo />
          </DemoCard>
        </div>

        <ul className="mt-12 grid gap-x-8 gap-y-6 sm:grid-cols-2 lg:grid-cols-4">
          {DIFFERENCES.map(({ Icon, title, body }, i) => (
            <Reveal as="li" key={title} delay={(i % 4) * 0.06} className="flex gap-3">
              <span className="grid size-9 shrink-0 place-items-center rounded-[10px] border border-white/10 bg-white/[0.06] text-[#9fb2ff]">
                <Icon className="size-[18px]" aria-hidden />
              </span>
              <span className="min-w-0">
                <span className="block text-[15px] font-semibold text-white">{title}</span>
                <span className="mt-0.5 block text-[13.5px] leading-relaxed text-white/60">{body}</span>
              </span>
            </Reveal>
          ))}
          <li className="flex items-center">
            <Link href="/compare" className="shade-link inline-flex items-center gap-1.5 text-[14.5px] font-medium text-[#a9bbff]">
              <ShieldCheck className="size-4" aria-hidden /> How we compare, honestly <ArrowRight className="size-4" aria-hidden />
            </Link>
          </li>
        </ul>
      </Container>
    </section>
  );
}
