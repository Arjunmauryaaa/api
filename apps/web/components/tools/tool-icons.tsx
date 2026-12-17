import {
  Activity,
  Braces,
  CalendarClock,
  FileCode2,
  FileJson,
  GitCompare,
  Gauge,
  KeyRound,
  ListChecks,
  Network,
  ScanSearch,
  ShieldCheck,
  Terminal,
  type LucideIcon,
} from "lucide-react";
import { cn } from "@/lib/cn";
import type { ToolCategory, ToolInfo, ToolSlug } from "@/lib/tools/registry";

/** Presentation-only mapping (the registry stays pure data). */
export const TOOL_ICON: Record<ToolSlug, LucideIcon> = {
  "json-formatter": Braces,
  "json-validator": ShieldCheck,
  "json-diff": GitCompare,
  "json-schema-generator": FileJson,
  "api-response-validator": ListChecks,
  "api-status-checker": Activity,
  "response-time-checker": Gauge,
  "http-status-code-lookup": ScanSearch,
  "jwt-decoder": KeyRound,
  "curl-to-fetch": Terminal,
  "curl-to-python": FileCode2,
  "cron-expression-parser": CalendarClock,
  "openapi-viewer": Network,
};

/** Subtle per-category accents: tile background/border/icon colour and a thin top rule colour. */
export const CATEGORY_ACCENT: Record<ToolCategory, { tile: string; rule: string; text: string }> = {
  json: { tile: "border-[#d9e0f7] bg-accent-soft text-accent", rule: "bg-accent", text: "text-accent" },
  "api-testing": { tile: "border-[#c9ebe2] bg-[#e9f7f3] text-teal", rule: "bg-teal", text: "text-teal" },
  http: { tile: "border-[#cfdcf1] bg-info-soft text-info", rule: "bg-info", text: "text-info" },
  auth: { tile: "border-[#f0d6b2] bg-warn-soft text-[#a86513]", rule: "bg-warn", text: "text-[#a86513]" },
  "dev-utils": { tile: "border-[#e0d8f3] bg-[#f3effc] text-[#6a4fc4]", rule: "bg-[#7a5bd0]", text: "text-[#6a4fc4]" },
  docs: { tile: "border-line-strong bg-bg text-ink", rule: "bg-ink", text: "text-ink" },
};

export function toolAccent(t: Pick<ToolInfo, "categories">) {
  return CATEGORY_ACCENT[t.categories[0] ?? "json"];
}

/** Icon tile for a tool (decorative; the tool name always appears next to it). */
export function ToolIconTile({
  tool,
  size = "md",
  className,
}: {
  tool: Pick<ToolInfo, "slug" | "categories">;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const Icon = TOOL_ICON[tool.slug];
  return (
    <span
      aria-hidden
      className={cn(
        "grid shrink-0 place-items-center border",
        size === "sm" && "size-8 rounded-[8px]",
        size === "md" && "size-10 rounded-[10px]",
        size === "lg" && "size-12 rounded-[12px]",
        toolAccent(tool).tile,
        className,
      )}
    >
      <Icon className={size === "lg" ? "size-6" : size === "md" ? "size-5" : "size-4"} />
    </span>
  );
}
