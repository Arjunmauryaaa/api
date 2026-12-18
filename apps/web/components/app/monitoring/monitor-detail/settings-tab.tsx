"use client";
import { useState } from "react";
import { api, ApiError } from "@/lib/api";
import type { MonitorDetail, Subscription } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";
import { Card, FormError } from "@/components/app/ui";
import { fieldErrorsOf } from "../common";
import { SetupStepNote } from "@/components/app/import/needs-credentials";
import {
  BasicSection,
  ExpectSection,
  NotifySection,
  RequestSection,
  ScheduleSection,
  configFromDetail,
  monitorPayload,
  sectionOfCode,
  sectionOfField,
  validateSection,
  type FormCtx,
  type MonitorConfig,
  type Section,
} from "../monitor-form";

const SECTIONS: { id: Section; title: string; description: string }[] = [
  { id: "basic", title: "Basic information", description: "Name, project, URL and monitor type." },
  { id: "request", title: "Request", description: "Method, headers, query parameters, body and authentication." },
  { id: "schedule", title: "Schedule", description: "How often the check runs." },
  { id: "expect", title: "Expected response", description: "Status codes, latency budget, rules, schema and alerting." },
  { id: "notify", title: "Notifications", description: "Where incident alerts for this monitor are sent." },
];

/** Edit form for a monitor. Mount with `key={monitor.id}` so state initialises from the loaded detail. */
export function SettingsTab({
  monitor,
  sub,
  canManage,
  onSaved,
}: {
  monitor: MonitorDetail;
  sub?: Subscription;
  canManage: boolean;
  onSaved: (m: MonitorDetail) => void;
}) {
  const toast = useToast();
  const [cfg, setCfg] = useState<MonitorConfig>(() => configFromDetail(monitor));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);

  const ctx: FormCtx = {
    mode: "edit",
    storedAuthType: monitor.auth.configured ? monitor.auth.type : null,
    authHint: monitor.auth.hint,
    monitorId: monitor.id,
    sub,
  };

  const set = (patch: Partial<MonitorConfig>) => {
    setCfg((c) => ({ ...c, ...patch }));
    setDirty(true);
    setErrors((e) => {
      const next = { ...e };
      for (const k of Object.keys(patch)) for (const ek of Object.keys(next)) if (ek === k || ek.startsWith(`${k}.`)) delete next[ek];
      return next;
    });
  };

  function focusSection(s: Section) {
    document.getElementById(`settings-${s}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const all: Record<string, string> = {};
    let first: Section | null = null;
    for (const s of SECTIONS) {
      const se = validateSection(s.id, cfg, ctx);
      if (Object.keys(se).length && !first) first = s.id;
      Object.assign(all, se);
    }
    setErrors(all);
    if (first) {
      setError(new Error("Fix the highlighted fields before saving."));
      focusSection(first);
      return;
    }
    setBusy(true);
    try {
      const r = await api<MonitorDetail>(`/monitors/${monitor.id}`, { method: "PATCH", body: monitorPayload(cfg) });
      toast({ kind: "success", title: "Monitor updated", description: "Changes apply from the next check." });
      setCfg((c) => ({ ...c, auth: { ...c.auth, token: "", password: "", api_key: "" } }));
      setDirty(false);
      onSaved(r.data);
    } catch (err) {
      const fe = fieldErrorsOf(err);
      setErrors(fe);
      setError(err);
      const keys = Object.keys(fe);
      const target = keys.length ? sectionOfField(keys[0]) : err instanceof ApiError ? sectionOfCode(err.code) : null;
      if (target) focusSection(target);
    } finally {
      setBusy(false);
    }
  }

  const disabled = !canManage || busy;
  const props = { cfg, set, errors, ctx, disabled };

  return (
    <form onSubmit={save} noValidate className="flex flex-col gap-5">
      <SetupStepNote monitor={monitor} />
      {!canManage && (
        <p className="rounded-[8px] border border-line bg-surface px-3 py-2 text-[13px] text-muted">You have read-only access. Ask an admin to change this monitor&apos;s settings.</p>
      )}
      {SECTIONS.map((s) => (
        <div key={s.id} id={`settings-${s.id}`} className="scroll-mt-20">
          <Card title={s.title}>
            <p className="-mt-1 mb-4 text-[13px] text-muted">{s.description}</p>
            {s.id === "basic" && <BasicSection {...props} />}
            {s.id === "request" && <RequestSection {...props} />}
            {s.id === "schedule" && <ScheduleSection {...props} />}
            {s.id === "expect" && <ExpectSection {...props} />}
            {s.id === "notify" && <NotifySection {...props} />}
          </Card>
        </div>
      ))}
      {canManage && (
        <div className="sticky bottom-0 z-10 -mx-1 flex flex-col gap-2 surface-elevated rounded-[12px] border border-line/95 px-4 py-3 shadow-[var(--shadow-pop)] backdrop-blur-[2px] sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0 flex-1">{error ? <FormError error={error} /> : <p className="text-[13px] text-muted">{dirty ? "You have unsaved changes." : "No unsaved changes."}</p>}</div>
          <div className="flex shrink-0 gap-2">
            <Button
              variant="secondary"
              disabled={!dirty || busy}
              onClick={() => {
                setCfg(configFromDetail(monitor));
                setErrors({});
                setError(null);
                setDirty(false);
              }}
            >
              Discard
            </Button>
            <Button type="submit" loading={busy} disabled={!dirty}>
              Save changes
            </Button>
          </div>
        </div>
      )}
    </form>
  );
}
