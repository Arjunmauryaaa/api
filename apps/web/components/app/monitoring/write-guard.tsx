"use client";
/**
 * Write requests (POST/PUT/PATCH/DELETE) change data in the monitored API. They never run on a schedule
 * until someone turns them on explicitly; a DELETE needs a second, separate confirmation. The backend
 * enforces the same rule (the check runner refuses unconfirmed write monitors).
 */
import { useState } from "react";
import { ShieldAlert } from "lucide-react";
import { api } from "@/lib/api";
import type { MonitorSummary } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { FormError } from "@/components/app/ui";
import { useToast } from "@/components/ui/toast";

export const WRITE_METHODS = ["POST", "PUT", "PATCH", "DELETE"] as const;
export const isWriteMethod = (m: string) => (WRITE_METHODS as readonly string[]).includes(m.toUpperCase());
export const WRITE_COPY = "This request changes data (creates/updates/deletes). We won’t run it automatically unless you turn it on.";
export const DELETE_COPY = "Every check sends this DELETE again, so it deletes the record each time it runs.";

/** True when the monitor is a write request still waiting for its explicit "run it" confirmation. */
export const needsWriteConfirm = (m: Pick<MonitorSummary, "method" | "allow_writes" | "changes_data">) =>
  (m.changes_data ?? isWriteMethod(m.method)) && !m.allow_writes;

/** The two checkboxes used in the wizard and the import review: run on a schedule, and (DELETE) confirm deleting. */
export function WriteConsent({
  method,
  allow,
  confirmDelete,
  onChange,
  compact,
}: {
  method: string;
  allow: boolean;
  confirmDelete: boolean;
  onChange: (v: { allow: boolean; confirmDelete: boolean }) => void;
  compact?: boolean;
}) {
  if (!isWriteMethod(method)) return null;
  const del = method.toUpperCase() === "DELETE";
  return (
    <div className={compact ? "flex flex-col gap-1.5" : "flex flex-col gap-2 rounded-[10px] border border-[#f0d9b5] bg-warn-soft/50 px-3.5 py-3"}>
      {!compact && (
        <p className="flex items-start gap-2 text-[12.5px] text-ink">
          <ShieldAlert className="mt-0.5 size-4 shrink-0 text-[#a86513]" aria-hidden />
          {WRITE_COPY}
        </p>
      )}
      <label className="flex items-start gap-2 text-[12.5px] text-ink">
        <input
          type="checkbox"
          className="mt-0.5 size-4 accent-[var(--color-accent)]"
          checked={allow}
          onChange={(e) => onChange({ allow: e.target.checked, confirmDelete: e.target.checked ? confirmDelete : false })}
        />
        <span>Run it on a schedule anyway{compact ? "" : " (it changes data on every check)"}</span>
      </label>
      {del && allow && (
        <label className="flex items-start gap-2 text-[12.5px] font-medium text-bad">
          <input
            type="checkbox"
            className="mt-0.5 size-4 accent-[var(--color-bad)]"
            checked={confirmDelete}
            onChange={(e) => onChange({ allow, confirmDelete: e.target.checked })}
          />
          <span>I understand: {DELETE_COPY.charAt(0).toLowerCase() + DELETE_COPY.slice(1)}</span>
        </label>
      )}
    </div>
  );
}

/** Dialog that turns a paused write monitor on (POST /monitors/{id}/allow-writes). */
export function WriteConfirmDialog({
  monitor,
  open,
  onClose,
  onDone,
}: {
  monitor: Pick<MonitorSummary, "id" | "name" | "method">;
  open: boolean;
  onClose: () => void;
  onDone?: () => void;
}) {
  const toast = useToast();
  const del = monitor.method.toUpperCase() === "DELETE";
  const [ack, setAck] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const close = () => {
    if (busy) return;
    setAck(false);
    setError(null);
    onClose();
  };
  async function confirm() {
    setBusy(true);
    setError(null);
    try {
      const r = await api(`/monitors/${monitor.id}/allow-writes`, { body: { allow: true, confirm_delete: del && ack, resume: true } });
      toast({ kind: "success", title: `${monitor.name} is on`, description: r.message ?? undefined });
      setBusy(false);
      setAck(false);
      onClose();
      onDone?.();
    } catch (e) {
      setError(e);
      setBusy(false);
    }
  }
  return (
    <Modal
      open={open}
      onClose={close}
      title={del ? "Run this DELETE on a schedule?" : "Run this request on a schedule?"}
      size="sm"
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={busy}>
            Keep it paused
          </Button>
          <Button variant={del ? "danger" : "primary"} loading={busy} disabled={del && !ack} onClick={confirm}>
            Turn it on
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 text-[13.5px] text-muted">
        <p>
          <span className="font-mono font-semibold text-ink">{monitor.method}</span> requests change data. Turned on, “{monitor.name}” sends this
          request on every check, so it creates, updates or deletes records in your API each time.
        </p>
        {del && (
          <label className="flex items-start gap-2 rounded-[9px] border border-bad/30 bg-bad-soft/40 px-3 py-2.5 text-[13px] font-medium text-bad">
            <input type="checkbox" className="mt-0.5 size-4 accent-[var(--color-bad)]" checked={ack} onChange={(e) => setAck(e.target.checked)} />
            <span>I understand: {DELETE_COPY.charAt(0).toLowerCase() + DELETE_COPY.slice(1)}</span>
          </label>
        )}
        {!!error && <FormError error={error} />}
      </div>
    </Modal>
  );
}

/** Callout shown on a monitor page while a write request waits for its confirmation. */
export function WriteHeldCallout({ monitor, canManage, onDone }: { monitor: MonitorSummary; canManage: boolean; onDone?: () => void }) {
  const [open, setOpen] = useState(false);
  if (!needsWriteConfirm(monitor)) return null;
  return (
    <div className="flex flex-col gap-2 rounded-[12px] border border-[#f0d9b5] bg-warn-soft/50 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="flex items-start gap-2 text-[13px] text-ink">
        <ShieldAlert className="mt-0.5 size-4 shrink-0 text-[#a86513]" aria-hidden />
        <span>
          <span className="font-semibold">Paused: this request changes data.</span> {WRITE_COPY.replace(/^This request changes data \(creates\/updates\/deletes\)\. /, "")}
        </span>
      </p>
      {canManage && (
        <Button size="sm" variant="secondary" onClick={() => setOpen(true)} className="shrink-0">
          Turn it on…
        </Button>
      )}
      <WriteConfirmDialog monitor={monitor} open={open} onClose={() => setOpen(false)} onDone={onDone} />
    </div>
  );
}
