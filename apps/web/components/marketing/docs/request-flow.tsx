"use client";
import { motion, useReducedMotion } from "motion/react";
import { Radar, Server } from "lucide-react";

/**
 * Flat illustration of one delivery: a signed request packet travels to your endpoint and a 2xx
 * response travels back. Transform/opacity only; static when reduced motion is preferred.
 */
export function RequestFlow({ endpointLabel = "your endpoint" }: { endpointLabel?: string }) {
  const reduce = useReducedMotion();
  const ease = [0.45, 0, 0.25, 1] as const;
  return (
    <div className="flex items-center gap-3 px-4 py-4" aria-hidden>
      <span className="flex shrink-0 items-center gap-1.5 rounded-[8px] border border-line bg-bg px-2.5 py-1.5 text-[12px] font-medium text-ink">
        <Radar className="size-3.5 text-accent" /> Monitor
      </span>
      <div className="relative h-8 flex-1 overflow-hidden">
        <div className="absolute inset-x-0 top-[9px] border-t border-dashed border-line-strong" />
        <div className="absolute inset-x-0 top-[23px] border-t border-dashed border-line" />
        {reduce ? (
          <>
            <span className="absolute left-1/2 top-[3px] -translate-x-1/2 rounded-[5px] bg-accent px-1.5 font-mono text-[10px] leading-[13px] text-white">
              POST · signed
            </span>
            <span className="absolute left-1/2 top-[17px] -translate-x-1/2 rounded-[5px] bg-ok px-1.5 font-mono text-[10px] leading-[13px] text-white">
              204
            </span>
          </>
        ) : (
          <>
            {/* Full-width wrappers: x percentages are relative to the track width. */}
            <motion.div
              className="absolute inset-x-0 top-[3px]"
              initial={{ x: "0%", opacity: 0 }}
              animate={{ x: ["0%", "0%", "72%", "72%"], opacity: [0, 1, 1, 0] }}
              transition={{ duration: 3.2, times: [0, 0.08, 0.45, 0.52], repeat: Infinity, ease }}
            >
              <span className="inline-block rounded-[5px] bg-accent px-1.5 font-mono text-[10px] leading-[13px] text-white">
                POST · signed
              </span>
            </motion.div>
            <motion.div
              className="absolute inset-x-0 top-[17px]"
              initial={{ x: "88%", opacity: 0 }}
              animate={{ x: ["88%", "88%", "88%", "0%", "0%"], opacity: [0, 0, 1, 1, 0] }}
              transition={{ duration: 3.2, times: [0, 0.5, 0.56, 0.92, 1], repeat: Infinity, ease }}
            >
              <span className="inline-block rounded-[5px] bg-ok px-1.5 font-mono text-[10px] leading-[13px] text-white">
                204
              </span>
            </motion.div>
          </>
        )}
      </div>
      <span className="flex shrink-0 items-center gap-1.5 rounded-[8px] border border-line bg-bg px-2.5 py-1.5 text-[12px] font-medium text-ink">
        <Server className="size-3.5 text-teal" /> {endpointLabel}
      </span>
    </div>
  );
}
