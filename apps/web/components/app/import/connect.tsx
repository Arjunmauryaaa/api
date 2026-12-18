"use client";
/** Step 3: client/project, base address, variables (plain labels), and how each group signs in. */
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Eye, EyeOff, Globe, Lock, Plus, ShieldCheck, Users } from "lucide-react";
import { useState } from "react";
import { api, useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import type { ImportData } from "@/lib/imports";
import type { Client, Project } from "@/lib/types";
import { useSession } from "@/components/app/session";
import { FormError } from "@/components/app/ui";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { useClientOptions } from "@/components/app/monitoring/project-form";
import { AuthIcon, ChoiceCard, authSentence, emptyCred, type CredChoice, type FlowState } from "./shared";

type Member = { id: string; user_id: string; email: string; full_name: string; role: string };

function humanize(name: string) {
  const s = name.replace(/^(query|body)_/, "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_.-]+/g, " ").trim();
  if (/^base ?url$/i.test(s)) return "Website address of the API";
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function ConnectStep({
  data,
  state,
  set,
  errors,
}: {
  data: ImportData;
  state: FlowState;
  set: (p: Partial<FlowState>) => void;
  errors: Record<string, string>;
}) {
  const reduce = useReducedMotion();
  const { workspace } = useSession();
  const clients = useClientOptions();
  const projects = useApi<Project[]>(state.clientId ? "/projects" : null, { client_id: state.clientId, page_size: 200 });
  const members = useApi<{ members: Member[] }>(`/workspaces/${workspace.id}/members`);
  const [newClient, setNewClient] = useState("");
  const [clientBusy, setClientBusy] = useState(false);
  const [clientErr, setClientErr] = useState<unknown>(null);
  const [reveal, setReveal] = useState<Record<string, boolean>>({});

  const selected = new Set(state.selected);
  const schemes = data.auth_schemes.filter((s) => s.applies_to.some((k) => selected.has(k)));
  const used = new Set<string>();
  for (const c of data.candidates) if (selected.has(c.key)) c.needs_values.forEach((v) => used.add(v));
  const vars = data.variables.filter((v) => !v.auth_only && (v.used_by > 0 || v.required) && (used.has(v.name) || v.has_value) && v.name !== "baseUrl");
  const devs = (members.data?.members ?? []).filter((m) => m.role === "owner" || m.role === "admin");
  const setCred = (id: string, patch: Partial<CredChoice>) => set({ creds: { ...state.creds, [id]: { ...(state.creds[id] ?? emptyCred()), ...patch } } });
  const anyAsk = schemes.some((s) => state.creds[s.id]?.mode === "ask");
  const hasBaseVar = data.variables.some((v) => v.name === "baseUrl");

  async function createClient() {
    if (!newClient.trim()) return;
    setClientBusy(true);
    setClientErr(null);
    try {
      const r = await api<Client>("/clients", { body: { name: newClient.trim() } });
      clients.reload();
      set({ clientId: r.data.id, projectId: "", projectMode: "new" });
      setNewClient("");
    } catch (e) {
      setClientErr(e);
    } finally {
      setClientBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-7">
      {/* where */}
      <section aria-labelledby="where-h" className="flex flex-col gap-3">
        <h3 id="where-h" className="text-[14px] font-semibold text-ink">
          Where do these belong?
        </h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Client" required error={errors.client_id}>
            {(p) => (
              <Select {...p} value={state.clientId} onChange={(e) => set({ clientId: e.target.value, projectId: "" })} disabled={clients.loading}>
                <option value="">{clients.loading ? "Loading…" : "Choose a client"}</option>
                {(clients.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {state.clientId ? (
            <Field label="Project" required error={errors.project}>
              {(p) => (
                <Select
                  {...p}
                  value={state.projectMode === "new" ? "__new" : state.projectId}
                  onChange={(e) => (e.target.value === "__new" ? set({ projectMode: "new", projectId: "" }) : set({ projectMode: "existing", projectId: e.target.value }))}
                >
                  <option value="">{projects.loading ? "Loading…" : "Choose a project"}</option>
                  {(projects.data ?? []).map((pr) => (
                    <option key={pr.id} value={pr.id}>
                      {pr.name} ({pr.environment})
                    </option>
                  ))}
                  <option value="__new">+ New project…</option>
                </Select>
              )}
            </Field>
          ) : (
            <div className="flex flex-col gap-1.5">
              <span className="text-[13px] font-medium text-ink">Or add a new client</span>
              <div className="flex gap-2">
                <Input value={newClient} onChange={(e) => setNewClient(e.target.value)} placeholder="Client name" aria-label="New client name" />
                <Button variant="secondary" onClick={createClient} loading={clientBusy} disabled={!newClient.trim()}>
                  <Plus className="size-4" /> Add
                </Button>
              </div>
            </div>
          )}
        </div>
        <AnimatePresence initial={false}>
          {state.clientId && state.projectMode === "new" && (
            <motion.div initial={reduce ? false : { height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
              <Field label="New project name" required error={errors.project} hint="A project groups the monitors for one app or website.">
                {(p) => <Input {...p} value={state.newProjectName} onChange={(e) => set({ newProjectName: e.target.value })} placeholder={data.title} />}
              </Field>
            </motion.div>
          )}
        </AnimatePresence>
        <FormError error={clientErr} />
      </section>

      {/* address */}
      {(data.base_urls.length > 0 || hasBaseVar) && (
        <section aria-labelledby="addr-h" className="flex flex-col gap-3">
          <h3 id="addr-h" className="flex items-center gap-1.5 text-[14px] font-semibold text-ink">
            <Globe className="size-4 text-muted" aria-hidden /> Which address should we call?
          </h3>
          <Field
            label="Website address of the API"
            error={errors.base_url}
            hint={data.base_urls.length > 1 ? "The file lists more than one environment. Pick the one to monitor, or type another." : "Change this to check a different environment (for example staging)."}
          >
            {(p) => (
              <>
                <Input {...p} list="import-bases" value={state.baseUrl} onChange={(e) => set({ baseUrl: e.target.value })} placeholder="https://api.example.com" className="font-mono text-[13px]" />
                <datalist id="import-bases">
                  {data.base_urls.map((b) => (
                    <option key={b} value={b} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          {data.base_urls.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {data.base_urls.map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => set({ baseUrl: b })}
                  className={cn("rounded-full border px-2.5 py-1 font-mono text-[11.5px] transition-colors", state.baseUrl === b ? "border-accent bg-accent-soft text-accent" : "border-line text-muted hover:text-ink")}
                >
                  {b}
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {/* values */}
      {vars.length > 0 && (
        <section aria-labelledby="vals-h" className="flex flex-col gap-3">
          <div>
            <h3 id="vals-h" className="text-[14px] font-semibold text-ink">
              Values used in the addresses
            </h3>
            <p className="mt-0.5 text-[12.5px] text-muted">Fill in anything marked required. Hidden values stay encrypted; leave them blank to keep what the file had.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {vars.map((v) => (
              <Field
                key={v.name}
                label={humanize(v.name)}
                required={v.required}
                error={errors[`var:${v.name}`]}
                hint={`${v.used_by ? `Used by ${v.used_by} endpoint${v.used_by === 1 ? "" : "s"}` : ""}${v.source ? ` · from ${v.source}` : ""}`}
              >
                {(p) => (
                  <div className="relative">
                    <Input
                      {...p}
                      type={v.secret && !reveal[v.name] ? "password" : "text"}
                      autoComplete="off"
                      value={state.variables[v.name] ?? (v.secret ? "" : (v.value ?? ""))}
                      onChange={(e) => set({ variables: { ...state.variables, [v.name]: e.target.value } })}
                      placeholder={v.secret && v.value_preview ? `Saved: ${v.value_preview}` : v.required ? "Required" : ""}
                      className={cn(v.secret && "pr-9")}
                    />
                    {v.secret && (
                      <button
                        type="button"
                        onClick={() => setReveal((r) => ({ ...r, [v.name]: !r[v.name] }))}
                        aria-label={reveal[v.name] ? "Hide value" : "Show value"}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1 text-muted hover:text-ink"
                      >
                        {reveal[v.name] ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </button>
                    )}
                  </div>
                )}
              </Field>
            ))}
          </div>
        </section>
      )}

      {/* sign-in */}
      <section aria-labelledby="signin-h" className="flex flex-col gap-3">
        <div>
          <h3 id="signin-h" className="flex items-center gap-1.5 text-[14px] font-semibold text-ink">
            <ShieldCheck className="size-4 text-muted" aria-hidden /> How do they sign in?
          </h3>
          <p className="mt-0.5 text-[12.5px] text-muted">
            {schemes.length ? "Enter what you have, or ask a developer. Values are encrypted and never shown again." : "None of the selected endpoints need sign-in details."}
          </p>
        </div>
        {schemes.map((s) => {
          const c = state.creds[s.id] ?? emptyCred();
          const err = errors[`cred:${s.id}`];
          return (
            <div key={s.id} className={cn("rounded-[12px] border bg-surface p-4", err ? "border-bad/50" : "border-line")}>
              <div className="flex items-start gap-3">
                <span className="grid size-9 shrink-0 place-items-center rounded-[10px] bg-accent-soft text-accent">
                  <AuthIcon type={s.type} className="size-4" />
                </span>
                <div className="min-w-0">
                  <p className="text-[13.5px] font-semibold text-ink">{s.label}</p>
                  <p className="text-[12.5px] text-muted">
                    {authSentence({ ...s, count: s.applies_to.filter((k) => selected.has(k)).length })} Set in {s.source}.
                  </p>
                </div>
              </div>
              <div className="mt-3 grid gap-2.5 sm:grid-cols-2" role="radiogroup" aria-label={`Sign-in for ${s.label}`}>
                <ChoiceCard name={`cred-${s.id}`} value="have" checked={c.mode === "have"} onSelect={() => setCred(s.id, { mode: "have" })} title="I have it" icon={<Lock className="size-3.5" aria-hidden />}>
                  {s.value_found ? "Found in the file. Leave blank to use it, or type a new value." : "Type it now. It’s encrypted straight away."}
                </ChoiceCard>
                <ChoiceCard name={`cred-${s.id}`} value="ask" checked={c.mode === "ask"} onSelect={() => setCred(s.id, { mode: "ask" })} title="Ask a developer" icon={<Users className="size-3.5" aria-hidden />}>
                  We create these monitors paused and email a teammate a secure link to finish.
                </ChoiceCard>
              </div>
              <AnimatePresence initial={false}>
                {c.mode === "have" && (
                  <motion.div initial={reduce ? false : { height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                    <div className="mt-3 grid gap-3 sm:grid-cols-2">
                      {s.type === "bearer" && (
                        <Field label="Access token" error={err} className="sm:col-span-2">
                          {(p) => <Input {...p} type="password" autoComplete="off" value={c.token} onChange={(e) => setCred(s.id, { token: e.target.value })} placeholder={s.value_found ? "Using the value from the file" : "Paste the token"} />}
                        </Field>
                      )}
                      {s.type === "api_key" && (
                        <Field label={`API key (${s.header_name ?? "X-API-Key"})`} error={err} className="sm:col-span-2">
                          {(p) => <Input {...p} type="password" autoComplete="off" value={c.api_key} onChange={(e) => setCred(s.id, { api_key: e.target.value })} placeholder={s.value_found ? "Using the value from the file" : "Paste the key"} />}
                        </Field>
                      )}
                      {s.type === "basic" && (
                        <>
                          <Field label="Username" error={err}>
                            {(p) => <Input {...p} autoComplete="off" value={c.username} onChange={(e) => setCred(s.id, { username: e.target.value })} />}
                          </Field>
                          <Field label="Password">
                            {(p) => <Input {...p} type="password" autoComplete="off" value={c.password} onChange={(e) => setCred(s.id, { password: e.target.value })} />}
                          </Field>
                        </>
                      )}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          );
        })}
        <AnimatePresence initial={false}>
          {anyAsk && (
            <motion.div
              initial={reduce ? false : { height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden"
            >
              <div className="rounded-[12px] border border-accent/30 bg-accent-soft/40 p-4">
                <p className="text-[13.5px] font-semibold text-ink">Who should add the sign-in details?</p>
                <p className="text-[12.5px] text-muted">Only admins and owners can add credentials. We send the request after the monitors are created.</p>
                {errors.askTo && (
                  <p role="alert" className="mt-1 text-[12px] text-bad">
                    {errors.askTo}
                  </p>
                )}
                <ul className="mt-2.5 flex flex-col gap-1.5">
                  {devs.map((m) => (
                    <li key={m.user_id}>
                      <label className="flex cursor-pointer items-center gap-2.5 rounded-[8px] bg-surface px-3 py-2 text-[13px] ring-1 ring-line hover:ring-line-strong">
                        <input
                          type="checkbox"
                          className="size-4 accent-[var(--color-accent)]"
                          checked={state.askTo.includes(m.user_id)}
                          onChange={(e) => set({ askTo: e.target.checked ? [...state.askTo, m.user_id] : state.askTo.filter((x) => x !== m.user_id) })}
                        />
                        <span className="font-medium text-ink">{m.full_name}</span>
                        <span className="truncate text-muted">{m.email}</span>
                        <span className="ml-auto text-[11.5px] capitalize text-muted">{m.role}</span>
                      </label>
                    </li>
                  ))}
                  {members.loading && <li className="text-[12.5px] text-muted">Loading teammates…</li>}
                </ul>
                <Field label="Note (optional)" className="mt-3">
                  {(p) => <Textarea {...p} rows={2} value={state.askNote} onChange={(e) => set({ askNote: e.target.value })} placeholder="e.g. The staging token is in 1Password under “Acme API”." maxLength={1000} />}
                </Field>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </section>
    </div>
  );
}
