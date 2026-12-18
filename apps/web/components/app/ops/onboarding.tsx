"use client";
import { useRouter, useSearchParams } from "next/navigation";
import { useContext, useEffect, useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Activity, ArrowRight, Building2, Check, FolderKanban, LogOut } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import { api, ApiError, setApiWorkspace } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ENVIRONMENTS } from "@/lib/format";
import type { Client, Project, User, Workspace } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { OnboardingCtx, useSession } from "@/components/app/session";
import { Logo } from "@/components/app/shell";
import { FormError, UpgradeNotice } from "@/components/app/ui";
import { applyFieldErrors, WS_KEY } from "./hooks";
import { browserTimezone, TimezoneSelect } from "./shared";

/** Entry: brand-new users get OnboardingCtx (no workspace yet); existing users get the normal session. */
export function Onboarding() {
  const onb = useContext(OnboardingCtx);
  if (onb) return <OnboardingFlow user={onb.user} current={null} />;
  return <OnboardingWithSession />;
}

function OnboardingWithSession() {
  const { user, workspace, can } = useSession();
  return <OnboardingFlow user={user} current={{ ws: workspace, canManage: can("manage") }} />;
}

type Created = { id: string; name: string };

function OnboardingFlow({ user, current }: { user: User; current: { ws: Workspace; canManage: boolean } | null }) {
  const router = useRouter();
  const sp = useSearchParams();
  const wantsNew = sp.get("new") === "1";
  const [created, setCreated] = useState<Created | null>(null);

  const ws: Created | null = created ?? (current && !wantsNew ? { id: current.ws.id, name: current.ws.name } : null);
  const canManage = created ? true : current?.canManage ?? true;

  const signOut = async () => {
    try {
      await api("/auth/logout", { method: "POST", noRedirect: true });
    } finally {
      router.replace("/login");
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-bg">
      <header className="flex items-center justify-between border-b border-line bg-surface px-5 py-3.5 sm:px-8">
        <Logo />
        <div className="flex items-center gap-3 text-[13px] text-muted">
          <span className="hidden sm:inline">{user.email}</span>
          {current && (
            <a href="/app/overview" className="font-medium text-ink hover:underline">
              Back to dashboard
            </a>
          )}
          <button onClick={signOut} className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 hover:bg-[#eef0f4] hover:text-ink" aria-label="Sign out">
            <LogOut className="size-3.5" aria-hidden /> <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[640px] flex-1 px-4 py-10 sm:px-6 sm:py-14">
        {ws ? (
          <Checklist ws={ws} firstName={user.first_name} canManage={canManage} justCreated={!!created} />
        ) : (
          <CreateWorkspace
            first={!current}
            firstName={user.first_name}
            onCreated={(w) => {
              localStorage.setItem(WS_KEY, w.id);
              setApiWorkspace(w.id);
              setCreated(w);
              if (wantsNew) router.replace("/app/onboarding");
            }}
          />
        )}
      </main>
    </div>
  );
}

/* ------------------------------------------------------------------ workspace */
const wsSchema = z.object({
  name: z.string().trim().min(2, "Use at least 2 characters.").max(120),
  timezone: z.string().min(1),
});
type WsValues = z.infer<typeof wsSchema>;

function CreateWorkspace({ first, firstName, onCreated }: { first: boolean; firstName: string; onCreated: (w: Created) => void }) {
  const toast = useToast();
  const [error, setError] = useState<unknown>(null);
  const form = useForm<WsValues>({ resolver: zodResolver(wsSchema), defaultValues: { name: "", timezone: browserTimezone() } });
  const tz = useWatch({ control: form.control, name: "timezone" });

  const onSubmit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      const r = await api<Workspace>("/workspaces", { body: values });
      toast({ kind: "success", title: "Workspace created", description: r.data.name });
      onCreated({ id: r.data.id, name: r.data.name });
    } catch (e) {
      if (!applyFieldErrors(e, form.setError, ["name", "timezone"])) setError(e);
    }
  });

  return (
    <div>
      <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">{first ? "Welcome" : "New workspace"}</p>
      <h1 className="mt-2 text-[26px] font-semibold leading-tight tracking-[-0.015em] text-ink">
        {first ? `Hi ${firstName}, let's set up your agency` : "Create another workspace"}
      </h1>
      <p className="mt-2 max-w-[52ch] text-[14px] leading-relaxed text-muted">
        A workspace holds your clients, their projects and every API you monitor. Your team joins it, and billing applies to it.
      </p>
      <form onSubmit={onSubmit} noValidate className="mt-8 surface-elevated rounded-[12px] border border-line p-5 sm:p-6">
        <div className="grid gap-4">
          <Field label="Agency or workspace name" error={form.formState.errors.name?.message} hint="Usually your agency's name. Shown on client reports.">
            {(p) => <Input {...p} autoFocus placeholder="Northwind Digital" {...form.register("name")} />}
          </Field>
          <Field label="Time zone" error={form.formState.errors.timezone?.message} hint="Used for reports and daily summaries.">
            {(p) => <TimezoneSelect {...p} value={tz} onChange={(v) => form.setValue("timezone", v, { shouldDirty: true })} />}
          </Field>
          {error instanceof ApiError && error.status === 402 ? <UpgradeNotice error={error} /> : <FormError error={error} />}
        </div>
        <div className="mt-6 flex justify-end">
          <Button type="submit" loading={form.formState.isSubmitting}>
            Create workspace <ArrowRight className="size-4" />
          </Button>
        </div>
      </form>
    </div>
  );
}

/* ------------------------------------------------------------------ checklist */
type StepId = "client" | "project" | "monitor";

function Checklist({ ws, firstName, canManage, justCreated }: { ws: Created; firstName: string; canManage: boolean; justCreated: boolean }) {
  const [data, setData] = useState<{ loading: boolean; clients: Client[]; projects: Project[]; monitors: number; error?: unknown }>({
    loading: true,
    clients: [],
    projects: [],
    monitors: 0,
  });
  const [client, setClient] = useState<Client | null>(null);
  const [project, setProject] = useState<Project | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    setApiWorkspace(ws.id);
    let alive = true;
    Promise.all([
      api<Client[]>("/clients", { query: { page_size: 200 } }),
      api<Project[]>("/projects", { query: { page_size: 200 } }),
      api<unknown[]>("/monitors", { query: { page_size: 1 } }).catch(() => ({ data: [], meta: undefined })),
    ])
      .then(([c, p, m]) => {
        if (!alive) return;
        setData({ loading: false, clients: c.data, projects: p.data, monitors: m.meta?.total ?? m.data.length });
        setClient((cur) => cur ?? c.data[0] ?? null);
        setProject((cur) => cur ?? p.data[0] ?? null);
      })
      .catch((e) => alive && setData((d) => ({ ...d, loading: false, error: e })));
    return () => {
      alive = false;
    };
  }, [ws.id, nonce]);

  const done = { client: !!client, project: !!project, monitor: data.monitors > 0 };
  const active: StepId = !done.client ? "client" : !done.project ? "project" : "monitor";

  return (
    <div>
      <p className="text-[12px] font-semibold uppercase tracking-[0.08em] text-muted">{ws.name}</p>
      <h1 className="mt-2 text-[26px] font-semibold leading-tight tracking-[-0.015em] text-ink">
        {justCreated ? `Nice work, ${firstName}. Three quick steps.` : "Get your first API monitored"}
      </h1>
      <p className="mt-2 max-w-[54ch] text-[14px] leading-relaxed text-muted">
        Monitors belong to a project, and projects belong to a client. Add one of each and you&apos;re watching your first API in about two minutes.
      </p>

      {!canManage && (
        <p className="mt-6 rounded-[8px] border border-line bg-surface px-3.5 py-3 text-[13px] text-muted">
          Your role in this workspace can&apos;t add clients or projects. Ask an admin, or{" "}
          <a href="/app/overview" className="font-medium text-accent hover:underline">
            go to the dashboard
          </a>
          .
        </p>
      )}

      {data.error ? (
        <div className="mt-8">
          <FormError error={data.error} />
          <Button variant="secondary" size="sm" className="mt-3" onClick={() => setNonce((n) => n + 1)}>
            Retry
          </Button>
        </div>
      ) : (
        <ol className="mt-8 overflow-hidden surface-elevated rounded-[12px] border border-line">
          <Step n={1} id="client" icon={Building2} title="Add a client" active={active} done={done.client} loading={data.loading}
            summary={client ? client.name : undefined}
            onEdit={done.client ? () => { setClient(null); setProject(null); } : undefined}>
            {canManage && (
              <ClientStep
                existing={data.clients}
                onPick={(c) => {
                  setClient(c);
                  setProject(data.projects.find((p) => p.client_id === c.id) ?? null);
                }}
                onCreated={(c) => {
                  setData((d) => ({ ...d, clients: [...d.clients, c] }));
                  setClient(c);
                  setProject(null);
                }}
              />
            )}
          </Step>
          <Step n={2} id="project" icon={FolderKanban} title="Add a project" active={active} done={done.project} loading={data.loading}
            summary={project ? `${project.name} · ${project.environment}` : undefined}
            onEdit={done.project ? () => setProject(null) : undefined}>
            {canManage && client && (
              <ProjectStep
                client={client}
                existing={data.projects.filter((p) => p.client_id === client.id)}
                onPick={setProject}
                onCreated={(p) => {
                  setData((d) => ({ ...d, projects: [...d.projects, p] }));
                  setProject(p);
                }}
              />
            )}
          </Step>
          <Step n={3} id="monitor" icon={Activity} title="Add your first API monitor" active={active} done={done.monitor} loading={data.loading}
            summary={done.monitor ? `${data.monitors} monitor${data.monitors === 1 ? "" : "s"} running` : undefined}>
            {project && (
              <div>
                <p className="text-[13.5px] leading-relaxed text-muted">
                  Point a monitor at an endpoint of <span className="font-medium text-ink">{project.name}</span>. We&apos;ll check it on a schedule,
                  validate the response and open an incident when it fails.
                </p>
                <div className="mt-4 flex flex-wrap items-center gap-3">
                  {/* Full navigation so the dashboard session loads this workspace fresh. */}
                  <a href={`/app/monitors/new?project_id=${project.id}`} className="inline-flex h-9 items-center gap-2 rounded-[8px] bg-accent px-3.5 text-sm font-medium text-white hover:bg-accent-hover">
                    Add your first API monitor <ArrowRight className="size-4" aria-hidden />
                  </a>
                  <a href={`/app/monitors/import?project_id=${project.id}`} className="inline-flex h-9 items-center gap-2 rounded-[8px] border border-line bg-surface px-3.5 text-sm font-medium text-ink hover:bg-bg">
                    Or import from Postman, API docs or a list
                  </a>
                </div>
              </div>
            )}
          </Step>
        </ol>
      )}

      <div className="mt-6 flex justify-between text-[13px]">
        <span className="text-muted">You can do this later from the dashboard.</span>
        <a href="/app/overview" className="font-medium text-muted hover:text-ink">
          Skip to dashboard →
        </a>
      </div>
    </div>
  );
}

function Step({
  n,
  id,
  icon: Icon,
  title,
  active,
  done,
  loading,
  summary,
  onEdit,
  children,
}: {
  n: number;
  id: StepId;
  icon: typeof Activity;
  title: string;
  active: StepId;
  done: boolean;
  loading: boolean;
  summary?: string;
  onEdit?: () => void;
  children?: React.ReactNode;
}) {
  const reduce = useReducedMotion();
  const isActive = active === id && !loading;
  return (
    <li className={cn("border-b border-line last:border-b-0", isActive && "bg-surface")} aria-current={isActive ? "step" : undefined}>
      <div className="flex items-center gap-3.5 px-5 py-4">
        <span
          className={cn(
            "grid size-7 shrink-0 place-items-center rounded-full border text-[12px] font-semibold tabular-nums transition-colors",
            done ? "border-ok bg-ok text-white" : isActive ? "border-accent text-accent" : "border-line-strong text-muted",
          )}
          aria-hidden
        >
          {done ? <Check className="size-3.5" /> : n}
        </span>
        <div className="min-w-0 flex-1">
          <p className={cn("flex items-center gap-2 text-[14px] font-medium", done || isActive ? "text-ink" : "text-muted")}>
            <Icon className="size-4 text-muted" aria-hidden /> {title}
            <span className="sr-only">{done ? "(done)" : isActive ? "(current step)" : "(not started)"}</span>
          </p>
          {summary && <p className="mt-0.5 truncate pl-6 text-[12.5px] text-muted">{summary}</p>}
        </div>
        {loading && <span className="skeleton h-3 w-14" aria-hidden />}
        {onEdit && (
          <button onClick={onEdit} className="text-[12.5px] font-medium text-muted hover:text-ink">
            Change
          </button>
        )}
      </div>
      {isActive && children && (
        <motion.div
          initial={reduce ? false : { opacity: 0, height: 0 }}
          animate={{ opacity: 1, height: "auto" }}
          transition={{ duration: 0.2, ease: "easeOut" }}
          className="overflow-hidden"
        >
          <div className="px-5 pb-5 pl-[62px]">{children}</div>
        </motion.div>
      )}
    </li>
  );
}

const clientSchema = z.object({
  name: z.string().trim().min(1, "Enter the client's name.").max(160),
  website: z.string().trim().max(500).optional(),
});
type ClientValues = z.infer<typeof clientSchema>;

function ClientStep({ existing, onPick, onCreated }: { existing: Client[]; onPick: (c: Client) => void; onCreated: (c: Client) => void }) {
  const toast = useToast();
  const [error, setError] = useState<unknown>(null);
  const form = useForm<ClientValues>({ resolver: zodResolver(clientSchema), defaultValues: { name: "", website: "" } });
  const onSubmit = form.handleSubmit(async (v) => {
    setError(null);
    try {
      const r = await api<Client>("/clients", { body: { name: v.name, website: v.website || null, timezone: browserTimezone() } });
      toast({ kind: "success", title: "Client added", description: r.data.name });
      onCreated(r.data);
    } catch (e) {
      if (!applyFieldErrors(e, form.setError, ["name", "website"])) setError(e);
    }
  });
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Client name" error={form.formState.errors.name?.message}>
          {(p) => <Input {...p} autoFocus placeholder="Acme Retail" {...form.register("name")} />}
        </Field>
        <Field label="Website" error={form.formState.errors.website?.message} hint="Optional">
          {(p) => <Input {...p} type="url" inputMode="url" placeholder="https://acme.example" className="font-mono text-[13px]" {...form.register("website")} />}
        </Field>
      </div>
      <FormError error={error} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" loading={form.formState.isSubmitting}>
          Add client
        </Button>
        {existing.length > 0 && <PickExisting label="or use an existing client" items={existing} onPick={onPick} />}
      </div>
    </form>
  );
}

const projectSchema = z.object({
  name: z.string().trim().min(1, "Enter a project name.").max(160),
  environment: z.string().min(1),
  base_url: z.string().trim().max(500).optional(),
});
type ProjectValues = z.infer<typeof projectSchema>;

function ProjectStep({
  client,
  existing,
  onPick,
  onCreated,
}: {
  client: Client;
  existing: Project[];
  onPick: (p: Project) => void;
  onCreated: (p: Project) => void;
}) {
  const toast = useToast();
  const [error, setError] = useState<unknown>(null);
  const form = useForm<ProjectValues>({ resolver: zodResolver(projectSchema), defaultValues: { name: "", environment: "production", base_url: "" } });
  const onSubmit = form.handleSubmit(async (v) => {
    setError(null);
    try {
      const r = await api<Project>("/projects", {
        body: { client_id: client.id, name: v.name, environment: v.environment, base_url: v.base_url || null, timezone: client.timezone || browserTimezone() },
      });
      toast({ kind: "success", title: "Project added", description: r.data.name });
      onCreated(r.data);
    } catch (e) {
      if (!applyFieldErrors(e, form.setError, ["name", "environment", "base_url"])) setError(e);
    }
  });
  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-3">
      <p className="text-[12.5px] text-muted">
        For <span className="font-medium text-ink">{client.name}</span>
      </p>
      <div className="grid gap-3 sm:grid-cols-[1fr_160px]">
        <Field label="Project name" error={form.formState.errors.name?.message}>
          {(p) => <Input {...p} autoFocus placeholder="Mobile app API" {...form.register("name")} />}
        </Field>
        <Field label="Environment" error={form.formState.errors.environment?.message}>
          {(p) => (
            <Select {...p} {...form.register("environment")}>
              {ENVIRONMENTS.map((e) => (
                <option key={e} value={e}>
                  {e[0].toUpperCase() + e.slice(1)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
      <Field label="Base URL" error={form.formState.errors.base_url?.message} hint="Optional. Monitors can use paths relative to it.">
        {(p) => <Input {...p} type="url" inputMode="url" placeholder="https://api.acme.example" className="font-mono text-[13px]" {...form.register("base_url")} />}
      </Field>
      <FormError error={error} />
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" loading={form.formState.isSubmitting}>
          Add project
        </Button>
        {existing.length > 0 && <PickExisting label="or use an existing project" items={existing} onPick={onPick} />}
      </div>
    </form>
  );
}

function PickExisting<T extends { id: string; name: string }>({ label, items, onPick }: { label: string; items: T[]; onPick: (t: T) => void }) {
  return (
    <label className="flex items-center gap-2 text-[12.5px] text-muted">
      {label}
      <Select
        className="h-8 w-auto min-w-[160px] text-[13px]"
        value=""
        onChange={(e) => {
          const it = items.find((i) => i.id === e.target.value);
          if (it) onPick(it);
        }}
      >
        <option value="">Choose…</option>
        {items.map((i) => (
          <option key={i.id} value={i.id}>
            {i.name}
          </option>
        ))}
      </Select>
    </label>
  );
}
