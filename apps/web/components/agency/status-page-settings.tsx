"use client";
/**
 * "Status page" management for one client: on/off, address, look, which APIs appear (with public names),
 * public updates, custom domain and subscribers. Works in both Simple and Detailed view modes.
 */
import { useState } from "react";
import { ArrowDown, ArrowUp, CheckCircle2, ExternalLink, Eye, Globe, Megaphone, RefreshCw, Trash2, Users } from "lucide-react";
import { api, ApiError, useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtDateTime, timeAgo } from "@/lib/format";
import { safeColor, UPDATE_STATUSES, type PublicStatusPage, type StatusPageSettings, type StatusPageUpdates, type UpdateStatus } from "@/lib/agency";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { ErrorState, FormError, SkeletonBlock, UpgradeNotice } from "@/components/app/ui";
import { Switch } from "@/components/app/ops/shared";
import { StatusPageView } from "./status-page-view";

type Comp = { monitor_id: string; monitor_name: string; name: string; description: string; visible: boolean };

function Panel({ title, sub, icon: Icon, children, action }: { title: string; sub?: React.ReactNode; icon?: typeof Globe; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="surface-elevated rounded-[12px] border border-line">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-5 py-3.5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-[14.5px] font-semibold text-ink">
            {Icon && <Icon className="size-4 text-muted" aria-hidden />} {title}
          </h2>
          {sub && <p className="mt-0.5 text-[13px] text-muted">{sub}</p>}
        </div>
        {action}
      </div>
      <div className="px-5 py-4">{children}</div>
    </section>
  );
}

export function StatusPageSettingsPanel({ clientId }: { clientId: string }) {
  const settings = useApi<StatusPageSettings>(`/clients/${clientId}/status-page`);
  if (settings.error) return <ErrorState error={settings.error} onRetry={settings.reload} />;
  if (!settings.data) return <SkeletonBlock className="h-64 w-full rounded-[12px]" />;
  return <Editor key={settings.data.id ?? "new"} initial={settings.data} onSaved={settings.setData} />;
}

function Editor({ initial, onSaved }: { initial: StatusPageSettings; onSaved: (s: StatusPageSettings) => void }) {
  const toast = useToast();
  const { can } = useSession();
  const manage = can("manage");
  const [s, setS] = useState(initial);
  const [enabled, setEnabled] = useState(initial.exists ? initial.enabled : true);
  const [slug, setSlug] = useState(initial.slug);
  const [title, setTitle] = useState(initial.title ?? "");
  const [intro, setIntro] = useState(initial.intro ?? "");
  const [color, setColor] = useState(initial.brand_color ?? "");
  const [logo, setLogo] = useState(initial.logo_url ?? "");
  const [badge, setBadge] = useState(initial.show_powered_by);
  const [comps, setComps] = useState<Comp[]>(
    initial.components.map((c) => ({ monitor_id: c.monitor_id, monitor_name: c.monitor_name, name: c.name, description: c.description ?? "", visible: c.visible })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<PublicStatusPage | null>(null);
  const effectiveColor = safeColor(color || s.agency_brand_color);

  const move = (i: number, d: -1 | 1) =>
    setComps((cur) => {
      const n = [...cur];
      const j = i + d;
      if (j < 0 || j >= n.length) return cur;
      [n[i], n[j]] = [n[j], n[i]];
      return n;
    });

  async function save(nextEnabled = enabled) {
    setBusy(true);
    setError(null);
    setFe({});
    try {
      const r = await api<StatusPageSettings>(`/clients/${s.client_id}/status-page`, {
        method: "PUT",
        body: {
          enabled: nextEnabled,
          slug: slug.trim().toLowerCase(),
          title: title.trim() || null,
          intro: intro.trim() || null,
          brand_color: color || null,
          logo_url: logo.trim() || null,
          show_powered_by: badge,
          components: comps.map((c) => ({ monitor_id: c.monitor_id, name: c.name.trim() || c.monitor_name, description: c.description.trim() || null, visible: c.visible })),
        },
      });
      setS(r.data);
      setEnabled(r.data.enabled);
      onSaved(r.data);
      toast({ kind: "success", title: r.data.enabled ? "Status page is live" : "Status page saved", description: r.data.enabled ? "Anyone with the link can see it." : "It's hidden until you turn it on." });
      return r.data;
    } catch (e) {
      if (e instanceof ApiError) {
        const m: Record<string, string> = {};
        for (const [k, v] of Object.entries(e.fieldErrors)) m[k.split(".")[0]] = v;
        if (e.code === "SLUG_TAKEN") m.slug = e.message;
        if (Object.keys(m).length) setFe(m);
        else setError(e);
      } else setError(e);
      return null;
    } finally {
      setBusy(false);
    }
  }

  async function openPreview() {
    const saved = s.exists ? s : await save(false);
    if (!saved) return;
    try {
      setPreview((await api<PublicStatusPage>(`/clients/${saved.client_id}/status-page/preview`)).data);
    } catch (e) {
      toast({ kind: "error", title: "Couldn't load the preview", description: (e as Error).message });
    }
  }

  const link = s.public_url;
  return (
    <div className="flex flex-col gap-5">
      {/* ---------------------------------------------------------------- live switch */}
      <section className="surface-elevated rounded-[12px] border border-line p-5" style={{ borderTop: `3px solid ${effectiveColor}` }}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold text-ink">A status page for {s.client_name}</h2>
            <p className="mt-1 max-w-xl text-[13.5px] leading-relaxed text-muted">
              A public page, in {s.client_name}&apos;s colours, that shows whether their services are working. Their customers can check it and get emails when something
              breaks. It never shows web addresses or technical details.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button variant="secondary" size="sm" onClick={openPreview} disabled={busy}>
              <Eye className="size-3.5" aria-hidden /> Preview
            </Button>
            {manage && (
              <Button size="sm" loading={busy} onClick={() => save(!(s.exists && s.enabled) ? true : false)} variant={s.exists && s.enabled ? "secondary" : "primary"}>
                {s.exists && s.enabled ? "Turn off" : "Publish page"}
              </Button>
            )}
          </div>
        </div>
        {s.exists && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-[10px] border border-line bg-bg px-3 py-2.5">
            <span className={cn("inline-flex items-center gap-1.5 text-[12.5px] font-semibold", s.enabled ? "text-ok" : "text-muted")}>
              <span className={cn("size-2 rounded-full", s.enabled ? "bg-ok" : "bg-[#a0a7b4]")} aria-hidden /> {s.enabled ? "Live" : "Off"}
            </span>
            {link && <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] text-ink">{link}</span>}
            {link && <CopyButton value={link} label="Copy link" />}
            {link && s.enabled && (
              <a href={link} target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-[12.5px] font-medium text-accent hover:underline">
                Open <ExternalLink className="size-3" aria-hidden />
              </a>
            )}
            <span className="inline-flex items-center gap-1 text-[12.5px] text-muted">
              <Users className="size-3.5" aria-hidden /> {s.subscribers} subscriber{s.subscribers === 1 ? "" : "s"}
            </span>
          </div>
        )}
        <FormError error={error} />
        <UpgradeNotice error={error} className="mt-3" />
      </section>

      {/* ---------------------------------------------------------------- APIs shown */}
      <Panel title="What's on the page" sub="Pick the APIs to show and give each a name your client's customers will understand, like “Checkout” or “Mobile app login”.">
        {comps.length === 0 ? (
          <p className="text-[13.5px] text-muted">This client has no APIs yet. Add one first, then come back.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {comps.map((c, i) => (
              <li key={c.monitor_id} className={cn("grid items-center gap-2 rounded-[10px] border border-line px-3 py-2.5 md:grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)_auto]", !c.visible && "bg-bg")}>
                <label className="flex items-center gap-2 text-[13px]">
                  <input
                    type="checkbox"
                    className="size-4 accent-[#3859d6]"
                    checked={c.visible}
                    disabled={!manage}
                    onChange={(e) => setComps((cur) => cur.map((x) => (x.monitor_id === c.monitor_id ? { ...x, visible: e.target.checked } : x)))}
                    aria-label={`Show ${c.monitor_name} on the status page`}
                  />
                  <span className="md:hidden">{c.visible ? "Shown" : "Hidden"}</span>
                </label>
                <div className="min-w-0">
                  <Input
                    value={c.name}
                    maxLength={120}
                    disabled={!manage}
                    onChange={(e) => setComps((cur) => cur.map((x) => (x.monitor_id === c.monitor_id ? { ...x, name: e.target.value } : x)))}
                    aria-label={`Public name for ${c.monitor_name}`}
                  />
                  <p className="mt-1 truncate text-[12px] text-muted" title={c.monitor_name}>
                    Your name: {c.monitor_name} {c.visible ? "" : "· hidden"}
                  </p>
                </div>
                <Input
                  value={c.description}
                  maxLength={300}
                  disabled={!manage}
                  placeholder="Short description (optional)"
                  onChange={(e) => setComps((cur) => cur.map((x) => (x.monitor_id === c.monitor_id ? { ...x, description: e.target.value } : x)))}
                  aria-label={`Description for ${c.monitor_name}`}
                />
                <div className="flex gap-1">
                  <Button variant="ghost" size="sm" onClick={() => move(i, -1)} disabled={!manage || i === 0} aria-label="Move up">
                    <ArrowUp className="size-3.5" />
                  </Button>
                  <Button variant="ghost" size="sm" onClick={() => move(i, 1)} disabled={!manage || i === comps.length - 1} aria-label="Move down">
                    <ArrowDown className="size-3.5" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {/* ---------------------------------------------------------------- look */}
      <Panel title="Address and look">
        <div className="grid gap-4 md:grid-cols-2">
          <Field label="Page address" error={fe.slug} hint="Lowercase letters, numbers and dashes.">
            {(p) => (
              <div className="flex items-center overflow-hidden rounded-[8px] border border-line bg-bg">
                <span className="whitespace-nowrap px-2.5 font-mono text-[12.5px] text-muted">/s/</span>
                <input {...p} value={slug} disabled={!manage} maxLength={60} onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))} className="h-9 min-w-0 flex-1 bg-surface px-2 font-mono text-[13px] outline-none" />
              </div>
            )}
          </Field>
          <Field label="Page name" error={fe.title} hint={`Shown at the top. Leave empty to use “${s.client_name}”.`}>
            {(p) => <Input {...p} value={title} disabled={!manage} maxLength={160} placeholder={s.client_name} onChange={(e) => setTitle(e.target.value)} />}
          </Field>
          <Field label="Welcome text (optional)" error={fe.intro} className="md:col-span-2">
            {(p) => <Textarea {...p} rows={2} value={intro} disabled={!manage} maxLength={1000} placeholder="Live status of the Acme apps. Problems are posted here first." onChange={(e) => setIntro(e.target.value)} />}
          </Field>
          <Field label="Colour" error={fe.brand_color} hint={color ? undefined : s.agency_brand_color ? "Using your agency colour." : "Using the default colour."}>
            {(p) => (
              <div className="flex items-center gap-2">
                <input type="color" value={effectiveColor} disabled={!manage} onChange={(e) => setColor(e.target.value)} className="h-9 w-12 cursor-pointer rounded-[8px] border border-line bg-surface p-1" aria-label="Pick a colour" />
                <Input {...p} value={color} disabled={!manage} maxLength={7} placeholder={s.agency_brand_color ?? "#3859D6"} onChange={(e) => setColor(e.target.value)} className="font-mono" />
                {color && (
                  <Button variant="ghost" size="sm" onClick={() => setColor("")}>
                    Reset
                  </Button>
                )}
              </div>
            )}
          </Field>
          <Field label="Logo URL (optional)" error={fe.logo_url} hint={logo ? undefined : s.client_logo_url ? "Using the client's logo." : s.agency_logo_url ? "Using your agency logo." : "An https:// link to a PNG or SVG."}>
            {(p) => <Input {...p} type="url" value={logo} disabled={!manage} placeholder="https://…/logo.png" onChange={(e) => setLogo(e.target.value)} className="font-mono text-[13px]" />}
          </Field>
          <div className="md:col-span-2 rounded-[10px] border border-line px-3 py-3">
            <Switch
              checked={badge}
              onChange={setBadge}
              disabled={!manage || (!s.entitlements.remove_powered_by && badge)}
              label="Show “Powered by Pulseboard”"
              description={s.entitlements.remove_powered_by ? "Turn off for a fully white-label page." : "Removing the badge is included in the Agency plan and higher."}
            />
          </div>
        </div>
        {manage && (
          <div className="mt-4 flex justify-end">
            <Button onClick={() => save()} loading={busy}>
              Save changes
            </Button>
          </div>
        )}
      </Panel>

      {s.exists && <UpdatesPanel clientId={s.client_id} live={s.enabled} />}
      {s.exists && <DomainPanel key={s.custom_domain ?? "none"} s={s} onChange={(n) => { setS(n); onSaved(n); }} />}

      <Modal open={!!preview} onClose={() => setPreview(null)} title="Preview" description="This is exactly what visitors see (subscribe button hidden in preview)." size="lg">
        {preview && (
          <div className="max-h-[70vh] overflow-auto rounded-[10px] border border-line bg-bg">
            <StatusPageView page={preview} slug={s.slug} preview />
          </div>
        )}
      </Modal>
    </div>
  );
}

/* ------------------------------------------------------------------ public updates */
function UpdatesPanel({ clientId, live }: { clientId: string; live: boolean }) {
  const toast = useToast();
  const { can } = useSession();
  const data = useApi<StatusPageUpdates>(`/clients/${clientId}/status-page/updates`, undefined, { refreshMs: 30000 });
  const [form, setForm] = useState<null | { incident_id?: string; thread_id?: string; title: string; status: UpdateStatus; body: string; heading: string }>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<unknown>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api(`/clients/${clientId}/status-page/updates`, {
        body: { status: form.status, body: form.body.trim(), title: form.title.trim() || null, incident_id: form.incident_id ?? null, thread_id: form.thread_id ?? null },
      });
      toast({ kind: "success", title: "Update posted", description: r.message });
      setForm(null);
      data.reload();
    } catch (e2) {
      setErr(e2);
    } finally {
      setBusy(false);
    }
  }

  const threads = new Map<string, { title: string; last: string; incident: boolean }>();
  for (const u of data.data?.updates ?? []) if (!threads.has(u.thread_id)) threads.set(u.thread_id, { title: u.title, last: u.status, incident: !!u.incident_id });

  return (
    <Panel
      title="Public updates"
      icon={Megaphone}
      sub={live ? "Tell your client's customers what's going on. Subscribers get each update by email." : "Turn the page on to share updates."}
      action={
        can("incident.update") ? (
          <Button size="sm" variant="secondary" onClick={() => setForm({ title: "", status: "investigating", body: "", heading: "New notice (e.g. planned maintenance)" })}>
            New notice
          </Button>
        ) : undefined
      }
    >
      {data.error ? (
        <ErrorState error={data.error} onRetry={data.reload} />
      ) : !data.data ? (
        <SkeletonBlock className="h-16 w-full" />
      ) : (
        <div className="flex flex-col gap-4">
          {data.data.active_problems.length > 0 && (
            <div>
              <p className="mb-2 text-[12.5px] font-semibold uppercase tracking-wide text-muted">Problems right now</p>
              <ul className="flex flex-col gap-2">
                {data.data.active_problems.map((p) => (
                  <li key={p.incident_id} className="flex flex-wrap items-center justify-between gap-2 rounded-[10px] border border-[#f3c9c9] bg-bad-soft/40 px-3 py-2.5">
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-medium text-ink">{p.on_page ? p.public_title : p.internal_title}</p>
                      <p className="text-[12.5px] text-muted">
                        Since {timeAgo(p.started_at)} ·{" "}
                        {p.acknowledged_by_name ? `${p.acknowledged_by_name} is on it (page says “Our team is investigating”)` : p.status === "open" ? "Nobody is on it yet" : "Being handled"}
                        {!p.on_page && " · this API is hidden on the page"}
                      </p>
                    </div>
                    {can("incident.update") && p.on_page && (
                      <Button size="sm" onClick={() => setForm({ incident_id: p.incident_id, title: "", status: "identified", body: "", heading: p.public_title ?? "Update" })}>
                        Post update
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {data.data.updates.length === 0 ? (
            <p className="text-[13.5px] text-muted">
              No updates posted yet. Problems still appear on the page automatically: “We detected a problem”, then “Our team is investigating” when someone presses “I&apos;m on it”, and “Resolved” when it&apos;s fixed.
            </p>
          ) : (
            <ul className="divide-y divide-line rounded-[10px] border border-line">
              {data.data.updates.slice(0, 20).map((u) => (
                <li key={u.id} className="flex items-start justify-between gap-3 px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-[13.5px] text-ink">
                      <span className="font-semibold">{u.label}</span> · {u.title}
                    </p>
                    <p className="text-[13px] text-ink/80">{u.body}</p>
                    <p className="mt-0.5 text-[12px] text-muted">
                      {fmtDateTime(u.created_at)} {u.author ? `· ${u.author}` : ""} {u.emailed ? "· emailed" : ""}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-1">
                    {!u.incident_id && threads.get(u.thread_id)?.last !== "resolved" && can("incident.update") && (
                      <Button size="sm" variant="ghost" onClick={() => setForm({ thread_id: u.thread_id, title: "", status: "resolved", body: "", heading: u.title })}>
                        Follow up
                      </Button>
                    )}
                    {can("manage") && (
                      <Button
                        size="sm"
                        variant="ghost"
                        aria-label="Delete update"
                        onClick={async () => {
                          await api(`/status-page-updates/${u.id}`, { method: "DELETE" }).catch((e) => toast({ kind: "error", title: "Couldn't delete", description: (e as Error).message }));
                          data.reload();
                        }}
                      >
                        <Trash2 className="size-3.5" />
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <Modal
        open={!!form}
        onClose={() => setForm(null)}
        title="Post a public update"
        description={form?.heading}
        footer={
          <>
            <Button variant="secondary" onClick={() => setForm(null)} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" form="status-update-form" loading={busy}>
              Post update
            </Button>
          </>
        }
      >
        {form && (
          <form id="status-update-form" onSubmit={submit} className="grid gap-4">
            {!form.incident_id && !form.thread_id && (
              <Field label="Title" required>
                {(p) => <Input {...p} value={form.title} maxLength={200} placeholder="Planned maintenance on Sunday 02:00" onChange={(e) => setForm({ ...form, title: e.target.value })} />}
              </Field>
            )}
            <Field label="Status">
              {(p) => (
                <Select {...p} value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value as UpdateStatus })}>
                  {UPDATE_STATUSES.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.label}: {x.hint}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label="Message" required hint="Plain words for the public. Don't include internal details or links.">
              {(p) => <Textarea {...p} rows={3} value={form.body} maxLength={2000} placeholder="We found the cause and are rolling out a fix." onChange={(e) => setForm({ ...form, body: e.target.value })} />}
            </Field>
            <FormError error={err} />
          </form>
        )}
      </Modal>
    </Panel>
  );
}

/* ------------------------------------------------------------------ custom domain */
function DomainPanel({ s, onChange }: { s: StatusPageSettings; onChange: (n: StatusPageSettings) => void }) {
  const toast = useToast();
  const { can } = useSession();
  const [domain, setDomain] = useState(s.custom_domain ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<unknown>(null);

  async function call(kind: "save" | "verify" | "remove") {
    setBusy(kind);
    setErr(null);
    try {
      const path = `/clients/${s.client_id}/status-page/domain${kind === "verify" ? "/verify" : ""}`;
      const r = await api<StatusPageSettings>(path, kind === "remove" ? { method: "DELETE" } : kind === "save" ? { body: { domain } } : { method: "POST" });
      onChange(r.data);
      toast({ kind: kind === "verify" && !r.data.domain?.verified ? "error" : "success", title: r.message ?? "Saved" });
    } catch (e) {
      setErr(e);
    } finally {
      setBusy(null);
    }
  }

  const d = s.domain;
  return (
    <Panel title="Your client's own address" icon={Globe} sub="Show the page at an address like status.yourclient.com instead of our link.">
      {!s.entitlements.custom_domains ? (
        <UpgradeNotice error={new ApiError(402, "FEATURE_NOT_IN_PLAN", "Custom status page addresses are included in the Agency plan and higher.")} />
      ) : (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-end gap-2">
            <Field label="Address" className="min-w-[240px] flex-1">
              {(p) => <Input {...p} value={domain} disabled={!can("manage")} placeholder="status.yourclient.com" onChange={(e) => setDomain(e.target.value)} className="font-mono text-[13px]" />}
            </Field>
            {can("manage") && (
              <Button onClick={() => call("save")} loading={busy === "save"} disabled={!domain.trim() || domain.trim() === s.custom_domain}>
                Save address
              </Button>
            )}
          </div>
          {d && (
            <>
              <div className={cn("flex items-center gap-2 rounded-[10px] px-3 py-2 text-[13px]", d.verified ? "bg-ok-soft text-ok" : "bg-warn-soft text-[#8a5410]")}>
                {d.verified ? <CheckCircle2 className="size-4" aria-hidden /> : <RefreshCw className="size-4" aria-hidden />}
                {d.verified ? `Connected. ${d.name} shows this status page.` : "Waiting for the DNS records below."}
                {d.checked_at && <span className="text-muted"> · checked {timeAgo(d.checked_at)}</span>}
              </div>
              {d.message && <p className="text-[13px] text-muted">{d.message}</p>}
              <div>
                <p className="mb-2 text-[13.5px] text-ink">
                  Ask whoever manages <span className="font-mono">{d.name.split(".").slice(-2).join(".")}</span> to add these two DNS records (in Cloudflare, GoDaddy, Route 53…):
                </p>
                <div className="overflow-x-auto rounded-[10px] border border-line">
                  <table className="w-full text-left text-[12.5px]">
                    <thead className="bg-bg text-muted">
                      <tr>
                        <th className="px-3 py-2 font-medium">Type</th>
                        <th className="px-3 py-2 font-medium">Name</th>
                        <th className="px-3 py-2 font-medium">Value</th>
                        <th className="px-3 py-2" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line font-mono">
                      {[d.cname, d.txt].map((r) => (
                        <tr key={r.type}>
                          <td className="px-3 py-2">{r.type}</td>
                          <td className="px-3 py-2">{r.name}</td>
                          <td className="break-all px-3 py-2">{r.value}</td>
                          <td className="px-3 py-2 text-right">
                            <CopyButton value={r.value} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="mt-2 text-[12.5px] text-muted">
                  The CNAME sends visitors to us; the TXT record proves you control the address. If you use Cloudflare, set the CNAME to “DNS only” (grey cloud). The secure
                  certificate (https) is issued automatically within a minute of the check passing.
                </p>
              </div>
              {can("manage") && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" onClick={() => call("verify")} loading={busy === "verify"}>
                    <RefreshCw className="size-3.5" aria-hidden /> Check DNS now
                  </Button>
                  <Button variant="ghost" onClick={() => call("remove")} loading={busy === "remove"} className="text-bad">
                    Remove address
                  </Button>
                </div>
              )}
            </>
          )}
          <FormError error={err} />
        </div>
      )}
    </Panel>
  );
}
