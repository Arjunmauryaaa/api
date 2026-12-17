"use client";
/** Presentational pieces shared across the ops pages. */
import { useId, useMemo } from "react";
import { cn } from "@/lib/cn";
import { Select } from "@/components/ui/field";
import { StatusBadge } from "@/components/ui/status";
import { URL_RE } from "./hooks";

export type IncidentStatus = "open" | "acknowledged" | "investigating" | "resolved" | "closed";
export const ACTIVE_STATUSES: IncidentStatus[] = ["open", "acknowledged", "investigating"];
export const isActive = (s: string) => (ACTIVE_STATUSES as string[]).includes(s);

const INCIDENT_STATUS: Record<IncidentStatus, { status: string; label: string }> = {
  open: { status: "down", label: "Open" },
  acknowledged: { status: "degraded", label: "Acknowledged" },
  investigating: { status: "info", label: "Investigating" },
  resolved: { status: "operational", label: "Resolved" },
  closed: { status: "paused", label: "Closed" },
};

export function IncidentStatusBadge({ status }: { status: string }) {
  const s = INCIDENT_STATUS[status as IncidentStatus] ?? { status: "pending", label: status };
  return <StatusBadge status={s.status} label={s.label} />;
}

/** Red dot that pulses while an incident is active and goes still (grey) once it is resolved. */
export function ActivePulse({ active, className }: { active: boolean; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-block size-2 shrink-0 rounded-full", active ? "pulse-bad bg-bad" : "bg-[#c3c8d2]", className)}
    />
  );
}

/** IANA time zones from the browser, with the current value always present. */
export function TimezoneSelect({ value, onChange, id, ...rest }: { value: string; onChange: (v: string) => void; id?: string } & Omit<React.SelectHTMLAttributes<HTMLSelectElement>, "value" | "onChange">) {
  const zones = useMemo(() => {
    let list: string[] = [];
    try {
      list = Intl.supportedValuesOf("timeZone");
    } catch {
      list = [];
    }
    const set = new Set(["UTC", ...list]);
    if (value) set.add(value);
    return Array.from(set);
  }, [value]);
  return (
    <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} {...rest}>
      {zones.map((z) => (
        <option key={z} value={z}>
          {z.replace(/_/g, " ")}
        </option>
      ))}
    </Select>
  );
}

export function browserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** Accessible on/off switch. */
export function Switch({
  checked,
  onChange,
  label,
  description,
  disabled,
}: {
  checked: boolean;
  onChange: (v: boolean) => void;
  label: React.ReactNode;
  description?: React.ReactNode;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <label htmlFor={id} className="text-[13.5px] font-medium text-ink">
          {label}
        </label>
        {description && <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">{description}</p>}
      </div>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          "relative mt-0.5 inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors duration-150 disabled:opacity-50",
          checked ? "bg-accent" : "bg-[#d4d8e1]",
        )}
      >
        <span
          aria-hidden
          className={cn("inline-block size-4 rounded-full bg-white shadow-sm transition-transform duration-150", checked ? "translate-x-[18px]" : "translate-x-0.5")}
        />
      </button>
    </div>
  );
}

/** Label/value list laid out as a two-column grid with hairline dividers. */
export function InfoList({ items, className }: { items: { label: string; value: React.ReactNode; mono?: boolean }[]; className?: string }) {
  return (
    <dl className={cn("divide-y divide-line", className)}>
      {items.map((it) => (
        <div key={it.label} className="grid grid-cols-[minmax(110px,38%)_1fr] gap-3 py-2.5 text-[13.5px]">
          <dt className="text-muted">{it.label}</dt>
          <dd className={cn("min-w-0 break-words text-ink", it.mono && "font-mono text-[12.5px] tabular-nums")}>{it.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Plain text with URLs turned into links (dev mailbox, email bodies). */
export function Linkified({ text, className }: { text: string; className?: string }) {
  const parts = text.split(URL_RE);
  return (
    <p className={cn("whitespace-pre-wrap break-words", className)}>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <a key={i} href={p} className="font-mono text-[12.5px] text-accent underline-offset-2 hover:underline" target="_blank" rel="noreferrer">
            {p}
          </a>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </p>
  );
}

/** Usage meter: label, value/limit and a thin bar that turns amber at 80% and red at 100%. */
export function Meter({ label, used, limit }: { label: string; used: number; limit: number }) {
  const pct = limit > 0 ? Math.min(100, (used / limit) * 100) : 100;
  const tone = pct >= 100 ? "bg-bad" : pct >= 80 ? "bg-warn" : "bg-accent";
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-[13px]">
        <span className="text-muted">{label}</span>
        <span className="font-mono tabular-nums text-ink">
          {used}
          <span className="text-muted"> / {limit}</span>
        </span>
      </div>
      <div
        className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-[#eef0f4]"
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={limit}
        aria-valuenow={used}
      >
        <div className={cn("h-full rounded-full transition-[width] duration-300", tone)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

/** A filter toolbar row above a table. */
export function FilterBar({ children, className }: { children: React.ReactNode; className?: string }) {
  return <div className={cn("flex flex-wrap items-end gap-2 border-b border-line px-4 py-3", className)}>{children}</div>;
}

export function FilterSelect({
  label,
  value,
  onChange,
  children,
  className,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  children: React.ReactNode;
  className?: string;
}) {
  const id = useId();
  return (
    <div className={cn("flex min-w-[150px] flex-col gap-1", className)}>
      <label htmlFor={id} className="text-[11.5px] font-medium text-muted">
        {label}
      </label>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)} className="h-8 text-[13px]">
        {children}
      </Select>
    </div>
  );
}

export const ROLE_INFO: Record<string, { label: string; text: string }> = {
  owner: { label: "Owner", text: "Full control, including billing, plan changes and deleting the workspace. Can grant any role." },
  admin: { label: "Admin", text: "Manages clients, projects, monitors, alerts, reports, team members and workspace settings. No billing." },
  member: { label: "Member", text: "Works incidents and runs checks. Can be limited to selected clients." },
  viewer: { label: "Viewer", text: "Read-only access to dashboards, monitors, incidents and reports." },
};

export const REPORT_KINDS: Record<string, string> = {
  monthly: "Monthly reliability",
  weekly: "Weekly uptime",
  client: "Client reliability",
  project: "Project reliability",
  incident: "Incident summary",
  response_time: "Response time",
};
