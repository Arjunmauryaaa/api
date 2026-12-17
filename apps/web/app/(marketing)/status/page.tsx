import type { Metadata } from "next";
import Link from "next/link";
import { Container } from "@/components/marketing/container";
import { PageHero } from "@/components/marketing/page-hero";
import { Activity } from "lucide-react";
import { SystemStatus } from "@/components/marketing/system-status";
import { pageMetadata } from "@/lib/seo";
import { SITE } from "@/lib/site";

export const metadata: Metadata = pageMetadata({
  title: "System status",
  description: `Live status of the ${SITE.name} API, database, check scheduler and monitor worker, refreshed every 30 seconds.`,
  path: "/status",
});

export default function StatusPage() {
  return (
    <>
      <PageHero
        size="sm"
        eyebrow={
          <>
            <Activity className="size-3.5" aria-hidden /> Status
          </>
        }
        title={`${SITE.name} system status`}
        lead="Live health of the components that run your checks. This page reports the current state only; it is not an uptime guarantee."
      />
      <Container className="py-10 sm:py-12">
        <div className="max-w-[880px]">
        <SystemStatus />
        <p className="mt-8 text-[13.5px] leading-relaxed text-muted">
          If a component is down, scheduled checks may be delayed and incidents may open late. Report problems to{" "}
          <a href={`mailto:${SITE.supportEmail}`} className="text-accent underline underline-offset-2">
            {SITE.supportEmail}
          </a>{" "}
          or through the <Link href="/contact" className="text-accent underline underline-offset-2">contact form</Link>.
        </p>
        </div>
      </Container>
    </>
  );
}
