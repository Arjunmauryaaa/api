import { AlertTriangle, CheckCircle2, CircleDashed, PauseCircle, XCircle, Info } from "lucide-react";
import { cn } from "@/lib/cn";

export type StatusKind = "operational" | "degraded" | "down" | "paused" | "pending" | "info";

const map: Record<StatusKind, { label: string; cls: string; Icon: typeof CheckCircle2 }> = {
  operational: { label: "Operational", cls: "bg-ok-soft text-ok", Icon: CheckCircle2 },
  degraded: { label: "Degraded", cls: "bg-warn-soft text-[#a86513]", Icon: AlertTriangle },
  down: { label: "Down", cls: "bg-bad-soft text-bad", Icon: XCircle },
  paused: { label: "Paused", cls: "bg-[#eef0f4] text-muted", Icon: PauseCircle },
  pending: { label: "Pending", cls: "bg-[#eef0f4] text-muted", Icon: CircleDashed },
  info: { label: "Info", cls: "bg-info-soft text-info", Icon: Info },
};

/** Status is never conveyed by colour alone: every badge has an icon and a text label. */
export function StatusBadge({ status, label, className }: { status: StatusKind | string; label?: string; className?: string }) {
  const s = map[(status as StatusKind)] ?? map.pending;
  const Icon = s.Icon;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[12px] font-medium leading-5 whitespace-nowrap transition-colors duration-200",
        s.cls,
        className,
      )}
    >
      <Icon className="size-3.5" aria-hidden />
      {label ?? s.label}
    </span>
  );
}

export function StatusDot({ status, live }: { status: StatusKind | string; live?: boolean }) {
  const color =
    status === "operational" ? "bg-ok" : status === "degraded" ? "bg-warn" : status === "down" ? "bg-bad" : "bg-[#b6bcc8]";
  return (
    <span
      aria-hidden
      className={cn("inline-block size-2 rounded-full shrink-0", color, live && status === "down" && "pulse-bad")}
    />
  );
}

export function Tag({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center rounded-[5px] border border-line bg-bg px-1.5 py-px text-[11.5px] font-medium text-muted", className)}>
      {children}
    </span>
  );
}

export function MethodTag({ method }: { method: string }) {
  const c: Record<string, string> = {
    GET: "text-info",
    POST: "text-ok",
    PUT: "text-[#a86513]",
    PATCH: "text-[#7a5bd0]",
    DELETE: "text-bad",
    HEAD: "text-muted",
  };
  return <span className={cn("font-mono text-[11.5px] font-semibold", c[method] ?? "text-muted")}>{method}</span>;
}
