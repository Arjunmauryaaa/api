import { Activity, AlertTriangle, CheckCircle2, FolderKanban, XCircle } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * Hero product preview, built in HTML/SVG (not an image). All values are fixed sample data and the
 * preview is labelled as such. Status is shown with icon + text, never colour alone.
 */

const CLIENTS = [
  { name: "Northwind Retail", monitors: 6, uptime: "100%", status: "operational" as const },
  { name: "Kestrel Health", monitors: 5, uptime: "99.97%", status: "degraded" as const },
  { name: "Orbit Logistics", monitors: 4, uptime: "100%", status: "operational" as const },
  { name: "Lumen Finance", monitors: 5, uptime: "99.91%", status: "down" as const },
  { name: "Harbor Travel", monitors: 4, uptime: "100%", status: "operational" as const },
];

// p50 response time in ms, 24 hourly samples (sample data).
const SERIES = [182, 176, 171, 169, 174, 188, 205, 236, 251, 244, 230, 226, 238, 247, 241, 229, 214, 352, 268, 221, 204, 196, 189, 184];

const STATUS = {
  operational: { label: "Operational", Icon: CheckCircle2, cls: "text-ok" },
  degraded: { label: "Degraded", Icon: AlertTriangle, cls: "text-[#a86513]" },
  down: { label: "Down", Icon: XCircle, cls: "text-bad" },
};

function ResponseChart() {
  const w = 520;
  const h = 120;
  const pad = { t: 8, r: 8, b: 18, l: 34 };
  const max = 400;
  const iw = w - pad.l - pad.r;
  const ih = h - pad.t - pad.b;
  const x = (i: number) => pad.l + (i / (SERIES.length - 1)) * iw;
  const y = (v: number) => pad.t + ih - (v / max) * ih;
  const line = SERIES.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const area = `${line} L${x(SERIES.length - 1).toFixed(1)},${pad.t + ih} L${pad.l},${pad.t + ih} Z`;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="h-auto w-full" role="img" aria-label="Sample response time chart: p50 between 169 and 352 milliseconds over 24 hours, with one spike">
      {[0, 200, 400].map((t) => (
        <g key={t}>
          <line x1={pad.l} x2={w - pad.r} y1={y(t)} y2={y(t)} stroke="#e5e8ee" strokeDasharray={t ? "3 3" : undefined} />
          <text x={pad.l - 6} y={y(t) + 3.5} textAnchor="end" fontSize="9.5" fill="#687080" fontFamily="var(--font-mono)">
            {t}
          </text>
        </g>
      ))}
      <path d={area} fill="#3859d6" fillOpacity="0.07" />
      <path d={line} fill="none" stroke="#3859d6" strokeWidth="1.75" strokeLinejoin="round" />
      <circle cx={x(17)} cy={y(352)} r="3" fill="#fff" stroke="#d88a24" strokeWidth="1.75" />
      {["00:00", "06:00", "12:00", "18:00", "23:00"].map((l, i) => (
        <text
          key={l}
          x={x([0, 6, 12, 18, 23][i])}
          y={h - 4}
          textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"}
          fontSize="9.5"
          fill="#687080"
          fontFamily="var(--font-mono)"
        >
          {l}
        </text>
      ))}
    </svg>
  );
}

export function ProductPreview({ className }: { className?: string }) {
  return (
    <figure
      className={cn(
        "overflow-hidden rounded-[12px] border border-line-strong bg-surface shadow-[0_1px_2px_rgb(23_26_34/0.04),0_24px_48px_-24px_rgb(23_26_34/0.25)]",
        className,
      )}
      aria-label="Product preview with sample data"
    >
      <div className="flex items-center justify-between gap-3 border-b border-line bg-[#fbfbfc] px-4 py-2.5">
        <div className="flex items-center gap-2">
          <span className="flex gap-1.5" aria-hidden>
            <span className="size-2.5 rounded-full bg-line-strong" />
            <span className="size-2.5 rounded-full bg-line-strong" />
            <span className="size-2.5 rounded-full bg-line-strong" />
          </span>
          <span className="ml-2 text-[12.5px] font-medium text-ink">Agency workspace</span>
        </div>
        <span className="rounded-[5px] border border-[#f0d6b2] bg-warn-soft px-1.5 py-px text-[11px] font-semibold uppercase tracking-wide text-[#a86513]">
          Sample data
        </span>
      </div>

      <div className="p-4">
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-[10px] border border-line bg-line sm:grid-cols-4">
          {[
            { k: "Client projects", v: "5", Icon: FolderKanban },
            { k: "Monitors", v: "24", Icon: Activity },
            { k: "Uptime (30 days)", v: "99.98%", Icon: CheckCircle2 },
            { k: "Open incidents", v: "2", Icon: AlertTriangle },
          ].map(({ k, v, Icon }) => (
            <div key={k} className="bg-surface px-3 py-2.5">
              <dt className="flex items-center gap-1.5 text-[11.5px] text-muted">
                <Icon className="size-3.5" aria-hidden />
                {k}
              </dt>
              <dd className="mt-0.5 text-[20px] font-semibold tracking-tight text-ink">{v}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-3 grid gap-3 md:grid-cols-[1.25fr_1fr]">
          <div className="flex flex-col rounded-[10px] border border-line p-3">
            <div className="flex items-baseline justify-between">
              <p className="text-[12.5px] font-medium text-ink">Response time, p50</p>
              <p className="font-mono text-[11.5px] text-muted">last 24 h · ms</p>
            </div>
            <div className="mt-2 flex flex-1 items-center">
              <ResponseChart />
            </div>
          </div>
          <div className="rounded-[10px] border border-line">
            <p className="border-b border-line px-3 py-2 text-[12.5px] font-medium text-ink">Clients</p>
            <ul className="divide-y divide-line">
              {CLIENTS.map((c) => {
                const s = STATUS[c.status];
                return (
                  <li key={c.name} className="flex items-center justify-between gap-2 px-3 py-[7px]">
                    <span className="min-w-0">
                      <span className="block truncate text-[12.5px] font-medium text-ink">{c.name}</span>
                      <span className="block font-mono text-[11px] text-muted">
                        {c.monitors} monitors · {c.uptime}
                      </span>
                    </span>
                    <span className={cn("inline-flex shrink-0 items-center gap-1 text-[11.5px] font-medium", s.cls)}>
                      <s.Icon className="size-3.5" aria-hidden />
                      {s.label}
                    </span>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>
      </div>
    </figure>
  );
}
