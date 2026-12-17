"use client";

/**
 * Hero illustration: how an API check works, animated in a loop.
 * Request leaves the probe → reaches the client API → response returns →
 * body is read → assertions are evaluated → incident opens or resolves.
 * Flat 2D, transform/opacity only. Sample data, decorative.
 */
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { AlertTriangle, CheckCircle2, Radar, Server, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";

type Tone = "ok" | "warn" | "bad";
type Check = { label: string; pass: boolean; note?: string };
type Scenario = {
  method: "GET" | "POST";
  host: string;
  path: string;
  status: number;
  statusText: string;
  ms: number;
  tone: Tone;
  body: string[];
  checks: Check[];
  badge?: { tone: Tone; text: string };
};

const SCENARIOS: Scenario[] = [
  {
    method: "GET",
    host: "api.northwind.io",
    path: "/v1/orders?limit=1",
    status: 200,
    statusText: "OK",
    ms: 182,
    tone: "ok",
    body: ["{", '  "data": [{', '    "id": "ord_8KQ2",', '    "status": "paid",', '    "total": 1499', "  }],", '  "has_more": true', "}"],
    checks: [
      { label: "status == 200", pass: true },
      { label: "response time < 800 ms", pass: true },
      { label: "$.data[0].id exists", pass: true },
      { label: "$.data[0].total is number", pass: true },
    ],
  },
  {
    method: "POST",
    host: "pay.lumen.finance",
    path: "/v1/charges",
    status: 500,
    statusText: "Internal Server Error",
    ms: 1204,
    tone: "bad",
    body: ["{", '  "error": "upstream_timeout",', '  "request_id": "req_91f3"', "}"],
    checks: [
      { label: "status == 201", pass: false, note: "got 500" },
      { label: "response time < 800 ms", pass: false, note: "1204 ms" },
      { label: "$.id exists", pass: false },
    ],
    badge: { tone: "bad", text: "Incident opened · team alerted" },
  },
  {
    method: "GET",
    host: "api.kestrel.health",
    path: "/v2/patients/42",
    status: 200,
    statusText: "OK",
    ms: 311,
    tone: "warn",
    body: ["{", '  "id": 42,', '  "name": "A. Rao",', '  "age": "34"', "}"],
    checks: [
      { label: "status == 200", pass: true },
      { label: "response time < 800 ms", pass: true },
      { label: "$.age is number", pass: false, note: "got string" },
    ],
    badge: { tone: "warn", text: "Breaking change detected" },
  },
  {
    method: "POST",
    host: "pay.lumen.finance",
    path: "/v1/charges",
    status: 201,
    statusText: "Created",
    ms: 236,
    tone: "ok",
    body: ["{", '  "id": "ch_3Lw9",', '  "amount": 4900,', '  "currency": "INR"', "}"],
    checks: [
      { label: "status == 201", pass: true },
      { label: "response time < 800 ms", pass: true },
      { label: "$.id exists", pass: true },
    ],
    badge: { tone: "ok", text: "Incident resolved · recovery sent" },
  },
];

// request → server → response → read body & checks → hold
const PHASE_MS = [1000, 520, 1000, 2600, 900];
const PHASES = PHASE_MS.length;
const EASE = [0.65, 0, 0.35, 1] as const;

const TONE = {
  ok: { text: "text-[#33d9a6]", bg: "bg-[#33d9a6]", ring: "ring-[#33d9a6]/40", glow: "shadow-[0_0_14px_3px_rgba(51,217,166,0.65)]", soft: "bg-[#33d9a6]/12 text-[#7ef0cb] ring-1 ring-[#33d9a6]/30" },
  warn: { text: "text-[#f5b341]", bg: "bg-[#f5b341]", ring: "ring-[#f5b341]/40", glow: "shadow-[0_0_14px_3px_rgba(245,179,65,0.65)]", soft: "bg-[#f5b341]/12 text-[#ffd48a] ring-1 ring-[#f5b341]/30" },
  bad: { text: "text-[#ff5a6a]", bg: "bg-[#ff5a6a]", ring: "ring-[#ff5a6a]/40", glow: "shadow-[0_0_14px_3px_rgba(255,90,106,0.65)]", soft: "bg-[#ff5a6a]/12 text-[#ffadb5] ring-1 ring-[#ff5a6a]/30" },
} satisfies Record<Tone, Record<string, string>>;

function Node({
  icon: Icon,
  title,
  sub,
  active,
  tone,
  busy,
}: {
  icon: typeof Radar;
  title: string;
  sub: string;
  active: boolean;
  tone?: Tone;
  busy?: boolean;
}) {
  return (
    <div className="flex w-[118px] flex-col items-center text-center sm:w-[138px]">
      <div
        className={cn(
          "relative grid size-12 place-items-center rounded-[14px] border border-white/12 bg-white/[0.06] transition-[box-shadow,border-color] duration-500",
          active && "border-[#7f9bff]/50 shadow-[0_0_0_4px_rgba(127,155,255,0.12),0_8px_30px_-6px_rgba(91,124,255,0.6)]",
          tone && cn("ring-2", TONE[tone].ring),
        )}
      >
        <Icon className="size-5 text-white/90" aria-hidden />
        {busy && <span className="flow-spin absolute inset-[-5px] rounded-[17px] border-2 border-transparent border-t-[#7f9bff]" />}
      </div>
      <AnimatePresence mode="wait" initial={false}>
        <motion.span
          key={title}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.3 }}
          className="mt-2 block max-w-full truncate font-mono text-[11.5px] text-white/85"
        >
          {title}
        </motion.span>
      </AnimatePresence>
      <span className="text-[11px] text-white/45">{sub}</span>
    </div>
  );
}

function Packet({ dir, tone, run }: { dir: "out" | "back"; tone: Tone | "req"; run: number }) {
  const dot = tone === "req" ? "bg-[#a6c1ff] shadow-[0_0_14px_3px_rgba(127,155,255,0.75)]" : cn(TONE[tone].bg, TONE[tone].glow);
  const tail =
    tone === "req"
      ? "from-transparent to-[#a6c1ff]/80"
      : tone === "ok"
        ? "from-transparent to-[#33d9a6]/80"
        : tone === "warn"
          ? "from-transparent to-[#f5b341]/80"
          : "from-transparent to-[#ff5a6a]/80";
  return (
    <motion.div
      key={run}
      className="pointer-events-none absolute inset-x-0 top-1/2 h-0"
      initial={{ x: dir === "out" ? "0%" : "100%", opacity: 0 }}
      animate={{ x: dir === "out" ? "100%" : "0%", opacity: [0, 1, 1, 1, 0.9] }}
      transition={{ duration: 0.95, ease: EASE }}
    >
      <span
        className={cn(
          "absolute top-1/2 h-[2px] w-14 -translate-y-1/2",
          tail,
          dir === "out" ? "right-full bg-gradient-to-r" : "left-0 bg-gradient-to-l",
        )}
      />
      <span className={cn("absolute left-0 top-1/2 size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full", dot)} />
    </motion.div>
  );
}

export function ApiFlow({ className }: { className?: string }) {
  const reduce = useReducedMotion();
  const [tick, setTick] = useState(0);
  const cycle = Math.floor(tick / PHASES);
  const sc = SCENARIOS[cycle % SCENARIOS.length];
  const phase = reduce ? PHASES - 1 : tick % PHASES;

  useEffect(() => {
    if (reduce) return;
    const id = window.setTimeout(() => setTick((t) => t + 1), PHASE_MS[tick % PHASES]);
    return () => window.clearTimeout(id);
  }, [tick, reduce]);

  const responded = phase >= 2;
  const reading = phase >= 3;

  // Completed checks, newest first (derived from the loop counter).
  const done = phase >= 3 ? cycle + 1 : cycle;
  const log = Array.from({ length: Math.min(done, 4) }, (_, i) => {
    const n = done - 1 - i;
    return { n, s: SCENARIOS[n % SCENARIOS.length] };
  });

  return (
    <div
      role="img"
      aria-label="Illustration: a monitor sends a request to a client API, reads the response, checks it against rules and opens or resolves an incident."
      className={cn("flow-card relative rounded-[18px] p-4 sm:p-5", className)}
    >
      {/* header */}
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-1.5" aria-hidden>
          <span className="size-2.5 rounded-full bg-white/15" />
          <span className="size-2.5 rounded-full bg-white/15" />
          <span className="size-2.5 rounded-full bg-white/15" />
        </div>
        <span className="inline-flex items-center gap-2 rounded-full bg-white/[0.06] px-2.5 py-1 font-mono text-[11px] text-white/60 ring-1 ring-white/10">
          <span className="flow-live relative inline-block size-1.5 rounded-full bg-[#33d9a6] text-[#33d9a6]" />
          check #{(1284 + cycle).toLocaleString("en-US")}
        </span>
      </div>

      {/* request / response lanes */}
      <div className="mt-5 flex items-start justify-between gap-2">
        <Node icon={Radar} title="Pulseboard" sub="scheduled check" active={phase === 0 || reading} />

        <div className="relative mt-1 h-[86px] flex-1">
          {/* request lane */}
          <div className="absolute inset-x-1 top-[14px] h-[18px]">
            <div className="flow-lane absolute inset-x-0 top-1/2 h-px" />
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={`req-${cycle}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: phase <= 1 ? 1 : 0.4, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.35 }}
                className="absolute -top-4 left-1/2 -translate-x-1/2 whitespace-nowrap font-mono text-[11px] text-[#b9c8ff]"
              >
                <span className="font-semibold text-white">{sc.method}</span> {sc.path}
              </motion.span>
            </AnimatePresence>
            {phase === 0 && !reduce && <Packet dir="out" tone="req" run={tick} />}
          </div>
          {/* response lane */}
          <div className="absolute inset-x-1 bottom-[14px] h-[18px]">
            <div className="flow-lane absolute inset-x-0 top-1/2 h-px opacity-70" />
            <AnimatePresence mode="wait" initial={false}>
              {responded && (
                <motion.span
                  key={`res-${cycle}`}
                  initial={{ opacity: 0, y: -4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.35 }}
                  className={cn("absolute -bottom-4 left-1/2 -translate-x-1/2 whitespace-nowrap font-mono text-[11px]", TONE[sc.tone].text)}
                >
                  <span className="font-semibold">{sc.status}</span> {sc.statusText} · {sc.ms} ms
                </motion.span>
              )}
            </AnimatePresence>
            {phase === 2 && !reduce && <Packet dir="back" tone={sc.tone} run={tick} />}
          </div>
        </div>

        <Node
          icon={Server}
          title={sc.host}
          sub="client API"
          active={phase === 1}
          busy={phase === 1 && !reduce}
          tone={responded ? sc.tone : undefined}
        />
      </div>

      {/* response body + assertions */}
      <div className="mt-5 grid gap-3 sm:grid-cols-[1.05fr_1fr]">
        <div className="min-h-[178px] rounded-[12px] bg-black/30 p-3 ring-1 ring-white/[0.07]">
          <div className="mb-2 flex items-center justify-between font-mono text-[10.5px] uppercase tracking-wider text-white/40">
            <span>Response body</span>
            <span>application/json</span>
          </div>
          <AnimatePresence mode="wait" initial={false}>
            {reading ? (
              <motion.pre key={`body-${cycle}`} exit={{ opacity: 0 }} transition={{ duration: 0.25 }} className="font-mono text-[11.5px] leading-[1.6] text-white/80">
                {sc.body.map((line, i) => (
                  <motion.span
                    key={i}
                    className="block"
                    initial={reduce ? false : { opacity: 0, x: -6 }}
                    animate={{ opacity: 1, x: 0 }}
                    transition={{ delay: i * 0.07, duration: 0.3, ease: "easeOut" }}
                  >
                    {line}
                  </motion.span>
                ))}
              </motion.pre>
            ) : (
              <motion.div key={`wait-${cycle}`} exit={{ opacity: 0 }} className="space-y-2 pt-1">
                {[72, 54, 64, 40].map((w, i) => (
                  <div key={i} className="flow-shimmer h-2.5 rounded-full" style={{ width: `${w}%` }} />
                ))}
                <p className="pt-2 font-mono text-[11px] text-white/35">{phase === 1 ? "waiting for response…" : phase === 0 ? "sending request…" : "receiving…"}</p>
              </motion.div>
            )}
          </AnimatePresence>
        </div>

        <div className="flex min-h-[178px] flex-col rounded-[12px] bg-white/[0.04] p-3 ring-1 ring-white/[0.07]">
          <div className="mb-2 font-mono text-[10.5px] uppercase tracking-wider text-white/40">Assertions</div>
          <ul className="space-y-1.5">
            {sc.checks.map((c, i) => {
              const shown = reading;
              return (
                <motion.li
                  key={`${cycle}-${i}`}
                  initial={reduce ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: shown ? 1 : 0.25, y: 0 }}
                  transition={{ delay: shown ? 0.55 + i * 0.22 : 0, duration: 0.3 }}
                  className="flex items-center gap-2 font-mono text-[11.5px] text-white/80"
                >
                  <span className="grid size-4 shrink-0 place-items-center">
                    {shown ? (
                      <motion.span
                        initial={reduce ? false : { scale: 0 }}
                        animate={{ scale: 1 }}
                        transition={{ delay: 0.6 + i * 0.22, type: "spring", stiffness: 500, damping: 22 }}
                      >
                        {c.pass ? (
                          <CheckCircle2 className="size-4 text-[#33d9a6]" aria-hidden />
                        ) : (
                          <XCircle className="size-4 text-[#ff5a6a]" aria-hidden />
                        )}
                      </motion.span>
                    ) : (
                      <span className="size-3 rounded-full border border-white/25" />
                    )}
                  </span>
                  <span className="truncate">{c.label}</span>
                  {shown && c.note && <span className="ml-auto shrink-0 text-[10.5px] text-white/45">{c.note}</span>}
                </motion.li>
              );
            })}
          </ul>
          <div className="mt-auto pt-3">
            <AnimatePresence mode="wait">
              {reading && sc.badge && (
                <motion.div
                  key={`badge-${cycle}`}
                  initial={reduce ? false : { opacity: 0, y: 8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ delay: 0.6 + sc.checks.length * 0.22, duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                  className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium", TONE[sc.badge.tone].soft)}
                >
                  {sc.badge.tone === "ok" ? (
                    <CheckCircle2 className="size-3.5" aria-hidden />
                  ) : (
                    <AlertTriangle className="size-3.5" aria-hidden />
                  )}
                  {sc.badge.text}
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* live log */}
      <div className="mt-3 rounded-[12px] bg-black/20 p-2 ring-1 ring-white/[0.06]">
        <ul className="relative h-[104px] overflow-hidden">
          <AnimatePresence initial={false}>
            {log.map(({ n, s }, i) => (
              <motion.li
                key={n}
                layout
                initial={{ opacity: 0, y: -14 }}
                animate={{ opacity: 1 - i * 0.18, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
                className="flex h-[26px] items-center gap-2.5 px-1.5 font-mono text-[11px] text-white/70"
              >
                <span className={cn("size-1.5 shrink-0 rounded-full", TONE[s.tone].bg)} />
                <span className="w-9 shrink-0 font-semibold text-white/85">{s.method}</span>
                <span className="min-w-0 flex-1 truncate">
                  {s.host}
                  <span className="text-white/45">{s.path}</span>
                </span>
                <span className={cn("shrink-0", TONE[s.tone].text)}>{s.status}</span>
                <span className="w-14 shrink-0 text-right text-white/45">{s.ms} ms</span>
              </motion.li>
            ))}
          </AnimatePresence>
          {log.length === 0 && <li className="px-1.5 pt-1 font-mono text-[11px] text-white/30">results appear here…</li>}
        </ul>
      </div>
    </div>
  );
}
