"use client";
/** "Complete setup": landing page from the hand-off email. Fill one sign-in value (and any missing IDs)
 *  for many waiting monitors at once; they start as soon as nothing is missing. */
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CheckCircle2, KeyRound, Lock, ShieldCheck } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { api, useApi } from "@/lib/api";
import { timeAgo } from "@/lib/format";
import type { MonitorSummary } from "@/lib/types";
import { SuccessBurst } from "@/components/motion/celebrate";
import { MorphStatus } from "@/components/motion/morph-status";
import { useSession } from "@/components/app/session";
import { Card, EmptyState, ErrorState, FormError, PageHeader, SkeletonRows } from "@/components/app/ui";
import { Button, ButtonLink } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { MethodTag } from "@/components/ui/status";
import { useToast } from "@/components/ui/toast";
import { humanizeVar } from "@/lib/imports";
import { AuthIcon, Chip } from "./shared";

type Pending = MonitorSummary & {
  setup_state?: string;
  setup_note?: string | null;
  setup_auth?: {
    type?: string;
    header_name?: string | null;
    label?: string | null;
    requested_to?: string[];
    requested_at?: string;
    needs_values?: string[];
  } | null;
};

export function CredentialsPage() {
  const { can, workspace, switchWorkspace } = useSession();
  const params = useSearchParams();
  const wsParam = params.get("ws");
  const ids = useMemo(() => new Set((params.get("ids") ?? "").split(",").filter(Boolean)), [params]);
  const [showAll, setShowAll] = useState(false);
  const [started, setStarted] = useState<string[]>([]);
  const pending = useApi<Pending[]>("/monitors", { setup_state: "needs_setup", page_size: 200 });
  const live = useApi<Pending[]>(started.length ? "/monitors" : null, { page_size: 200 }, { refreshMs: 3000 });

  useEffect(() => {
    if (wsParam && wsParam !== workspace.id) switchWorkspace(wsParam);
  }, [wsParam, workspace.id, switchWorkspace]);

  const rows = (pending.data ?? []).filter((m) => showAll || !ids.size || ids.has(m.id));
  const groups = useMemo(() => {
    const g = new Map<string, Pending[]>();
    for (const m of rows) {
      const a = m.setup_auth ?? (m.setup_state === "needs_credentials" ? { type: "bearer" } : {});
      const k = `${(a.needs_values ?? []).join(",")}|${a.type ?? ""}|${a.header_name ?? ""}`;
      g.set(k, [...(g.get(k) ?? []), m]);
    }
    return Array.from(g.entries());
  }, [rows]);
  const hidden = (pending.data ?? []).length - rows.length;

  if (!can("manage")) {
    return (
      <>
        <PageHeader title="Complete setup" back={{ href: "/app/monitors", label: "Monitors" }} />
        <Card>
          <EmptyState icon={Lock} title="Admins complete setup" description="Ask a workspace owner to make you an admin, then open this link again." />
        </Card>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Complete setup"
        description="These imported APIs are waiting for a few details: login details or IDs. Passwords and keys are encrypted and never shown again; checks start as soon as you save."
        back={{ href: "/app/monitors", label: "Monitors" }}
      />
      {started.length > 0 && <StartedPanel ids={started} live={live.data} />}
      {pending.error && !pending.data ? (
        <Card>
          <ErrorState error={pending.error} onRetry={pending.reload} />
        </Card>
      ) : pending.loading && !pending.data ? (
        <Card pad={false}>
          <SkeletonRows rows={4} cols={3} />
        </Card>
      ) : rows.length === 0 ? (
        <Card>
          <EmptyState
            icon={ShieldCheck}
            title={started.length ? "All done" : "Nothing is waiting for details"}
            description={started.length ? "Every API here has what it needs." : "Imported APIs that need login details or IDs appear here."}
            action={<ButtonLink href="/app/monitors" variant="secondary">Go to monitors</ButtonLink>}
          />
        </Card>
      ) : (
        <div className="flex flex-col gap-4">
          {ids.size > 0 && hidden > 0 && !showAll && (
            <p className="text-[12.5px] text-muted">
              Showing the {rows.length} from your request.{" "}
              <button type="button" className="font-medium text-accent hover:underline" onClick={() => setShowAll(true)}>
                Show all {pending.data?.length} waiting
              </button>
            </p>
          )}
          {groups.map(([k, list]) => (
            <GroupForm
              key={k}
              list={list}
              onSaved={(done) => {
                setStarted((s) => [...s, ...done]);
                pending.reload();
              }}
            />
          ))}
        </div>
      )}
    </>
  );
}

function GroupForm({ list, onSaved }: { list: Pending[]; onSaved: (ids: string[]) => void }) {
  const toast = useToast();
  const reduce = useReducedMotion();
  const a = list[0].setup_auth ?? (list[0].setup_state === "needs_credentials" ? { type: "bearer" } : {});
  const needVals = a.needs_values ?? [];
  const [checked, setChecked] = useState<Set<string>>(() => new Set(list.map((m) => m.id)));
  const [v, setV] = useState({ token: "", username: "", password: "", api_key: "" });
  const [vals, setVals] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const credLabel = a.type ? (a.label ?? (a.type === "bearer" ? "Access token" : a.type === "basic" ? "Username and password" : `API key (${a.header_name ?? "X-API-Key"})`)) : null;
  const label = [needVals.length ? needVals.map(humanizeVar).join(", ") : null, credLabel].filter(Boolean).join(" + ");
  const credFilled = !a.type || (a.type === "bearer" ? !!v.token.trim() : a.type === "basic" ? !!v.username.trim() && !!v.password : !!v.api_key.trim());
  const valsFilled = needVals.every((n) => (vals[n] ?? "").trim());

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!credFilled || !valsFilled) return setError(new Error("Fill in every field first."));
    if (!checked.size) return setError(new Error("Tick at least one API."));
    setBusy(true);
    setError(null);
    try {
      const auth = !a.type
        ? null
        : a.type === "bearer"
          ? { type: "bearer", token: v.token }
          : a.type === "basic"
            ? { type: "basic", username: v.username, password: v.password }
            : { type: "api_key", api_key: v.api_key, header_name: a.header_name ?? "X-API-Key" };
      const r = needVals.length
        ? await api<{ updated: number; started: number }>("/monitors/setup/complete", { body: { monitor_ids: Array.from(checked), values: vals, auth } })
        : await api<{ updated: number; started: number }>("/monitors/credentials/bulk", { body: { monitor_ids: Array.from(checked), auth } });
      toast({ kind: "success", title: "Saved", description: r.message });
      onSaved(Array.from(checked));
    } catch (x) {
      setError(x);
    } finally {
      setBusy(false);
    }
  }

  return (
    <motion.form
      onSubmit={save}
      initial={reduce ? false : { opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className="surface-elevated rounded-[14px] border border-line"
    >
      <header className="flex items-start gap-3 border-b border-line px-4 py-3.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-accent-soft text-accent">
          <AuthIcon type={a.type ?? "api_key"} className="size-4" />
        </span>
        <div className="min-w-0">
          <h2 className="text-[14.5px] font-semibold text-ink">{label}</h2>
          <p className="text-[12.5px] text-muted">
            {needVals.length ? "Fill once" : "One value"} for {list.length} API{list.length === 1 ? "" : "s"}
            {a.requested_to?.length ? ` · requested ${a.requested_at ? timeAgo(a.requested_at) : ""}` : ""}
          </p>
        </div>
      </header>
      <ul className="divide-y divide-line/80">
        {list.map((m) => (
          <li key={m.id}>
            <label className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-bg/60">
              <input
                type="checkbox"
                className="size-4 accent-[var(--color-accent)]"
                checked={checked.has(m.id)}
                onChange={(e) =>
                  setChecked((s) => {
                    const n = new Set(s);
                    if (e.target.checked) n.add(m.id);
                    else n.delete(m.id);
                    return n;
                  })
                }
              />
              <span className="w-12 shrink-0">
                <MethodTag method={m.method} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium text-ink">{m.name}</span>
                <span className="block truncate font-mono text-[11.5px] text-muted" title={m.url}>
                  {m.url}
                </span>
              </span>
              <span className="hidden text-[12px] text-muted sm:inline">
                {m.client_name} / {m.project_name}
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="flex flex-col gap-3 border-t border-line bg-[#fafbfd] px-4 py-3.5">
        <div className="grid gap-3 sm:grid-cols-2">
          {needVals.map((n) => (
            <Field key={n} label={humanizeVar(n)} hint="For example the ID of a real order or customer on this site.">
              {(p) => <Input {...p} autoComplete="off" value={vals[n] ?? ""} onChange={(e) => setVals({ ...vals, [n]: e.target.value })} />}
            </Field>
          ))}
          {a.type === "bearer" && (
            <Field label="Access token" className="sm:col-span-2">
              {(p) => <Input {...p} type="password" autoComplete="off" value={v.token} onChange={(e) => setV({ ...v, token: e.target.value })} placeholder="Paste the token" />}
            </Field>
          )}
          {a.type === "api_key" && (
            <Field label={`API key (${a.header_name ?? "X-API-Key"})`} className="sm:col-span-2">
              {(p) => <Input {...p} type="password" autoComplete="off" value={v.api_key} onChange={(e) => setV({ ...v, api_key: e.target.value })} placeholder="Paste the key" />}
            </Field>
          )}
          {a.type === "basic" && (
            <>
              <Field label="Username">{(p) => <Input {...p} autoComplete="off" value={v.username} onChange={(e) => setV({ ...v, username: e.target.value })} />}</Field>
              <Field label="Password">{(p) => <Input {...p} type="password" autoComplete="off" value={v.password} onChange={(e) => setV({ ...v, password: e.target.value })} />}</Field>
            </>
          )}
        </div>
        <FormError error={error} />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="flex items-center gap-1 text-[12px] text-muted">
            {a.type === "bearer" || a.type === "api_key" || a.type === "basic" ? (
              <>
                <Lock className="size-3" aria-hidden /> Sign-in details are encrypted on save. Nobody can read them back.
                {needVals.length > 0 && " IDs are saved as part of the address."}
              </>
            ) : (
              "IDs are saved as part of the API’s address. They aren’t secret."
            )}
          </p>
          <Button type="submit" loading={busy}>
            <KeyRound className="size-4" /> Save and start {checked.size} API{checked.size === 1 ? "" : "s"}
          </Button>
        </div>
      </div>
    </motion.form>
  );
}

function StartedPanel({ ids, live }: { ids: string[]; live?: Pending[] }) {
  const reduce = useReducedMotion();
  const rows = (live ?? []).filter((m) => ids.includes(m.id));
  return (
    <AnimatePresence>
      <motion.section
        initial={reduce ? { opacity: 0 } : { opacity: 0, y: -6 }}
        animate={{ opacity: 1, y: 0 }}
        className="surface-elevated mb-5 rounded-[14px] border border-ok/30 p-4"
        aria-live="polite"
      >
        <div className="flex items-center gap-3">
          <SuccessBurst show size={40} label="Monitoring started" />
          <div>
            <h2 className="text-[14.5px] font-semibold text-ink">Monitoring started</h2>
            <p className="text-[12.5px] text-muted">First checks run within seconds. This list updates live.</p>
          </div>
        </div>
        <ul className="mt-3 divide-y divide-line/80 rounded-[10px] border border-line">
          {(rows.length ? rows : ids.map((id) => ({ id }) as Pending)).map((m) => (
            <li key={m.id} className="flex items-center gap-2 px-3 py-2 text-[13px]">
              <CheckCircle2 className="size-4 text-ok" aria-hidden />
              <Link href={`/app/monitors/${m.id}`} className="min-w-0 flex-1 truncate font-medium text-ink hover:text-accent">
                {m.name ?? "Monitor"}
              </Link>
              {m.last_status_code != null && <Chip tone="muted">HTTP {m.last_status_code} · {m.last_latency_ms} ms</Chip>}
              {m.status && <MorphStatus status={m.status} />}
            </li>
          ))}
        </ul>
      </motion.section>
    </AnimatePresence>
  );
}
