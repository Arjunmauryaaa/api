import { AlertTriangle, Info, Lightbulb } from "lucide-react";
import { cn } from "@/lib/cn";

/**
 * Long-form text styling without a typography plugin. Wrap article/doc/legal content in <Prose>.
 * Headings: h2 21–22px, h3 17px; body 15–16px; code 13–14px mono. Use `measure` for a ~68ch line length.
 */
export const proseClass = cn(
  "text-[15px] leading-[1.75] text-[#2c313c] sm:text-[16px]",
  "[&_h2]:mt-14 [&_h2]:mb-3 [&_h2]:scroll-mt-24 [&_h2]:text-[22px] [&_h2]:font-semibold [&_h2]:leading-snug [&_h2]:tracking-tight [&_h2]:text-ink",
  "[&_h3]:mt-9 [&_h3]:mb-2 [&_h3]:scroll-mt-24 [&_h3]:text-[17px] [&_h3]:font-semibold [&_h3]:text-ink",
  "[&_p]:my-4 [&_ul]:my-4 [&_ul]:list-disc [&_ul]:pl-6 [&_ol]:my-4 [&_ol]:list-decimal [&_ol]:pl-6 [&_li]:my-1.5 [&_li]:pl-1 [&_li::marker]:text-[#9aa1ae]",
  "[&_a]:font-medium [&_a]:text-accent [&_a]:underline [&_a]:decoration-accent/30 [&_a]:underline-offset-[3px] [&_a:hover]:text-accent-hover [&_a:hover]:decoration-accent",
  "[&_strong]:font-semibold [&_strong]:text-ink",
  "[&_:not(pre)>code]:rounded-[5px] [&_:not(pre)>code]:border [&_:not(pre)>code]:border-line [&_:not(pre)>code]:bg-[#f1f3f7] [&_:not(pre)>code]:px-1.5 [&_:not(pre)>code]:py-px [&_:not(pre)>code]:font-mono [&_:not(pre)>code]:text-[0.86em] [&_:not(pre)>code]:text-ink",
  "[&_table]:my-6 [&_table]:w-full [&_table]:border-separate [&_table]:border-spacing-0 [&_table]:overflow-hidden [&_table]:rounded-[10px] [&_table]:border [&_table]:border-line [&_table]:bg-surface [&_table]:text-[14px] [&_table]:leading-relaxed",
  "[&_th]:border-b [&_th]:border-line [&_th]:bg-[#f7f8fa] [&_th]:px-3.5 [&_th]:py-2.5 [&_th]:text-left [&_th]:text-[13px] [&_th]:font-semibold [&_th]:text-ink",
  "[&_td]:border-b [&_td]:border-line [&_td]:px-3.5 [&_td]:py-2.5 [&_td]:align-top [&_tr:last-child>td]:border-b-0",
  "[&_blockquote]:my-6 [&_blockquote]:border-l-2 [&_blockquote]:border-accent [&_blockquote]:pl-4 [&_blockquote]:text-muted",
  "[&_hr]:my-10 [&_hr]:border-line",
  "[&>*:first-child]:mt-0",
);

export function Prose({
  className,
  children,
  measure = false,
}: {
  className?: string;
  children: React.ReactNode;
  /** Limit line length to ~68 characters for long-form reading. */
  measure?: boolean;
}) {
  return <div className={cn(proseClass, measure && "max-w-[68ch]", className)}>{children}</div>;
}

const CALLOUT = {
  info: { Icon: Info, label: "Note", box: "border-[#cfdcf1] bg-info-soft", head: "text-info" },
  warn: { Icon: AlertTriangle, label: "Caution", box: "border-[#f0d6b2] bg-warn-soft", head: "text-[#a86513]" },
  tip: { Icon: Lightbulb, label: "Tip", box: "border-[#c9ebe2] bg-[#eef8f5]", head: "text-[#0f7f69]" },
} as const;

/** Highlighted note box. Icon + label + title, never colour alone. */
export function Callout({
  tone = "info",
  title,
  children,
}: {
  tone?: keyof typeof CALLOUT;
  title: string;
  children: React.ReactNode;
}) {
  const c = CALLOUT[tone];
  return (
    <aside
      className={cn(
        "not-prose my-6 flex gap-3 rounded-[10px] border px-4 py-3.5 text-[14.5px] leading-relaxed [&_p]:my-1!",
        c.box,
      )}
    >
      <c.Icon className={cn("mt-[3px] size-4 shrink-0", c.head)} aria-hidden />
      <div className="min-w-0">
        <p className={cn("font-semibold", c.head)}>
          <span className="sr-only">{c.label}: </span>
          {title}
        </p>
        <div className="text-ink [&_a]:text-accent [&_a]:underline [&_code]:rounded [&_code]:bg-white/70 [&_code]:px-1 [&_code]:font-mono [&_code]:text-[0.86em]">
          {children}
        </div>
      </div>
    </aside>
  );
}
