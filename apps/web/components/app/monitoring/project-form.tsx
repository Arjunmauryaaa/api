"use client";
import { useState } from "react";
import { z } from "zod";
import { api, useApi } from "@/lib/api";
import { ENVIRONMENTS } from "@/lib/format";
import type { Client, Project } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { FormError } from "@/components/app/ui";
import { browserTimezone, envLabel, fieldErrorsOf, timezoneOptions } from "./common";

const projectSchema = z.object({
  client_id: z.string().min(1, "Choose a client."),
  name: z.string().trim().min(1, "Project name is required.").max(160, "Keep it under 160 characters."),
  environment: z.string().min(1, "Choose an environment."),
  base_url: z
    .string()
    .trim()
    .refine((v) => v === "" || /^https?:\/\/\S+$/i.test(v), "URL must start with http:// or https://"),
  description: z.string().max(5000, "Description can be at most 5000 characters."),
  timezone: z.string().min(1),
});
type ProjectValues = z.infer<typeof projectSchema>;

/** All active clients, for selects. */
export function useClientOptions() {
  return useApi<Client[]>("/clients", { page_size: 200, sort: "name" });
}

export function ProjectForm({
  project,
  defaultClientId,
  lockClient,
  onSaved,
  onCancel,
  disabled,
}: {
  project?: Project | null;
  defaultClientId?: string;
  lockClient?: boolean;
  onSaved: (p: Project) => void;
  onCancel?: () => void;
  disabled?: boolean;
}) {
  const toast = useToast();
  const clients = useClientOptions();
  const [v, setV] = useState<ProjectValues>(() => ({
    client_id: project?.client_id ?? defaultClientId ?? "",
    name: project?.name ?? "",
    environment: project?.environment ?? "production",
    base_url: project?.base_url ?? "",
    description: project?.description ?? "",
    timezone: project?.timezone ?? browserTimezone(),
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof ProjectValues>(k: K, val: ProjectValues[K]) => {
    setV((s) => ({ ...s, [k]: val }));
    setErrors((e) => ({ ...e, [k]: "" }));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = projectSchema.safeParse(v);
    if (!parsed.success) {
      const fe: Record<string, string> = {};
      for (const i of parsed.error.issues) fe[String(i.path[0])] ??= i.message;
      setErrors(fe);
      return;
    }
    const p = parsed.data;
    const common = {
      name: p.name,
      environment: p.environment,
      base_url: p.base_url || null,
      description: p.description || null,
      timezone: p.timezone,
    };
    setBusy(true);
    try {
      const r = project
        ? await api<Project>(`/projects/${project.id}`, {
            method: "PATCH",
            body: p.client_id && p.client_id !== project.client_id ? { ...common, client_id: p.client_id } : common,
          })
        : await api<Project>("/projects", { method: "POST", body: { ...common, client_id: p.client_id } });
      toast({ kind: "success", title: project ? "Project updated" : "Project created", description: r.data.name });
      onSaved(r.data);
    } catch (err) {
      setErrors(fieldErrorsOf(err));
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const envs: string[] = [...ENVIRONMENTS];
  if (v.environment && !envs.includes(v.environment)) envs.push(v.environment);
  const clientLocked = !!lockClient;
  const moving = !!project && !!v.client_id && v.client_id !== project.client_id;

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <fieldset disabled={disabled || busy} className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Client"
          required
          error={errors.client_id}
          hint={
            clients.error
              ? clients.error.message
              : moving
                ? "Saving moves this project, its monitors and open incidents to the selected client."
                : project
                  ? "Choose another client to move this project and its monitors."
                  : undefined
          }
          className="sm:col-span-2"
        >
          {(p) => (
            <Select {...p} value={v.client_id} onChange={(e) => set("client_id", e.target.value)} disabled={clientLocked || clients.loading}>
              <option value="">{clients.loading ? "Loading clients…" : "Select a client"}</option>
              {(clients.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
              {project && !clients.data?.some((c) => c.id === project.client_id) && <option value={project.client_id}>{project.client_name ?? "Current client"}</option>}
            </Select>
          )}
        </Field>
        <Field label="Project name" required error={errors.name}>
          {(p) => <Input {...p} value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="Checkout API" />}
        </Field>
        <Field label="Environment" required error={errors.environment}>
          {(p) => (
            <Select {...p} value={v.environment} onChange={(e) => set("environment", e.target.value)}>
              {envs.map((env) => (
                <option key={env} value={env}>
                  {envLabel(env)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Base URL" error={errors.base_url} hint="Optional. Pre-fills monitor URLs in this project." className="sm:col-span-2">
          {(p) => <Input {...p} value={v.base_url} onChange={(e) => set("base_url", e.target.value)} placeholder="https://api.acme.com" inputMode="url" className="font-mono text-[13px]" />}
        </Field>
        <Field label="Time zone" error={errors.timezone} className="sm:col-span-2">
          {(p) => (
            <Select {...p} value={v.timezone} onChange={(e) => set("timezone", e.target.value)}>
              {timezoneOptions(v.timezone).map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Description" error={errors.description} className="sm:col-span-2">
          {(p) => <Textarea {...p} rows={3} value={v.description} onChange={(e) => set("description", e.target.value)} />}
        </Field>
      </fieldset>
      <FormError error={error} />
      <div className="flex justify-end gap-2">
        {onCancel && (
          <Button variant="secondary" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
        )}
        <Button type="submit" loading={busy} disabled={disabled}>
          {project ? "Save changes" : "Add project"}
        </Button>
      </div>
    </form>
  );
}

export function ProjectFormModal({
  open,
  onClose,
  project,
  defaultClientId,
  lockClient,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  project?: Project | null;
  defaultClientId?: string;
  lockClient?: boolean;
  onSaved: (p: Project) => void;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={project ? "Edit project" : "Add project"}
      description={project ? undefined : "A project is one application or environment you monitor for a client."}
    >
      {open && (
        <ProjectForm
          project={project}
          defaultClientId={defaultClientId}
          lockClient={lockClient}
          onCancel={onClose}
          onSaved={(p) => {
            onSaved(p);
            onClose();
          }}
        />
      )}
    </Modal>
  );
}
