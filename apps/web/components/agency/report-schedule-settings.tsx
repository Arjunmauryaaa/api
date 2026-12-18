"use client";
/** Automatic weekly / monthly reliability report emailed to a client's contacts. */
import { useState } from "react";
import { CalendarClock, Send } from "lucide-react";
import Link from "next/link";
import { api, ApiError, useApi } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import type { ReportSchedule } from "@/lib/agency";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { ErrorState, FormError, SkeletonBlock, UpgradeNotice } from "@/components/app/ui";
import { Switch } from "@/components/app/ops/shared";

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export function ReportScheduleSettings({ clientId }: { clientId: string }) {
  const sched = useApi<ReportSchedule>(`/clients/${clientId}/report-schedule`);
  if (sched.error) return <ErrorState error={sched.error} onRetry={sched.reload} />;
  if (!sched.data) return <SkeletonBlock className="h-48 w-full rounded-[12px]" />;
  return <Form clientId={clientId} initial={sched.data} onSaved={sched.setData} />;
}

function Form({ clientId, initial, onSaved }: { clientId: string; initial: ReportSchedule; onSaved: (s: ReportSchedule) => void }) {
  const toast = useToast();
  const { can, user } = useSession();
  const manage = can("manage");
  const [enabled, setEnabled] = useState(initial.exists ? initial.enabled : true);
  const [frequency, setFrequency] = useState(initial.frequency);
  const [day, setDay] = useState(initial.day);
  const [recipients, setRecipients] = useState(initial.recipients.join(", "));
  const [busy, setBusy] = useState<"save" | "test" | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [fe, setFe] = useState<string | null>(null);
  const [s, setS] = useState(initial);

  const list = () => recipients.split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);

  async function save() {
    const l = list();
    if (enabled && !l.length) return setFe("Add at least one email address.");
    if (l.some((r) => !/^\S+@\S+\.\S+$/.test(r))) return setFe("One of the addresses isn't valid.");
    setFe(null);
    setBusy("save");
    setError(null);
    try {
      const r = await api<ReportSchedule>(`/clients/${clientId}/report-schedule`, { method: "PUT", body: { enabled, frequency, day, recipients: l } });
      setS(r.data);
      onSaved(r.data);
      toast({ kind: "success", title: r.data.enabled ? "Automatic reports are on" : "Saved", description: r.data.description ?? undefined });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  }

  async function test() {
    setBusy("test");
    setError(null);
    try {
      const r = await api<{ sent_to: string }>(`/clients/${clientId}/report-schedule/test`, { method: "POST" });
      toast({ kind: "success", title: "Test report sent", description: `Check ${r.data.sent_to}. It's exactly what your client will get.` });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="surface-elevated rounded-[12px] border border-line">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[16px] font-semibold text-ink">
            <CalendarClock className="size-4 text-muted" aria-hidden /> Automatic client reports
          </h2>
          <p className="mt-1 max-w-xl text-[13.5px] leading-relaxed text-muted">
            We email your client a short, branded reliability report on a schedule, like: “Your APIs worked 99.7% of the time this month; 2 short problems, both fixed within 15
            minutes.” It links to the full report and a PDF. No technical details are included.
          </p>
        </div>
        {manage && (
          <Button variant="secondary" size="sm" onClick={test} loading={busy === "test"} disabled={!s.allowed} title={`Sends a test to ${user.email}`}>
            <Send className="size-3.5" aria-hidden /> Send me a test
          </Button>
        )}
      </div>
      <div className="flex flex-col gap-4 px-5 py-4">
        {!s.allowed && <UpgradeNotice error={new ApiError(402, "FEATURE_NOT_IN_PLAN", "Client reports are included in the Developer plan and higher.")} />}
        <div className="rounded-[10px] border border-line px-3 py-3">
          <Switch checked={enabled} onChange={setEnabled} disabled={!manage || !s.allowed} label="Send reports automatically" description="You can turn this off any time." />
        </div>
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="How often">
            {(p) => (
              <Select
                {...p}
                value={frequency}
                disabled={!manage}
                onChange={(e) => {
                  const f = e.target.value as "weekly" | "monthly";
                  setFrequency(f);
                  setDay(f === "weekly" ? 0 : 1);
                }}
              >
                <option value="monthly">Every month (covers the previous month)</option>
                <option value="weekly">Every week (covers the previous 7 days)</option>
              </Select>
            )}
          </Field>
          <Field label={frequency === "weekly" ? "Day of the week" : "Day of the month"} hint={`Sent at 9:00 in the client's time zone (${s.timezone}).`}>
            {(p) => (
              <Select {...p} value={day} disabled={!manage} onChange={(e) => setDay(Number(e.target.value))}>
                {frequency === "weekly"
                  ? WEEKDAYS.map((w, i) => (
                      <option key={w} value={i}>
                        {w}
                      </option>
                    ))
                  : Array.from({ length: 28 }, (_, i) => i + 1).map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
              </Select>
            )}
          </Field>
          <Field label="Send to" error={fe ?? undefined} hint="Your client's contacts. Separate addresses with commas. Up to 20." className="md:col-span-2">
            {(p) => <Textarea {...p} rows={2} value={recipients} disabled={!manage} onChange={(e) => setRecipients(e.target.value)} className="font-mono text-[13px]" placeholder="cto@client.com, pm@client.com" />}
          </Field>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 text-[12.5px] text-muted">
          <span>
            {s.enabled && s.next_run_at ? `Next report: ${fmtDateTime(s.next_run_at)}` : "Not scheduled."}
            {s.last_sent_at && ` · Last sent ${fmtDateTime(s.last_sent_at)}`}
            {s.last_report_id && (
              <>
                {" · "}
                <Link href={`/app/reports/${s.last_report_id}`} className="text-accent hover:underline">
                  open last report
                </Link>
              </>
            )}
            {!s.branded && " · Your logo and colour appear on Agency plans."}
          </span>
          {manage && (
            <Button onClick={save} loading={busy === "save"}>
              Save
            </Button>
          )}
        </div>
        {s.last_error && <p className="rounded-[8px] bg-warn-soft px-3 py-2 text-[13px] text-[#8a5410]">Last run: {s.last_error}</p>}
        <FormError error={error} />
        <UpgradeNotice error={error} />
      </div>
    </section>
  );
}
