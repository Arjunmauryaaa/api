/**
 * The public, white-label client status page (server-rendered). Shows only what the public API returns:
 * names the agency chose, daily uptime, problem states and posted updates. No URLs, hosts or details.
 */
import { AlertTriangle, CheckCircle2, CircleHelp, Info, Wrench, XCircle } from "lucide-react";
import { DAY_COLORS, fmtMinutes, safeColor, type PublicComponent, type PublicProblem, type PublicStatusPage } from "@/lib/agency";
import { SITE } from "@/lib/site";
import { AutoRefresh, SubscribeForm } from "./status-page-client";

const OVERALL = {
  operational: { Icon: CheckCircle2, bg: "#e8f5ef", fg: "#16845b" },
  degraded: { Icon: AlertTriangle, bg: "#fdf3e6", fg: "#a2620f" },
  partial: { Icon: AlertTriangle, bg: "#fdf3e6", fg: "#a2620f" },
  outage: { Icon: XCircle, bg: "#fcecec", fg: "#c03b3b" },
  notice: { Icon: Info, bg: "#ebf2fb", fg: "#2f68b0" },
  unknown: { Icon: CircleHelp, bg: "#eef0f4", fg: "#687080" },
} as const;

const COMP_DOT: Record<PublicComponent["state"], string> = {
  operational: "#1f9d6b",
  degraded: "#e0a030",
  outage: "#d94b4b",
  unknown: "#a0a7b4",
};

function fmt(iso: string, tz: string, withDate = true) {
  try {
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: tz,
      ...(withDate ? { day: "numeric", month: "short" } : {}),
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(new Date(iso));
  } catch {
    return iso.slice(0, 16).replace("T", " ");
  }
}

function dayLabel(d: string) {
  return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
}

export function StatusPageView({ page, slug, preview = false }: { page: PublicStatusPage; slug: string; preview?: boolean }) {
  const brand = safeColor(page.brand_color);
  const o = OVERALL[page.overall.state] ?? OVERALL.unknown;
  return (
    <>
      {!preview && <AutoRefresh seconds={60} />}
      <header className="border-b border-line bg-surface" style={{ borderTop: `4px solid ${brand}` }}>
        <div className="mx-auto flex max-w-[860px] flex-wrap items-center justify-between gap-4 px-5 py-5">
          <div className="flex min-w-0 items-center gap-3">
            {page.logo_url && /^https:\/\//.test(page.logo_url) ? (
              // eslint-disable-next-line @next/next/no-img-element -- external, agency-provided logo
              <img src={page.logo_url} alt="" className="h-9 w-auto max-w-[160px] object-contain" referrerPolicy="no-referrer" />
            ) : (
              <span className="grid size-9 place-items-center rounded-[9px] text-[15px] font-bold text-white" style={{ background: brand }} aria-hidden>
                {page.name.slice(0, 1).toUpperCase()}
              </span>
            )}
            <div className="min-w-0">
              <h1 className="truncate text-[18px] font-semibold text-ink">{page.name}</h1>
              <p className="text-[13px] text-muted">Service status</p>
            </div>
          </div>
          {page.subscribe && !preview && <SubscribeForm slug={slug} brand={brand} />}
        </div>
      </header>

      <main className="mx-auto w-full max-w-[860px] flex-1 px-5 py-8">
        {page.intro && <p className="mb-6 whitespace-pre-line text-[15px] leading-relaxed text-ink">{page.intro}</p>}

        <section aria-label="Overall status" className="flex items-center gap-3 rounded-[14px] px-5 py-4" style={{ background: o.bg, color: o.fg }}>
          <o.Icon className="size-6 shrink-0" aria-hidden />
          <p className="text-[17px] font-semibold">{page.overall.text}</p>
        </section>

        {page.active.length > 0 && (
          <section aria-label="Current problems" className="mt-8">
            <h2 className="mb-3 text-[15px] font-semibold text-ink">Happening now</h2>
            <div className="flex flex-col gap-3">
              {page.active.map((p) => (
                <ProblemCard key={p.id} p={p} tz={page.timezone} active />
              ))}
            </div>
          </section>
        )}

        <section aria-label="Services" className="mt-8">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="text-[15px] font-semibold text-ink">Services</h2>
            <span className="text-[12.5px] text-muted">Last {page.history_days} days</span>
          </div>
          {page.components.length === 0 ? (
            <p className="rounded-[12px] border border-line bg-surface px-5 py-6 text-[14px] text-muted">No services are listed yet.</p>
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-[14px] border border-line bg-surface">
              {page.components.map((c) => (
                <ComponentRow key={c.id} c={c} />
              ))}
            </ul>
          )}
          <Legend />
        </section>

        <section aria-label="Past problems" className="mt-10">
          <h2 className="mb-3 text-[15px] font-semibold text-ink">Past problems</h2>
          {page.past.length === 0 ? (
            <p className="text-[14px] text-muted">No problems in the last {page.history_days} days.</p>
          ) : (
            <div className="flex flex-col gap-3">
              {page.past.map((p) => (
                <ProblemCard key={p.id} p={p} tz={page.timezone} />
              ))}
            </div>
          )}
        </section>
      </main>

      <footer className="border-t border-line bg-surface">
        <div className="mx-auto flex max-w-[860px] flex-wrap items-center justify-between gap-2 px-5 py-4 text-[12.5px] text-muted">
          <span>Times shown in {page.timezone}. Updated {fmt(page.updated_at, page.timezone)}.</span>
          {page.powered_by && (
            <a href={`${SITE.url}/?ref=status-page`} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 rounded-full border border-line px-2.5 py-1 hover:text-ink">
              <span className="size-1.5 rounded-full bg-accent" aria-hidden /> Powered by Pulseboard
            </a>
          )}
        </div>
      </footer>
    </>
  );
}

function ComponentRow({ c }: { c: PublicComponent }) {
  return (
    <li className="px-5 py-4">
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[15px] font-medium text-ink">{c.name}</p>
          {c.description && <p className="text-[13px] text-muted">{c.description}</p>}
        </div>
        <span className="inline-flex items-center gap-1.5 text-[13px] font-medium" style={{ color: c.state === "unknown" ? "#687080" : COMP_DOT[c.state] }}>
          <span className="size-2 rounded-full" style={{ background: COMP_DOT[c.state] }} aria-hidden />
          {c.state_label}
        </span>
      </div>
      <div className="flex h-8 items-stretch gap-[2px]" role="img" aria-label={`Daily status of ${c.name} for the last ${c.days.length} days`}>
        {c.days.map((d) => (
          <span
            key={d.date}
            className="min-w-[2px] flex-1 rounded-[2px] transition-opacity hover:opacity-70"
            style={{ background: DAY_COLORS[d.state] }}
            title={`${dayLabel(d.date)}: ${d.state === "none" ? "no data" : d.uptime_pct != null ? `${d.uptime_pct}% up` : ""}${d.state === "major" ? " · problems" : d.state === "minor" ? " · minor problems" : ""}`}
          />
        ))}
      </div>
      <div className="mt-1.5 flex justify-between text-[12px] text-muted">
        <span>{c.days.length} days ago</span>
        <span>{c.uptime_pct != null ? `${c.uptime_pct.toFixed(2)}% uptime` : "No data yet"}</span>
        <span>Today</span>
      </div>
    </li>
  );
}

function Legend() {
  const items: [keyof typeof DAY_COLORS, string][] = [
    ["ok", "Working"],
    ["minor", "Minor problems"],
    ["major", "Problems"],
    ["none", "No data"],
  ];
  return (
    <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[12px] text-muted">
      {items.map(([k, label]) => (
        <span key={k} className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-[2px]" style={{ background: DAY_COLORS[k] }} aria-hidden /> {label}
        </span>
      ))}
    </p>
  );
}

function ProblemCard({ p, tz, active }: { p: PublicProblem; tz: string; active?: boolean }) {
  const tone = p.impact === "notice" ? "#2f68b0" : active ? (p.impact === "degraded" ? "#a2620f" : "#c03b3b") : "#16845b";
  return (
    <article className="rounded-[12px] border border-line bg-surface px-5 py-4" style={active ? { borderLeft: `4px solid ${tone}` } : undefined}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="text-[15px] font-semibold text-ink">
          {p.impact === "notice" && <Wrench className="mr-1.5 inline size-4 align-[-2px] text-muted" aria-hidden />}
          {p.title}
        </h3>
        <span className="rounded-full px-2.5 py-0.5 text-[12px] font-semibold" style={{ color: tone, background: `${tone}14` }}>
          {p.state_label}
        </span>
      </div>
      <p className="mt-0.5 text-[12.5px] text-muted">
        {fmt(p.started_at, tz)}
        {p.resolved_at ? ` · fixed after ${fmtMinutes(p.duration_minutes)}` : p.duration_minutes ? ` · ongoing for ${fmtMinutes(p.duration_minutes)}` : ""}
      </p>
      <ol className="mt-3 flex flex-col gap-2.5 border-l-2 border-line pl-4">
        {p.updates.map((u, i) => (
          <li key={i}>
            <p className="text-[14px] leading-relaxed text-ink">
              <span className="font-semibold">{u.label}</span> · {u.body}
            </p>
            <p className="text-[12px] text-muted">{fmt(u.at, tz)}</p>
          </li>
        ))}
      </ol>
    </article>
  );
}
