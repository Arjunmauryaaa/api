"use client";
import { useState } from "react";
import { z } from "zod";
import { api } from "@/lib/api";
import type { Client } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { FormError } from "@/components/app/ui";
import { browserTimezone, fieldErrorsOf, timezoneOptions } from "./common";

const urlOrEmpty = z
  .string()
  .trim()
  .refine((v) => v === "" || /^https?:\/\/\S+$/i.test(v), "URL must start with http:// or https://");

const clientSchema = z.object({
  name: z.string().trim().min(1, "Client name is required.").max(160, "Keep it under 160 characters."),
  website: urlOrEmpty,
  contact_name: z.string().trim().max(160),
  contact_email: z
    .string()
    .trim()
    .refine((v) => v === "" || z.email().safeParse(v).success, "Enter a valid email address."),
  notes: z.string().max(5000, "Notes can be at most 5000 characters."),
  timezone: z.string().min(1),
});
type ClientValues = z.infer<typeof clientSchema>;

function toValues(c?: Client | null): ClientValues {
  return {
    name: c?.name ?? "",
    website: c?.website ?? "",
    contact_name: c?.contact_name ?? "",
    contact_email: c?.contact_email ?? "",
    notes: c?.notes ?? "",
    timezone: c?.timezone ?? browserTimezone(),
  };
}

/** Create or edit a client. Used in the "Add client" modal and the client Settings tab. */
export function ClientForm({
  client,
  onSaved,
  onCancel,
  disabled,
}: {
  client?: Client | null;
  onSaved: (c: Client) => void;
  onCancel?: () => void;
  disabled?: boolean;
}) {
  const toast = useToast();
  const [v, setV] = useState<ClientValues>(() => toValues(client));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const set = <K extends keyof ClientValues>(k: K, val: ClientValues[K]) => {
    setV((s) => ({ ...s, [k]: val }));
    setErrors((e) => ({ ...e, [k]: "" }));
  };

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const parsed = clientSchema.safeParse(v);
    if (!parsed.success) {
      const fe: Record<string, string> = {};
      for (const i of parsed.error.issues) fe[String(i.path[0])] ??= i.message;
      setErrors(fe);
      return;
    }
    const p = parsed.data;
    const body = {
      name: p.name,
      website: p.website || null,
      contact_name: p.contact_name || null,
      contact_email: p.contact_email || null,
      notes: p.notes || null,
      timezone: p.timezone,
    };
    setBusy(true);
    try {
      const r = client
        ? await api<Client>(`/clients/${client.id}`, { method: "PATCH", body })
        : await api<Client>("/clients", { method: "POST", body });
      toast({ kind: "success", title: client ? "Client updated" : "Client created", description: r.data.name });
      onSaved(r.data);
    } catch (err) {
      setErrors(fieldErrorsOf(err));
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  const tzs = timezoneOptions(v.timezone);
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <fieldset disabled={disabled || busy} className="grid gap-4 sm:grid-cols-2">
        <Field label="Client name" required error={errors.name} className="sm:col-span-2">
          {(p) => <Input {...p} value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="Acme Inc." autoComplete="organization" />}
        </Field>
        <Field label="Website" error={errors.website} className="sm:col-span-2">
          {(p) => <Input {...p} value={v.website} onChange={(e) => set("website", e.target.value)} placeholder="https://acme.com" inputMode="url" className="font-mono text-[13px]" />}
        </Field>
        <Field label="Contact name" error={errors.contact_name}>
          {(p) => <Input {...p} value={v.contact_name} onChange={(e) => set("contact_name", e.target.value)} autoComplete="name" />}
        </Field>
        <Field label="Contact email" error={errors.contact_email}>
          {(p) => <Input {...p} type="email" value={v.contact_email} onChange={(e) => set("contact_email", e.target.value)} autoComplete="email" />}
        </Field>
        <Field label="Time zone" error={errors.timezone} hint="Used for this client's reports." className="sm:col-span-2">
          {(p) => (
            <Select {...p} value={v.timezone} onChange={(e) => set("timezone", e.target.value)}>
              {tzs.map((z) => (
                <option key={z} value={z}>
                  {z}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="Notes" error={errors.notes} className="sm:col-span-2">
          {(p) => <Textarea {...p} rows={3} value={v.notes} onChange={(e) => set("notes", e.target.value)} placeholder="Internal notes, SLAs, escalation contacts…" />}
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
          {client ? "Save changes" : "Add client"}
        </Button>
      </div>
    </form>
  );
}

export function ClientFormModal({
  open,
  onClose,
  client,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  client?: Client | null;
  onSaved: (c: Client) => void;
}) {
  return (
    <Modal open={open} onClose={onClose} title={client ? "Edit client" : "Add client"} description={client ? undefined : "A client groups the projects and monitors you run for one customer."}>
      {open && (
        <ClientForm
          client={client}
          onCancel={onClose}
          onSaved={(c) => {
            onSaved(c);
            onClose();
          }}
        />
      )}
    </Modal>
  );
}
