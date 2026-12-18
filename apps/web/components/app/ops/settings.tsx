"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { ScrollText } from "lucide-react";
import { api, ApiError, useApi } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import type { User, Workspace } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { Card, EmptyState, ErrorState, FormError, PageHeader, Pagination, SkeletonRows, TableWrap, Tabs, Td, Th, UpgradeNotice } from "@/components/app/ui";
import { PasswordChecklist, passwordSchema } from "./auth-ui";
import { applyFieldErrors, useSubscription } from "./hooks";
import { SecuritySettings } from "./security";
import { ApiKeysSettings } from "./api-keys";
import { Switch, TimezoneSelect } from "./shared";

type Tab = "workspace" | "profile" | "security" | "api-keys" | "audit";

export function SettingsPage() {
  const { can } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const showAudit = can("audit.read");
  const raw = sp.get("tab");
  const showKeys = can("workspace.settings");
  const tab: Tab = raw === "profile" ? "profile" : raw === "security" ? "security" : raw === "api-keys" && showKeys ? "api-keys" : raw === "audit" && showAudit ? "audit" : "workspace";
  const tabs: { id: Tab; label: string }[] = [
    { id: "workspace", label: "Workspace" },
    { id: "profile", label: "Profile" },
    { id: "security", label: "Security & data" },
    ...(showKeys ? [{ id: "api-keys" as Tab, label: "API keys" }] : []),
    ...(showAudit ? [{ id: "audit" as Tab, label: "Audit log" }] : []),
  ];

  return (
    <div>
      <PageHeader title="Settings" />
      <Tabs tabs={tabs} value={tab} onChange={(t) => router.replace(t === "workspace" ? pathname : `${pathname}?tab=${t}`, { scroll: false })} />
      <div role="tabpanel" aria-label={tabs.find((t) => t.id === tab)?.label}>
        {tab === "workspace" && <WorkspaceSettings />}
        {tab === "profile" && <ProfileSettings />}
        {tab === "security" && <SecuritySettings />}
        {tab === "api-keys" && <ApiKeysSettings />}
        {tab === "audit" && <AuditLog />}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ workspace */
const wsSchema = z.object({
  name: z.string().trim().min(2, "Use at least 2 characters.").max(120),
  timezone: z.string().min(1),
  retain_response_bodies: z.boolean(),
  brand_color: z.string().trim().regex(/^(#[0-9a-fA-F]{6})?$/, "Use a hex colour like #3859D6."),
  logo_url: z
    .string()
    .trim()
    .max(500)
    .refine((v) => !v || /^https:\/\/\S+$/i.test(v), "Use an https:// image URL."),
});
type WsValues = z.infer<typeof wsSchema>;

function WorkspaceSettings() {
  const { workspace, can, refresh } = useSession();
  const toast = useToast();
  const sub = useSubscription();
  const editable = can("workspace.settings");
  const branded = !!sub.data?.features.branded_reports;
  const [error, setError] = useState<unknown>(null);
  const form = useForm<WsValues>({
    resolver: zodResolver(wsSchema),
    defaultValues: {
      name: workspace.name,
      timezone: workspace.timezone,
      retain_response_bodies: workspace.retain_response_bodies,
      brand_color: workspace.brand_color ?? "",
      logo_url: workspace.logo_url ?? "",
    },
  });
  const v = useWatch({ control: form.control }) as WsValues;

  const onSubmit = form.handleSubmit(async (vals) => {
    setError(null);
    const body: Record<string, unknown> = { name: vals.name, timezone: vals.timezone, retain_response_bodies: vals.retain_response_bodies };
    if (branded) {
      body.brand_color = vals.brand_color || null;
      body.logo_url = vals.logo_url || null;
    }
    try {
      const r = await api<Workspace>(`/workspaces/${workspace.id}`, { method: "PATCH", body });
      form.reset({ ...vals, name: r.data.name });
      await refresh();
      toast({ kind: "success", title: "Workspace saved" });
    } catch (e) {
      if (e instanceof ApiError && e.code === "INVALID_TIMEZONE") form.setError("timezone", { message: e.message });
      else if (!applyFieldErrors(e, form.setError, ["name", "timezone", "brand_color", "logo_url"])) setError(e);
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="flex max-w-[760px] flex-col gap-6">
      {!editable && <p className="text-[13px] text-muted">Only admins and owners can change workspace settings.</p>}
      <Card title="General">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Workspace name" error={form.formState.errors.name?.message}>
            {(p) => <Input {...p} disabled={!editable} {...form.register("name")} />}
          </Field>
          <Field label="Time zone" error={form.formState.errors.timezone?.message} hint="Default for reports and new clients.">
            {(p) => <TimezoneSelect {...p} disabled={!editable} value={v.timezone} onChange={(z) => form.setValue("timezone", z, { shouldDirty: true })} />}
          </Field>
        </div>
      </Card>

      <Card title="Privacy">
        <Switch
          checked={v.retain_response_bodies}
          disabled={!editable}
          onChange={(b) => form.setValue("retain_response_bodies", b, { shouldDirty: true })}
          label="Retain response bodies"
          description="When on, a truncated excerpt of each check's response body is stored with the result so you can inspect it later. Leave it off if client APIs may return personal data: validation runs either way, and without it we keep only status, timing, safe headers and rule results."
        />
      </Card>

      <Card title="Report branding">
        {!branded && sub.data && (
          <UpgradeNotice
            className="mb-4"
            error={new ApiError(402, "FEATURE_NOT_IN_PLAN", `Branded reports are not included in your ${sub.data.plan_name} plan.`)}
          />
        )}
        <div className="grid gap-4 sm:grid-cols-[200px_1fr]">
          <Field label="Brand colour" error={form.formState.errors.brand_color?.message} hint="Hex, e.g. #3859D6">
            {(p) => (
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Pick brand colour"
                  disabled={!editable || !branded}
                  value={/^#[0-9a-fA-F]{6}$/.test(v.brand_color) ? v.brand_color : "#3859d6"}
                  onChange={(e) => form.setValue("brand_color", e.target.value, { shouldDirty: true, shouldValidate: true })}
                  className="h-9 w-10 shrink-0 cursor-pointer rounded-[8px] border border-line bg-surface p-1 disabled:cursor-not-allowed disabled:opacity-50"
                />
                <Input {...p} disabled={!editable || !branded} className="font-mono text-[13px]" placeholder="#3859D6" {...form.register("brand_color")} />
              </div>
            )}
          </Field>
          <Field label="Logo URL" error={form.formState.errors.logo_url?.message} hint="HTTPS image, shown on reports and share pages.">
            {(p) => <Input {...p} type="url" disabled={!editable || !branded} className="font-mono text-[13px]" placeholder="https://agency.com/logo.svg" {...form.register("logo_url")} />}
          </Field>
        </div>
      </Card>

      {editable && (
        <div className="flex items-center justify-end gap-3">
          <FormError error={error} />
          <Button type="submit" loading={form.formState.isSubmitting} disabled={!form.formState.isDirty}>
            Save changes
          </Button>
        </div>
      )}
    </form>
  );
}

/* ------------------------------------------------------------------ profile */
const profileSchema = z.object({ full_name: z.string().trim().min(1, "Enter your name.").max(120), timezone: z.string().min(1) });
type ProfileValues = z.infer<typeof profileSchema>;

function ProfileSettings() {
  const { user, refresh } = useSession();
  const toast = useToast();
  const [error, setError] = useState<unknown>(null);
  const form = useForm<ProfileValues>({ resolver: zodResolver(profileSchema), defaultValues: { full_name: user.full_name, timezone: user.timezone } });
  const tz = useWatch({ control: form.control, name: "timezone" });

  const onSubmit = form.handleSubmit(async (vals) => {
    setError(null);
    try {
      const r = await api<User>("/auth/me", { method: "PATCH", body: vals });
      form.reset({ full_name: r.data.full_name, timezone: r.data.timezone });
      await refresh();
      toast({ kind: "success", title: "Profile saved" });
    } catch (e) {
      if (e instanceof ApiError && e.code === "INVALID_TIMEZONE") form.setError("timezone", { message: e.message });
      else if (!applyFieldErrors(e, form.setError, ["full_name", "timezone"])) setError(e);
    }
  });

  return (
    <div className="flex max-w-[760px] flex-col gap-6">
      <form onSubmit={onSubmit} noValidate>
        <Card title="Profile">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Full name" error={form.formState.errors.full_name?.message}>
              {(p) => <Input {...p} autoComplete="name" {...form.register("full_name")} />}
            </Field>
            <Field label="Email" hint="Contact support to change your sign-in email.">
              {(p) => <Input {...p} value={user.email} readOnly disabled />}
            </Field>
            <Field label="Your time zone" error={form.formState.errors.timezone?.message} hint="All times in the dashboard are shown in this zone.">
              {(p) => <TimezoneSelect {...p} value={tz} onChange={(z) => form.setValue("timezone", z, { shouldDirty: true })} />}
            </Field>
          </div>
          <div className="mt-5 flex items-center justify-end gap-3 border-t border-line pt-4">
            <FormError error={error} />
            <Button type="submit" loading={form.formState.isSubmitting} disabled={!form.formState.isDirty}>
              Save profile
            </Button>
          </div>
        </Card>
      </form>
      <ChangePassword />
    </div>
  );
}

const pwSchema = z
  .object({ current_password: z.string().min(1, "Enter your current password."), new_password: passwordSchema, confirm: z.string() })
  .refine((v) => v.new_password === v.confirm, { path: ["confirm"], message: "Passwords don't match." });
type PwValues = z.infer<typeof pwSchema>;

function ChangePassword() {
  const toast = useToast();
  const [error, setError] = useState<unknown>(null);
  const form = useForm<PwValues>({ resolver: zodResolver(pwSchema), defaultValues: { current_password: "", new_password: "", confirm: "" }, mode: "onTouched" });
  const pw = useWatch({ control: form.control, name: "new_password" });

  const onSubmit = form.handleSubmit(async ({ current_password, new_password }) => {
    setError(null);
    try {
      const r = await api("/auth/change-password", { body: { current_password, new_password } });
      form.reset();
      toast({ kind: "success", title: "Password changed", description: r.message });
    } catch (e) {
      if (e instanceof ApiError && e.code === "INVALID_CREDENTIALS") form.setError("current_password", { message: e.message });
      else if (!applyFieldErrors(e, form.setError, ["current_password", "new_password"])) setError(e);
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate>
      <Card title="Change password">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Current password" error={form.formState.errors.current_password?.message} className="sm:col-span-2 sm:max-w-[calc(50%-0.5rem)]">
            {(p) => <Input {...p} type="password" autoComplete="current-password" {...form.register("current_password")} />}
          </Field>
          <Field label="New password" error={form.formState.errors.new_password?.message}>
            {(p) => (
              <>
                <Input {...p} type="password" autoComplete="new-password" {...form.register("new_password")} />
                <PasswordChecklist value={pw ?? ""} />
              </>
            )}
          </Field>
          <Field label="Confirm new password" error={form.formState.errors.confirm?.message}>
            {(p) => <Input {...p} type="password" autoComplete="new-password" {...form.register("confirm")} />}
          </Field>
        </div>
        <div className="mt-5 flex items-center justify-end gap-3 border-t border-line pt-4">
          <p className="mr-auto text-[12.5px] text-muted">Other signed-in devices will be signed out.</p>
          <FormError error={error} />
          <Button type="submit" variant="secondary" loading={form.formState.isSubmitting}>
            Change password
          </Button>
        </div>
      </Card>
    </form>
  );
}

/* ------------------------------------------------------------------ audit */
type AuditEntry = { id: string; action: string; summary: string; target_type: string | null; target_id: string | null; user: string | null; created_at: string };

function AuditLog() {
  const { workspace } = useSession();
  const [page, setPage] = useState(1);
  const log = useApi<AuditEntry[]>(`/workspaces/${workspace.id}/audit-logs`, { page, page_size: 50 });
  return (
    <Card pad={false} title="Audit log" action={<span className="text-[12px] text-muted">Who changed what, newest first</span>}>
      {log.loading && !log.data ? (
        <SkeletonRows rows={6} cols={4} />
      ) : log.error instanceof ApiError && log.error.status === 402 ? (
        <div className="p-4">
          <UpgradeNotice error={log.error} />
        </div>
      ) : log.error ? (
        <ErrorState error={log.error} onRetry={log.reload} />
      ) : !log.data?.length ? (
        <EmptyState icon={ScrollText} title="No activity yet" />
      ) : (
        <>
          <TableWrap>
            <thead className="border-b border-line bg-[#fbfbfc]">
              <tr>
                <Th>Time</Th>
                <Th>Actor</Th>
                <Th>Action</Th>
                <Th>Summary</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {log.data.map((e) => (
                <tr key={e.id}>
                  <Td className="whitespace-nowrap font-mono text-[12.5px] tabular-nums text-muted">{fmtDateTime(e.created_at, { second: "2-digit" })}</Td>
                  <Td className="whitespace-nowrap">{e.user ?? <span className="text-muted">System</span>}</Td>
                  <Td className="whitespace-nowrap font-mono text-[12.5px]">{e.action}</Td>
                  <Td className="text-muted">{e.summary}</Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
          <Pagination meta={log.meta} onPage={setPage} />
        </>
      )}
    </Card>
  );
}
