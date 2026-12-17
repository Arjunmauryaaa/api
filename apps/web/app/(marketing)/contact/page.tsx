import type { Metadata } from "next";
import Link from "next/link";
import { Activity, ArrowRight, BookOpen, Building2, LifeBuoy, Mail, ShieldCheck } from "lucide-react";
import { PageHero } from "@/components/marketing/page-hero";
import { Container } from "@/components/marketing/container";
import { IconTile } from "@/components/marketing/section";
import { ContactForm } from "@/components/marketing/contact-form";
import { pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "Contact",
  description: `Contact the ${SITE.name} team about sales, Enterprise plans, support or partnerships. We reply by email.`,
  path: "/contact",
});

const TOPICS = [
  { Icon: Building2, t: "Plans & Enterprise", d: "Higher limits, invoicing, onboarding many clients." },
  { Icon: LifeBuoy, t: "Support", d: "Something not working as expected in your workspace." },
  { Icon: BookOpen, t: "Feedback & tool ideas", d: "A free tool you wish existed, or one that could be better." },
];

const NEXT = [
  "Your message arrives in our shared inbox.",
  "A person reads it; there is no bot triage.",
  "We reply by email to the address you give.",
];

const QUICK = [
  { href: "/docs", Icon: BookOpen, label: "Getting-started docs", d: "Setup, assertions, webhooks" },
  { href: "/status", Icon: Activity, label: "System status", d: "Live component health" },
  { href: "/security", Icon: ShieldCheck, label: "Security", d: "Safeguards and disclosure" },
];

export default function ContactPage() {
  return (
    <>
      <PageHero
        eyebrow={
          <>
            <Mail className="size-3.5" aria-hidden /> Contact
          </>
        }
        title="Talk to us"
        lead="Questions about plans, Enterprise needs, a bug or an idea for a free tool? Send a message and we will reply by email."
      >
        <ul className="mt-7 grid gap-3 sm:grid-cols-3">
          {TOPICS.map(({ Icon, t, d }) => (
            <li key={t} className="flex gap-3 rounded-[10px] border border-line bg-surface p-3.5">
              <IconTile>
                <Icon className="size-4" aria-hidden />
              </IconTile>
              <span>
                <span className="block text-[14px] font-semibold text-ink">{t}</span>
                <span className="block text-[12.5px] leading-snug text-muted">{d}</span>
              </span>
            </li>
          ))}
        </ul>
      </PageHero>

      <Container className="grid gap-8 py-12 sm:py-16 lg:grid-cols-[1.55fr_1fr]">
        <section aria-labelledby="form-title">
          <h2 id="form-title" className="mb-4 text-[20px] font-semibold tracking-tight text-ink">
            Send a message
          </h2>
          <ContactForm />
        </section>

        <aside className="flex flex-col gap-4 text-[14px]">
          <div className="rounded-[12px] border border-line bg-surface p-5">
            <h2 className="text-[15px] font-semibold text-ink">What happens next</h2>
            <ol className="mt-3 flex flex-col gap-3">
              {NEXT.map((n, i) => (
                <li key={n} className="flex gap-3 text-muted">
                  <span className="grid size-6 shrink-0 place-items-center rounded-full border border-line-strong bg-bg font-mono text-[12px] text-ink">
                    {i + 1}
                  </span>
                  <span className="pt-0.5">{n}</span>
                </li>
              ))}
            </ol>
          </div>

          <div className="rounded-[12px] border border-line bg-surface p-5">
            <h2 className="text-[15px] font-semibold text-ink">Prefer email?</h2>
            <dl className="mt-3 flex flex-col gap-3">
              <div>
                <dt className="flex items-center gap-1.5 text-[12.5px] text-muted">
                  <LifeBuoy className="size-3.5" aria-hidden /> Support and sales
                </dt>
                <dd>
                  <a href={`mailto:${SITE.supportEmail}`} className="font-medium text-accent hover:text-accent-hover">
                    {SITE.supportEmail}
                  </a>
                </dd>
              </div>
              <div>
                <dt className="flex items-center gap-1.5 text-[12.5px] text-muted">
                  <ShieldCheck className="size-3.5" aria-hidden /> Security reports (private)
                </dt>
                <dd>
                  <a href={`mailto:${SITE.securityEmail}`} className="font-medium text-accent hover:text-accent-hover">
                    {SITE.securityEmail}
                  </a>
                </dd>
              </div>
            </dl>
          </div>

          <nav aria-label="Helpful links" className="rounded-[12px] border border-line bg-surface p-2">
            <ul>
              {QUICK.map(({ href, Icon, label, d }) => (
                <li key={href}>
                  <Link href={href} className="group flex items-center gap-3 rounded-[9px] p-3 hover:bg-bg">
                    <Icon className="size-4 shrink-0 text-muted" aria-hidden />
                    <span className="min-w-0 flex-1">
                      <span className="block font-medium text-ink">{label}</span>
                      <span className="block text-[12.5px] text-muted">{d}</span>
                    </span>
                    <ArrowRight className="size-4 text-muted transition-transform group-hover:translate-x-0.5 group-hover:text-ink motion-reduce:transform-none" aria-hidden />
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        </aside>
      </Container>
    </>
  );
}
