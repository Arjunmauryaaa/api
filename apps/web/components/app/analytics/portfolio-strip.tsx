"use client";
/** Compact "Portfolio health" strip for /app/overview: a grade per client, linking to /app/analytics. */
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, ChartNoAxesCombined } from "lucide-react";
import { useApi } from "@/lib/api";
import type { PortfolioAnalytics } from "@/lib/types";
import { SkeletonBlock } from "@/components/app/ui";
import { DeltaChip, EASE, GradeBadge, TONE_TEXT, pct, uptimeTone } from "./kit";

export function PortfolioHealthStrip() {
  const reduce = useReducedMotion();
  const { data, error } = useApi<PortfolioAnalytics>("/analytics/portfolio", { range: "7d" });
  if (error) return null;
  const clients = [...(data?.clients ?? [])].sort((a, b) => (a.health_score ?? 101) - (b.health_score ?? 101));
  return (
    <section className="surface-elevated relative mt-5 overflow-hidden rounded-[14px] border border-line/90" aria-label="Portfolio health">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line/80 px-4 py-2.5">
        <h2 className="flex items-center gap-2 text-[13.5px] font-semibold text-ink">
          <ChartNoAxesCombined className="size-3.5 text-accent" aria-hidden /> Portfolio health
          <span className="font-normal text-muted">· last 7 days</span>
          {data && (
            <span className="ml-1 hidden items-center gap-1.5 font-mono text-[12px] font-normal text-muted sm:inline-flex">
              {pct(data.kpis?.uptime_pct?.current, 3)} <DeltaChip kpi={data.kpis?.uptime_pct} good="up" mode="abs" unit=" pp" digits={2} />
            </span>
          )}
        </h2>
        <Link href="/app/analytics" className="group inline-flex items-center gap-1 text-[12.5px] font-medium text-accent">
          Open analytics <ArrowRight className="size-3.5 transition-transform group-hover:translate-x-0.5" aria-hidden />
        </Link>
      </div>
      <div className="flex gap-2 overflow-x-auto px-3 py-3">
        {!data
          ? Array.from({ length: 5 }).map((_, i) => <SkeletonBlock key={i} className="h-[52px] w-[180px] shrink-0 rounded-[10px]" />)
          : clients.map((c, i) => {
              const t = uptimeTone(c.uptime_pct);
              return (
                <motion.div key={c.id} initial={reduce ? false : { opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.35, ease: EASE, delay: reduce ? 0 : i * 0.05 }} className="shrink-0">
                  <Link href={`/app/clients/${c.id}`} className="flex w-[190px] items-center gap-2.5 rounded-[10px] border border-line bg-white px-2.5 py-2 transition-[border-color,box-shadow,transform] hover:-translate-y-px hover:border-line-strong hover:shadow-[var(--shadow-lift)]">
                    <GradeBadge grade={c.health_grade} score={c.health_score} size="sm" components={c.health_components} />
                    <span className="min-w-0">
                      <span className="block truncate text-[12.5px] font-medium text-ink">{c.name}</span>
                      <span className={`block font-mono text-[11.5px] tabular-nums ${t ? TONE_TEXT[t] : "text-muted"}`}>
                        {pct(c.uptime_pct, 2)}
                        {c.open_incidents > 0 && <span className="ml-1.5 font-sans text-bad">{c.open_incidents} open</span>}
                      </span>
                    </span>
                  </Link>
                </motion.div>
              );
            })}
      </div>
    </section>
  );
}
