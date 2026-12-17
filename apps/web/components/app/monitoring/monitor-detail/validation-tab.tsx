"use client";
import Link from "next/link";
import { ArrowUpRight, GitCompare, Lock, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { api, ApiError, useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtDateTime } from "@/lib/format";
import type { MonitorDetail, Subscription } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Field, Input, inputClass } from "@/components/ui/field";
import { StatusBadge } from "@/components/ui/status";
import { useToast } from "@/components/ui/toast";
import { Card, ConfirmDialog, FormError, SkeletonRows, UpgradeNotice } from "@/components/app/ui";
import { useSession } from "@/components/app/session";
import { AssertionBuilder, fromAssertion, toAssertion, validateRules, type RuleRow } from "../assertion-builder";
import { OUTCOME_LABEL, OUTCOME_STATUS, fieldErrorsOf, type BaselineData, type CompareResult, type DryRunResult } from "../common";
import { JsonSchemaEditor, parseSchemaText } from "../editors";
import { ChangesList, FailuresList, ValidationLabel } from "../results";
import { ShapeTable } from "./responses-tab";

function PlanLocked({ children }: { children: React.ReactNode }) {
  return (
    <p className="flex flex-wrap items-center gap-1 text-[12.5px] text-muted">
      <Lock className="size-3.5" aria-hidden /> {children}{" "}
      <Link href="/app/billing" className="inline-flex items-center gap-0.5 font-medium text-accent hover:underline">
        Upgrade <ArrowUpRight className="size-3" aria-hidden />
      </Link>
    </p>
  );
}

/** Prefix-keyed field errors from a 422 on `assertions.N.field`, mapped onto builder keys. */
function assertionErrors(e: unknown): Record<string, string> {
  const fe = fieldErrorsOf(e);
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(fe)) {
    const m = /^assertions\.(\d+)(?:\.(\w+))?/.exec(k);
    if (m) out[`${m[1]}.${m[2] === "path" ? "path" : m[2] === "operator" ? "operator" : "text"}`] = v;
  }
  return out;
}

function RulesCard({
  monitor,
  canManage,
  onSaved,
  onDraft,
}: {
  monitor: MonitorDetail;
  canManage: boolean;
  onSaved: (m: MonitorDetail) => void;
  onDraft: (rows: RuleRow[] | null) => void;
}) {
  const toast = useToast();
  const [rows, setRows] = useState<RuleRow[]>(() => monitor.assertions.map(fromAssertion));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);

  async function save() {
    setError(null);
    const e = validateRules(rows);
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const r = await api<MonitorDetail>(`/monitors/${monitor.id}`, { method: "PATCH", body: { assertions: rows.map(toAssertion) } });
      toast({ kind: "success", title: "Validation rules saved", description: `${rows.length} rule${rows.length === 1 ? "" : "s"} apply from the next check.` });
      setRows(r.data.assertions.map(fromAssertion));
      setDirty(false);
      onDraft(null);
      onSaved(r.data);
    } catch (err) {
      setErrors(assertionErrors(err));
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title="Validation rules"
      action={
        canManage && (
          <div className="flex items-center gap-2">
            {dirty && <span className="text-[12px] text-muted">Unsaved changes</span>}
            <Button size="sm" onClick={save} loading={busy} disabled={!dirty}>
              Save rules
            </Button>
          </div>
        )
      }
    >
      <p className="mb-3 text-[13px] text-muted">
        Rules run against every response. Paths use dot syntax, e.g. <code className="font-mono text-[12px] text-ink">data.items[0].id</code>; header names are case-insensitive.
      </p>
      <AssertionBuilder
        rows={rows}
        onChange={(r) => {
          setRows(r);
          setDirty(true);
          setErrors({});
          onDraft(r);
        }}
        errors={errors}
        disabled={!canManage || busy}
      />
      <div className="mt-3">
        <FormError error={error} />
      </div>
    </Card>
  );
}

function SchemaCard({
  monitor,
  canManage,
  sub,
  onSaved,
  onDraft,
}: {
  monitor: MonitorDetail;
  canManage: boolean;
  sub?: Subscription;
  onSaved: (m: MonitorDetail) => void;
  onDraft: (text: string | null) => void;
}) {
  const toast = useToast();
  const initial = monitor.json_schema ? JSON.stringify(monitor.json_schema, null, 2) : "";
  const [text, setText] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const featureOn = sub ? !!sub.features?.schema_validation : true;
  const parsed = parseSchemaText(text);
  const fieldErr = error instanceof ApiError && error.code === "INVALID_SCHEMA" ? error.message : undefined;

  async function save() {
    setError(null);
    if (parsed.error) return;
    setBusy(true);
    try {
      const r = await api<MonitorDetail>(`/monitors/${monitor.id}`, { method: "PATCH", body: { json_schema: parsed.value } });
      const next = r.data.json_schema ? JSON.stringify(r.data.json_schema, null, 2) : "";
      setText(next);
      setSaved(next);
      onDraft(null);
      toast({ kind: "success", title: parsed.value ? "JSON Schema saved" : "JSON Schema removed" });
      onSaved(r.data);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title="JSON Schema"
      action={
        canManage && (
          <Button size="sm" onClick={save} loading={busy} disabled={text === saved || !!parsed.error || (!featureOn && !!parsed.value)}>
            Save schema
          </Button>
        )
      }
    >
      <JsonSchemaEditor
        value={text}
        onChange={(v) => {
          setText(v);
          setError(null);
          onDraft(v === saved ? null : v);
        }}
        error={fieldErr}
        disabled={!canManage || busy || (!featureOn && !text.trim())}
        label="Schema"
      />
      {!featureOn && (
        <div className="mt-2">
          <PlanLocked>JSON Schema validation isn&apos;t included in your plan.</PlanLocked>
        </div>
      )}
      {!fieldErr && (
        <div className="mt-3">
          <FormError error={error} />
        </div>
      )}
    </Card>
  );
}

type Draft = { rules: RuleRow[] | null; schema: string | null };

function DryRunCard({ monitorId, draft }: { monitorId: string; draft: Draft }) {
  const [status, setStatus] = useState("200");
  const [body, setBody] = useState("");
  const [result, setResult] = useState<DryRunResult | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [local, setLocal] = useState<Record<string, string>>({});

  async function run(e: React.FormEvent) {
    e.preventDefault();
    const errs: Record<string, string> = {};
    const code = Number(status);
    if (!Number.isInteger(code) || code < 100 || code > 599) errs.status_code = "Enter a status code between 100 and 599.";
    if (!body.trim()) errs.body = "Paste a response body to validate.";
    if (body.length > 500_000) errs.body = "Sample is too large (max 500,000 characters).";
    // Unsaved editor state is dry-run too, so rules can be tried before saving them.
    const payload: Record<string, unknown> = { status_code: code, body };
    if (draft.rules) {
      const ruleErrs = validateRules(draft.rules);
      if (Object.keys(ruleErrs).length) errs.body = errs.body ?? "Fix the highlighted validation rules first, or undo your unsaved changes.";
      else payload.assertions = draft.rules.map(toAssertion);
    }
    if (draft.schema !== null) {
      const sch = parseSchemaText(draft.schema);
      if (sch.error) errs.body = errs.body ?? "The unsaved JSON Schema isn't valid JSON.";
      else payload.json_schema = sch.value ?? {};
    }
    setLocal(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api<DryRunResult>(`/monitors/${monitorId}/validate`, { method: "POST", body: payload });
      setResult(r.data);
    } catch (err) {
      setResult(null);
      setLocal(fieldErrorsOf(err));
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card title="Validate a sample response">
      <p className="mb-3 text-[13px] text-muted">
        Paste a response to see how this monitor&apos;s rules, schema and baseline would judge it. Nothing is sent over the network.
      </p>
      {(draft.rules || draft.schema !== null) && (
        <p className="mb-3 flex items-center gap-1.5 rounded-[8px] border border-[#c9d3f5] bg-accent-soft px-3 py-2 text-[12.5px] text-ink">
          <ShieldCheck className="size-3.5 text-accent" aria-hidden />
          Using your unsaved {draft.rules && draft.schema !== null ? "rules and schema" : draft.rules ? "rules" : "schema"}. Save them to apply to scheduled checks.
        </p>
      )}
      <form onSubmit={run} noValidate className="flex flex-col gap-3">
        <Field label="Status code" error={local.status_code}>
          {(p) => <Input {...p} inputMode="numeric" value={status} onChange={(e) => setStatus(e.target.value.replace(/[^\d]/g, ""))} className="w-28 font-mono text-[13px]" />}
        </Field>
        <Field label="Response body" error={local.body}>
          {(p) => (
            <textarea
              {...p}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={8}
              spellCheck={false}
              placeholder='{ "data": { "items": [] } }'
              className={cn(inputClass, "code-area h-auto py-2")}
            />
          )}
        </Field>
        <FormError error={error} />
        <div>
          <Button type="submit" variant="secondary" loading={busy}>
            <ShieldCheck className="size-4" /> Validate sample
          </Button>
        </div>
      </form>
      {result && (
        <div className="mt-4 flex flex-col gap-4 border-t border-line pt-4" aria-live="polite">
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge status={OUTCOME_STATUS[result.outcome]} label={OUTCOME_LABEL[result.outcome]} />
            <ValidationLabel passed={result.validation_passed} />
            {result.reason && <span className="text-[13px] text-muted">{result.reason}</span>}
          </div>
          <div>
            <h4 className="mb-2 text-[12.5px] font-semibold text-ink">Failed rules</h4>
            <FailuresList failures={result.failures} />
          </div>
          <div>
            <h4 className="mb-2 text-[12.5px] font-semibold text-ink">Structure vs. baseline</h4>
            {result.change_severity == null ? <p className="text-[13px] text-muted">No baseline comparison (baseline not enabled or not approved).</p> : <ChangesList changes={result.changes} />}
          </div>
        </div>
      )}
    </Card>
  );
}

function BaselineCard({ monitor, sub, onChanged }: { monitor: MonitorDetail; sub?: Subscription; onChanged: () => void }) {
  const { can } = useSession();
  const toast = useToast();
  const baseline = useApi<BaselineData>(`/monitors/${monitor.id}/baseline`);
  const [compare, setCompare] = useState<CompareResult | null>(null);
  const [comparing, setComparing] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const featureOn = sub ? !!sub.features?.response_comparison : true;
  const canApprove = can("baseline.update");
  const b = baseline.data;

  async function runCompare() {
    setComparing(true);
    setError(null);
    try {
      const r = await api<CompareResult>(`/monitors/${monitor.id}/compare-baseline`, { method: "POST", body: {} });
      setCompare(r.data);
    } catch (err) {
      setCompare(null);
      setError(err);
    } finally {
      setComparing(false);
    }
  }

  async function approve() {
    setError(null);
    try {
      const r = await api<{ id: string; fields: number; approved_at: string }>(`/monitors/${monitor.id}/update-baseline`, { method: "POST", body: { confirm: true } });
      toast({ kind: "success", title: "Baseline approved", description: `${r.data.fields} fields are now the expected structure.` });
      setCompare(null);
      baseline.reload();
      onChanged();
    } catch (err) {
      setError(err);
      throw err; // keeps the confirm dialog open with the error
    }
  }

  return (
    <Card
      title="Baseline"
      action={
        b ? (
          monitor.baseline_enabled ? (
            <StatusBadge status="operational" label="Change detection on" />
          ) : (
            <StatusBadge status="paused" label="Change detection off" />
          )
        ) : undefined
      }
    >
      <p className="mb-3 text-[13px] text-muted">
        The baseline is an approved snapshot of the response structure (paths and types). New responses are compared with it; policy:{" "}
        <span className="font-medium text-ink">{monitor.change_policy}</span>.
      </p>
      {!featureOn && (
        <div className="mb-3">
          <PlanLocked>Response comparison isn&apos;t included in your plan.</PlanLocked>
        </div>
      )}
      {baseline.error ? (
        <FormError error={baseline.error} />
      ) : baseline.loading && b === undefined ? (
        <SkeletonRows rows={2} cols={3} />
      ) : b ? (
        <div className="mb-4">
          <dl className="grid grid-cols-2 gap-3 text-[13px] sm:grid-cols-3">
            <div>
              <dt className="text-[12px] font-medium text-muted">Approved</dt>
              <dd className="text-ink">{fmtDateTime(b.approved_at)}</dd>
            </div>
            <div>
              <dt className="text-[12px] font-medium text-muted">Fields</dt>
              <dd className="font-mono tabular-nums text-ink">{Object.keys(b.shape).length}</dd>
            </div>
            {b.note && (
              <div>
                <dt className="text-[12px] font-medium text-muted">Note</dt>
                <dd className="text-ink">{b.note}</dd>
              </div>
            )}
          </dl>
          <details className="mt-3">
            <summary className="cursor-pointer text-[12.5px] font-medium text-ink">View baseline structure</summary>
            <div className="mt-2">
              <ShapeTable shape={b.shape} />
            </div>
          </details>
        </div>
      ) : (
        <p className="mb-4 rounded-[8px] border border-dashed border-line px-3 py-3 text-[13px] text-muted">
          No baseline approved yet. After a successful check captures a JSON response, approve it as the baseline.
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" onClick={runCompare} loading={comparing} disabled={!b || !featureOn}>
          <GitCompare className="size-3.5" /> Compare latest response with baseline
        </Button>
        {canApprove && (
          <Button size="sm" onClick={() => setConfirm(true)} disabled={!featureOn}>
            Approve latest response as baseline
          </Button>
        )}
      </div>
      {error != null && (
        <div className="mt-3">
          {error instanceof ApiError && error.status === 402 ? <UpgradeNotice error={error} /> : <FormError error={error} />}
        </div>
      )}
      {compare && (
        <div className="mt-4 border-t border-line pt-4" aria-live="polite">
          <p className="mb-3 text-[12.5px] text-muted">Latest response captured {fmtDateTime(compare.sample_captured_at, { second: "2-digit" })}</p>
          <ChangesList changes={compare.changes} />
        </div>
      )}
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        onConfirm={approve}
        title="Approve latest response as baseline?"
        confirmLabel="Approve baseline"
        description={
          <>
            The structure of the most recent captured JSON response replaces the current baseline{b ? ` (approved ${fmtDateTime(b.approved_at)})` : ""}. Future checks are compared with it, and
            change detection is turned on for this monitor. Only approve if the current response is correct.
          </>
        }
      />
    </Card>
  );
}

export function ValidationTab({
  monitor,
  sub,
  onSaved,
  onReload,
}: {
  monitor: MonitorDetail;
  sub?: Subscription;
  onSaved: (m: MonitorDetail) => void;
  onReload: () => void;
}) {
  const { can } = useSession();
  const canManage = can("manage");
  const [draftRules, setDraftRules] = useState<RuleRow[] | null>(null);
  const [draftSchema, setDraftSchema] = useState<string | null>(null);
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <div className="flex min-w-0 flex-col gap-5">
        <RulesCard monitor={monitor} canManage={canManage} onSaved={onSaved} onDraft={setDraftRules} />
        <SchemaCard monitor={monitor} canManage={canManage} sub={sub} onSaved={onSaved} onDraft={setDraftSchema} />
      </div>
      <div className="flex min-w-0 flex-col gap-5">
        <BaselineCard monitor={monitor} sub={sub} onChanged={onReload} />
        <DryRunCard monitorId={monitor.id} draft={{ rules: draftRules, schema: draftSchema }} />
      </div>
    </div>
  );
}
