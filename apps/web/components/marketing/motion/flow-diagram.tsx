import { Bell, Building2, ClipboardCheck, FolderKanban, ListChecks, Radar } from "lucide-react";
import { cn } from "@/lib/cn";
import s from "./motion.module.css";

/**
 * Client → Project → Monitor → Validation → Incident → Report, with request packets travelling along
 * the connector. Server-rendered and pure CSS: labels are always in the HTML; packets are decorative.
 * Horizontal track on lg+, vertical on smaller screens. Reduced motion: static diagram.
 */
const NODES = [
  { Icon: Building2, label: "Client", desc: "The company you work for" },
  { Icon: FolderKanban, label: "Project", desc: "An app or API you maintain" },
  { Icon: Radar, label: "Monitor", desc: "Sends a scheduled request" },
  { Icon: ListChecks, label: "Validation", desc: "Status, latency, JSON, schema" },
  { Icon: Bell, label: "Incident", desc: "Opened on repeated failure" },
  { Icon: ClipboardCheck, label: "Report", desc: "Shared with the client" },
];

const DUR = 7; // seconds per packet trip
const PACKETS = [
  { delay: 0, color: "#3859d6" },
  { delay: DUR / 3, color: "#17a78b" },
  { delay: (2 * DUR) / 3, color: "#d88a24" },
];

function Packet({ color, vertical }: { color: string; vertical?: boolean }) {
  return (
    <span
      className={cn(
        "absolute block size-2.5 rounded-full",
        vertical ? "left-1/2 top-0 -translate-x-1/2 -translate-y-1/2" : "left-0 top-1/2 -translate-x-1/2 -translate-y-1/2",
      )}
      style={{ background: color, boxShadow: `0 0 0 4px ${color}22, 0 0 12px ${color}88` }}
    />
  );
}

export function FlowDiagram({ className }: { className?: string }) {
  const step = DUR / (NODES.length - 1);
  return (
    <div className={cn("relative overflow-x-clip py-2 lg:px-2", className)}>
      {/* Horizontal connector (lg+) */}
      <div aria-hidden className={cn(s.track, "left-[8.33%] right-[8.33%] top-[38px] hidden h-px lg:block")}>
        <div className={cn(s.dashX, "absolute inset-0")} />
        {PACKETS.map((p) => (
          <div
            key={p.delay}
            className={s.packetRunX}
            style={{ ["--dur" as string]: `${DUR}s`, ["--delay" as string]: `${p.delay}s` }}
          >
            <Packet color={p.color} />
          </div>
        ))}
      </div>
      {/* Vertical connector (mobile/tablet) */}
      <div aria-hidden className={cn(s.track, "bottom-[28px] left-[27px] top-[28px] w-px lg:hidden")}>
        <div className={cn(s.dashY, "absolute inset-0")} />
        {PACKETS.map((p) => (
          <div
            key={p.delay}
            className={s.packetRunY}
            style={{ ["--dur" as string]: `${DUR}s`, ["--delay" as string]: `${p.delay}s` }}
          >
            <Packet color={p.color} vertical />
          </div>
        ))}
      </div>

      <ol className="relative grid gap-4 lg:grid-cols-6 lg:gap-3">
        {NODES.map(({ Icon, label, desc }, i) => (
          <li key={label} className="flex items-center gap-4 lg:flex-col lg:items-center lg:gap-3 lg:text-center">
            <span className="relative grid size-[56px] shrink-0 place-items-center rounded-[12px] border border-line-strong bg-surface text-accent shadow-[0_1px_2px_rgb(23_26_34/0.05)] lg:size-[76px]">
              <Icon className="size-5 lg:size-6" aria-hidden />
              {PACKETS.map((p) => (
                <span
                  key={p.delay}
                  aria-hidden
                  className={s.nodeRing}
                  style={{
                    ["--dur" as string]: `${DUR}s`,
                    ["--delay" as string]: `${p.delay + i * step * 0.98}s`,
                    ["--ring" as string]: p.color,
                  }}
                />
              ))}
              <span className="absolute -top-2 -right-2 grid size-5 place-items-center rounded-full border border-line bg-bg font-mono text-[10.5px] text-muted">
                {i + 1}
              </span>
            </span>
            <span>
              <span className="block text-[15px] font-semibold text-ink">{label}</span>
              <span className="mt-0.5 block text-[12.5px] leading-snug text-muted">{desc}</span>
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}
