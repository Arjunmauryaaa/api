"use client";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CheckCircle2, Info, X, XCircle } from "lucide-react";
import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";

type ToastKind = "success" | "error" | "info";
type Toast = { id: number; kind: ToastKind; title: string; description?: string };

const Ctx = createContext<{ push: (t: Omit<Toast, "id">) => void } | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seq = useRef(0);
  const reduce = useReducedMotion();

  const dismiss = useCallback((id: number) => setToasts((t) => t.filter((x) => x.id !== id)), []);
  const push = useCallback(
    (t: Omit<Toast, "id">) => {
      const id = ++seq.current;
      setToasts((list) => [...list.slice(-3), { ...t, id }]);
      setTimeout(() => dismiss(id), t.kind === "error" ? 7000 : 4000);
    },
    [dismiss],
  );
  const value = useMemo(() => ({ push }), [push]);

  return (
    <Ctx.Provider value={value}>
      {children}
      <div className="fixed bottom-4 right-4 z-[100] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2" aria-live="polite">
        <AnimatePresence initial={false}>
          {toasts.map((t) => {
            const Icon = t.kind === "success" ? CheckCircle2 : t.kind === "error" ? XCircle : Info;
            const color = t.kind === "success" ? "text-ok" : t.kind === "error" ? "text-bad" : "text-info";
            return (
              <motion.div
                key={t.id}
                layout={!reduce}
                initial={reduce ? false : { opacity: 0, x: 48, scale: 0.96 }}
                animate={{ opacity: 1, x: 0, scale: 1 }}
                exit={reduce ? { opacity: 0 } : { opacity: 0, x: 64, scale: 0.96, transition: { duration: 0.16 } }}
                transition={reduce ? { duration: 0.15 } : { type: "spring", stiffness: 420, damping: 32 }}
                role={t.kind === "error" ? "alert" : "status"}
                className="relative flex items-start gap-3 overflow-hidden rounded-[12px] border border-line bg-surface/95 p-3 shadow-[0_1px_0_rgb(255_255_255/0.9)_inset,0_18px_40px_-14px_rgb(18_23_37/0.35)] backdrop-blur"
              >
                <span
                  aria-hidden
                  className={`absolute inset-y-0 left-0 w-[3px] ${t.kind === "success" ? "bg-ok" : t.kind === "error" ? "bg-bad" : "bg-info"}`}
                />
                {!reduce && (
                  <motion.span
                    aria-hidden
                    className={`absolute bottom-0 left-0 h-[2px] w-full origin-left ${t.kind === "success" ? "bg-ok/40" : t.kind === "error" ? "bg-bad/40" : "bg-info/40"}`}
                    initial={{ scaleX: 1 }}
                    animate={{ scaleX: 0 }}
                    transition={{ duration: t.kind === "error" ? 7 : 4, ease: "linear" }}
                  />
                )}
                <Icon className={`mt-0.5 size-4 shrink-0 ${color}`} aria-hidden />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-ink">{t.title}</p>
                  {t.description && <p className="mt-0.5 text-[13px] text-muted break-words">{t.description}</p>}
                </div>
                <button onClick={() => dismiss(t.id)} className="text-muted hover:text-ink" aria-label="Dismiss notification">
                  <X className="size-4" />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </Ctx.Provider>
  );
}

export function useToast() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx.push;
}
