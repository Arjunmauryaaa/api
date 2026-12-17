import { FileCode2, TerminalSquare } from "lucide-react";
import { CopyButton } from "@/components/ui/copy-button";
import { cn } from "@/lib/cn";

const LANG_LABEL: Record<string, string> = {
  json: "JSON",
  javascript: "JavaScript",
  js: "JavaScript",
  typescript: "TypeScript",
  ts: "TypeScript",
  python: "Python",
  py: "Python",
  http: "HTTP",
  bash: "Shell",
  sh: "Shell",
  shell: "Shell",
  curl: "cURL",
  yaml: "YAML",
  text: "Text",
};

/**
 * Server-rendered code sample: file label + language badge + copy button, dark surface, horizontal scroll.
 * Content is rendered as text (escaped by React). Optional 1-based `highlight` lines and line numbers.
 */
export function CodeBlock({
  code,
  language,
  title,
  className,
  highlight,
  lineNumbers,
}: {
  code: string;
  language?: string;
  title?: string;
  className?: string;
  highlight?: number[];
  lineNumbers?: boolean;
}) {
  const lang = language ? (LANG_LABEL[language.toLowerCase()] ?? language) : undefined;
  const shell = language && ["bash", "sh", "shell", "curl"].includes(language.toLowerCase());
  const Icon = shell ? TerminalSquare : FileCode2;
  const lines = code.split("\n");
  const hl = new Set(highlight ?? []);
  const showNumbers = lineNumbers ?? false;

  return (
    <figure
      className={cn(
        "not-prose my-6 overflow-hidden rounded-[10px] border border-[#252b38] bg-[#141821] shadow-[0_1px_2px_rgb(23_26_34/0.06)]",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3 border-b border-white/[0.07] bg-[#1a1f2a] py-1.5 pl-3 pr-1.5">
        <figcaption className="flex min-w-0 items-center gap-2">
          <Icon className="size-3.5 shrink-0 text-[#8f98ab]" aria-hidden />
          <span className="truncate font-mono text-[12px] text-[#c9cfdb]">{title ?? lang ?? "code"}</span>
          {lang && title && (
            <span className="shrink-0 rounded-[4px] border border-white/10 px-1.5 py-px text-[10.5px] font-medium uppercase tracking-wide text-[#8f98ab]">
              {lang}
            </span>
          )}
        </figcaption>
        <CopyButton
          value={code}
          label="Copy"
          className="h-7! border-white/10! bg-white/[0.04]! px-2! text-[12px]! text-[#c9cfdb]! hover:border-white/25! hover:bg-white/[0.08]!"
        />
      </div>
      <pre className="overflow-x-auto py-3 font-mono text-[13px] leading-[1.7] text-[#e3e7ef]" tabIndex={0}>
        <code className="block min-w-max">
          {lines.map((line, i) => {
            const n = i + 1;
            return (
              <span
                key={i}
                className={cn(
                  "block pr-4",
                  showNumbers ? "pl-0" : "pl-4",
                  hl.has(n) && "border-l-2 border-[#6d86e8] bg-[#3859d6]/15",
                  hl.has(n) && !showNumbers && "pl-[14px]",
                )}
              >
                {showNumbers && (
                  <span aria-hidden className="mr-4 inline-block w-10 select-none pr-1 text-right text-[#5b6377]">
                    {n}
                  </span>
                )}
                {line || " "}
              </span>
            );
          })}
        </code>
      </pre>
    </figure>
  );
}
