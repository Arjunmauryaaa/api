"use client";
import { CheckCircle2, Circle, Radar, Server } from "lucide-react";
import { useAnimate, useInView, useReducedMotion } from "motion/react";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/cn";
import { SampleLabel } from "../section";

export type ApiExchangeProps = {
  method?: string;
  path?: string;
  host?: string;
  status?: string;
  latency?: string;
  /** Response body lines (rendered as text). */
  json?: string[];
  /** Assertion labels; all pass in the illustration. */
  assertions?: string[];
  className?: string;
};

const DEFAULT_JSON = ['{', '  "data": [', '    { "id": 4182, "total": 1299.5, "status": "paid" }', '  ],', '  "next_cursor": "b3JkZXI6NDE4Mg"', '}'];
const DEFAULT_ASSERT = ["Status code is 200", "Response time < 800 ms", "$.data[*].total is a number", "Matches the orders JSON Schema"];

/**
 * Request → response illustration: the request leaves the monitor, the response returns, JSON lines
 * appear and assertions tick. All content is server-rendered in its final state; the loop only runs
 * after hydration, while visible, and never under reduced motion. Transform/opacity only.
 */
export function ApiExchange({
  method = "GET",
  path = "/v2/orders?limit=1",
  host = "api.northwind.example",
  status = "200 OK",
  latency = "182 ms",
  json = DEFAULT_JSON,
  assertions = DEFAULT_ASSERT,
  className,
}: ApiExchangeProps) {
  const [scope, animate] = useAnimate<HTMLDivElement>();
  const reduce = useReducedMotion();
  const inView = useInView(scope, { margin: "0px 0px -10% 0px" });
  const visible = useRef(false);
  useEffect(() => {
    visible.current = inView;
  }, [inView]);

  useEffect(() => {
    if (reduce) return;
    let alive = true;
    const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
    const waitVisible = async () => {
      while (alive && (!visible.current || document.visibilityState !== "visible")) await sleep(300);
    };
    const q = (sel: string) => scope.current?.querySelectorAll(sel) ?? [];
    const run = async () => {
      while (alive) {
        await waitVisible();
        if (!alive || !scope.current) return;
        // Reset to the start state.
        await Promise.all([
          animate(q("[data-x=reqdot]"), { x: "0%", opacity: 0 }, { duration: 0 }),
          animate(q("[data-x=resdot]"), { x: "0%", opacity: 0 }, { duration: 0 }),
          animate(q("[data-x=reqlabel],[data-x=reslabel]"), { opacity: 0, y: 4 }, { duration: 0 }),
          animate(q("[data-x=line]"), { opacity: 0, x: -6 }, { duration: 0 }),
          animate(q("[data-x=check]"), { opacity: 0, scale: 0.6 }, { duration: 0 }),
          animate(q("[data-x=pending]"), { opacity: 1 }, { duration: 0 }),
          animate(q("[data-x=server]"), { scale: 1 }, { duration: 0 }),
        ]);
        await sleep(350);
        // Request leaves the monitor.
        animate(q("[data-x=reqlabel]"), { opacity: 1, y: 0 }, { duration: 0.25, ease: "easeOut" });
        await animate(q("[data-x=reqdot]"), { opacity: [0, 1, 1, 0], x: ["0%", "100%"] }, { duration: 0.9, ease: [0.45, 0, 0.55, 1] });
        await animate(q("[data-x=server]"), { scale: [1, 1.06, 1] }, { duration: 0.35, ease: "easeOut" });
        // Response returns.
        animate(q("[data-x=reslabel]"), { opacity: 1, y: 0 }, { duration: 0.25, ease: "easeOut" });
        await animate(q("[data-x=resdot]"), { opacity: [0, 1, 1, 0], x: ["0%", "-100%"] }, { duration: 0.9, ease: [0.45, 0, 0.55, 1] });
        // Body lines stream in.
        const lines = Array.from(q("[data-x=line]"));
        for (const l of lines) {
          animate(l, { opacity: 1, x: 0 }, { duration: 0.22, ease: "easeOut" });
          await sleep(90);
        }
        await sleep(200);
        // Assertions tick one by one.
        const checks = Array.from(q("[data-x=check]"));
        const pend = Array.from(q("[data-x=pending]"));
        for (let i = 0; i < checks.length; i++) {
          animate(pend[i], { opacity: 0 }, { duration: 0.15 });
          await animate(checks[i], { opacity: 1, scale: [0.6, 1.12, 1] }, { duration: 0.3, ease: "easeOut" });
          await sleep(160);
        }
        await sleep(2600);
      }
    };
    run();
    return () => {
      alive = false;
    };
  }, [animate, reduce, scope]);

  return (
    <figure
      ref={scope}
      className={cn(
        "overflow-hidden rounded-[12px] border border-line-strong bg-surface shadow-[0_1px_2px_rgb(23_26_34/0.04),0_24px_48px_-28px_rgb(23_26_34/0.25)]",
        className,
      )}
    >
      <div className="flex items-center justify-between gap-3 border-b border-line bg-[#fbfbfc] px-4 py-2.5">
        <figcaption className="text-[12.5px] font-medium text-ink">How a scheduled check works</figcaption>
        <SampleLabel />
      </div>

      <div className="p-4">
        {/* Request / response lane */}
        <div className="flex items-center gap-3">
          <span className="flex shrink-0 flex-col items-center gap-1">
            <span className="grid size-10 place-items-center rounded-[10px] border border-[#d9e0f7] bg-accent-soft text-accent">
              <Radar className="size-5" aria-hidden />
            </span>
            <span className="text-[11px] font-medium text-muted">Monitor</span>
          </span>

          <div className="relative h-16 min-w-0 flex-1">
            <span
              data-x="reqlabel"
              className="absolute left-0 right-0 top-0 truncate text-center font-mono text-[11.5px] text-ink"
            >
              <span className="font-semibold text-info">{method}</span> {path}
            </span>
            <div className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-[repeating-linear-gradient(to_right,var(--color-line-strong)_0_5px,transparent_5px_10px)]" />
            {/* request dot: wrapper spans the lane, translateX(100%) = lane width */}
            <div data-x="reqdot" className="absolute inset-x-0 top-1/2 h-0 opacity-0" aria-hidden>
              <span className="absolute left-0 top-0 block size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-accent shadow-[0_0_0_4px_rgb(56_89_214/0.15),0_0_12px_rgb(56_89_214/0.6)]" />
            </div>
            <div data-x="resdot" className="absolute inset-x-0 top-1/2 h-0 opacity-0" aria-hidden>
              <span className="absolute right-0 top-0 block size-2.5 translate-x-1/2 -translate-y-1/2 rounded-full bg-ok shadow-[0_0_0_4px_rgb(22_132_91/0.15),0_0_12px_rgb(22_132_91/0.6)]" />
            </div>
            <span
              data-x="reslabel"
              className="absolute bottom-0 left-0 right-0 truncate text-center font-mono text-[11.5px] text-ok"
            >
              <CheckCircle2 className="mr-1 inline size-3 -translate-y-px" aria-hidden />
              {status} · {latency}
            </span>
          </div>

          <span className="flex shrink-0 flex-col items-center gap-1">
            <span data-x="server" className="grid size-10 place-items-center rounded-[10px] border border-line-strong bg-bg text-ink">
              <Server className="size-5" aria-hidden />
            </span>
            <span className="max-w-[96px] truncate text-[11px] font-medium text-muted">{host}</span>
          </span>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-[1.2fr_1fr]">
          <div className="min-w-0 rounded-[10px] bg-[#141821] p-3">
            <p className="mb-1.5 font-sans text-[11px] font-medium text-[#8f98ab]">Response body</p>
            <pre className="overflow-hidden font-mono text-[11.5px] leading-[1.6] text-[#e3e7ef]">
              {json.map((l, i) => (
                <span key={i} data-x="line" className="block overflow-hidden text-ellipsis whitespace-pre">
                  {l}
                </span>
              ))}
            </pre>
          </div>
          <ul className="flex flex-col gap-2 rounded-[10px] border border-line p-3">
            <li className="text-[11px] font-medium text-muted">Assertions</li>
            {assertions.map((a) => (
              <li key={a} className="flex items-start gap-2 text-[12px] text-ink">
                <span className="relative mt-px size-3.5 shrink-0">
                  <Circle data-x="pending" className="absolute inset-0 size-3.5 text-line-strong opacity-0" aria-hidden />
                  <CheckCircle2 data-x="check" className="absolute inset-0 size-3.5 text-ok" aria-hidden />
                </span>
                <span>
                  <span className="sr-only">Passed: </span>
                  {a}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </figure>
  );
}
