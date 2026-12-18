"use client";
import { useState } from "react";
import { AlertTriangle, Bell, Hash, Mail, MessageCircle, MessageSquare, MoreHorizontal, Plus, Send, Smartphone, Users, Webhook } from "lucide-react";
import { api, ApiError, useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtDateTime, timeAgo } from "@/lib/format";
import type { Channel, ChannelKind, Delivery } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { StatusBadge, Tag } from "@/components/ui/status";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { Card, ConfirmDialog, EmptyState, ErrorState, FormError, PageHeader, Pagination, SkeletonRows, TableWrap, Td, Th, UpgradeNotice } from "@/components/app/ui";
import { useClientOptions, useSubscription } from "./hooks";
import { FilterSelect, Switch } from "./shared";
import { WebhookDocs } from "./webhook-docs";

const EVENTS = [
  { id: "incident.opened", label: "Incident opened", hint: "A monitor crossed its failure threshold." },
  { id: "incident.resolved", label: "Incident resolved", hint: "The API recovered or someone resolved it." },
  { id: "incident.updated", label: "Incident updated", hint: "The failure reason changed while open." },
  { id: "incident.reminder", label: "Still down reminder", hint: "Repeats at 30 min, 2 h and 8 h until someone presses “I'm on it”. Email and chat channels get it with “Incident opened”." },
];

type KindInfo = { id: ChannelKind; label: string; Icon: typeof Mail; d: string; steps?: string[] };
const KINDS: KindInfo[] = [
  { id: "email", label: "Email", Icon: Mail, d: "Send to one or more addresses." },
  {
    id: "slack", label: "Slack", Icon: Hash, d: "Post to a Slack channel.",
    steps: ["In Slack, open Apps (or api.slack.com/apps) → Create an app → From scratch.", "Turn on Incoming Webhooks, then “Add New Webhook to Workspace” and pick the channel.", "Copy the webhook URL (starts with https://hooks.slack.com/) and paste it below."],
  },
  {
    id: "teams", label: "Microsoft Teams", Icon: Users, d: "Post a card to a Teams channel.",
    steps: ["In Teams, open the channel → ••• → Workflows (or Connectors).", "Choose “Post to a channel when a webhook request is received” (or Incoming Webhook) and finish the steps.", "Copy the URL it gives you and paste it below."],
  },
  {
    id: "discord", label: "Discord", Icon: MessageSquare, d: "Post to a Discord channel.",
    steps: ["In Discord, open Server Settings → Integrations → Webhooks → New Webhook.", "Pick the channel, then “Copy Webhook URL”.", "Paste it below."],
  },
  {
    id: "telegram", label: "Telegram", Icon: MessageCircle, d: "Message a Telegram chat or group.",
    steps: ["In Telegram, message @BotFather, send /newbot and follow the steps. Copy the bot token.", "Add your new bot to the group (or start a chat with it).", "Get the chat id: message @userinfobot in that chat, or use the group id (it starts with -100)."],
  },
  { id: "sms", label: "SMS / WhatsApp", Icon: Smartphone, d: "Text message via Twilio." },
  { id: "webhook", label: "Webhook", Icon: Webhook, d: "Signed JSON POST to your endpoint." },
];
const KIND = Object.fromEntries(KINDS.map((k) => [k.id, k])) as Record<ChannelKind, KindInfo>;
const isChat = (k: ChannelKind) => k === "slack" || k === "teams" || k === "discord";

export function IntegrationsPage() {
  const { can } = useSession();
  const toast = useToast();
  const manage = can("manage");
  const channels = useApi<Channel[]>("/notification-channels");
  const sub = useSubscription();
  const [editing, setEditing] = useState<Channel | "new" | null>(null);
  const [secret, setSecret] = useState<{ name: string; secret: string } | null>(null);
  const [deleting, setDeleting] = useState<Channel | null>(null);
  const [rotating, setRotating] = useState<Channel | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [deliveryNonce, setDeliveryNonce] = useState(0);
  const webhooksAllowed = !!sub.data?.features.webhooks;

  const patch = async (c: Channel, body: Record<string, unknown>, msg: string) => {
    setBusy(c.id);
    try {
      const r = await api<Channel>(`/notification-channels/${c.id}`, { method: "PATCH", body });
      toast({ kind: "success", title: msg });
      channels.reload();
      return r.data;
    } catch (e) {
      toast({ kind: "error", title: "Couldn't update channel", description: e instanceof Error ? e.message : undefined });
      return null;
    } finally {
      setBusy(null);
    }
  };

  const test = async (c: Channel) => {
    setBusy(c.id);
    try {
      const r = await api(`/notification-channels/${c.id}/test`, { method: "POST" });
      toast({ kind: "success", title: "Test queued", description: r.message });
      setDeliveryNonce((n) => n + 1);
    } catch (e) {
      toast({ kind: "error", title: "Couldn't send test", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Integrations"
        description="Where incident alerts go: email, Slack, Microsoft Teams, Discord, Telegram, SMS / WhatsApp or a signed webhook."
        actions={
          manage ? (
            <Button onClick={() => setEditing("new")}>
              <Plus className="size-4" aria-hidden /> Add channel
            </Button>
          ) : undefined
        }
      />

      <div className="flex flex-col gap-6">
        <Card pad={false} title="Notification channels">
          {channels.loading && !channels.data ? (
            <SkeletonRows rows={3} cols={5} />
          ) : channels.error ? (
            <ErrorState error={channels.error} onRetry={channels.reload} />
          ) : !channels.data?.length ? (
            <EmptyState
              icon={Bell}
              title="No alert channels"
              description="Without a channel, incidents still open in the dashboard but nobody is notified."
              action={manage ? <Button size="sm" onClick={() => setEditing("new")}>Add channel</Button> : undefined}
            />
          ) : (
            <ul className="divide-y divide-line">
              {channels.data.map((c) => (
                <li key={c.id} className={cn("flex flex-col gap-3 px-4 py-3.5 md:flex-row md:items-center", !c.enabled && "bg-[#fbfbfc]")}>
                  <div className="flex min-w-0 flex-1 items-start gap-3">
                    <span className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-[8px] border border-line bg-bg" aria-hidden>
                      {(() => {
                        const I = KIND[c.kind]?.Icon ?? Webhook;
                        return <I className="size-4 text-muted" />;
                      })()}
                    </span>
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-2 text-[13.5px] font-medium text-ink">
                        {c.name}
                        {c.enabled ? <StatusBadge status="operational" label="Enabled" /> : <StatusBadge status="paused" label="Disabled" />}
                        {c.is_default && <Tag>Default</Tag>}
                        {c.client_name && <Tag>{c.client_name} only</Tag>}
                      </p>
                      <p className="mt-0.5 truncate font-mono text-[12px] text-muted">
                        <span className="mr-1.5 font-sans text-ink/70">{KIND[c.kind]?.label ?? c.kind}</span>
                        {c.target ?? (c.kind === "email" ? c.recipients.join(", ") : c.url)}
                      </p>
                      <p className="mt-1 text-[12px] text-muted">{c.events.length ? c.events.join(" · ") : "All events"}</p>
                    </div>
                  </div>
                  {manage && (
                    <div className="flex shrink-0 flex-wrap items-center gap-1.5 md:justify-end">
                      <Button variant="secondary" size="sm" onClick={() => test(c)} disabled={busy === c.id || !c.enabled} title={!c.enabled ? "Enable the channel to test it" : undefined}>
                        <Send className="size-3.5" aria-hidden /> Test
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => setEditing(c)}>
                        Edit
                      </Button>
                      <ChannelMenu
                        channel={c}
                        disabled={busy === c.id}
                        onToggle={() => patch(c, { enabled: !c.enabled }, c.enabled ? "Channel disabled" : "Channel enabled")}
                        onRotate={() => setRotating(c)}
                        onDelete={() => setDeleting(c)}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <DeliveryLog key={deliveryNonce} channels={channels.data ?? []} />

        <Card title="Webhook format and signature verification">
          <WebhookDocs />
        </Card>

        {process.env.NODE_ENV === "development" && (
          <Card title="Testing webhooks locally">
            <p className="text-[13px] text-muted">
              Point a webhook channel at <span className="font-mono text-ink">http://127.0.0.1:8000/api/v1/dev/webhook-inbox/test</span> (add{" "}
              <span className="font-mono">127.0.0.1:8000</span> to <span className="font-mono">SSRF_DEV_ALLOWLIST</span>), press Test, then open{" "}
              <a className="font-mono text-accent hover:underline" href="/api/v1/dev/webhook-inbox" target="_blank" rel="noreferrer">/api/v1/dev/webhook-inbox</a> to see the signed request.
            </p>
          </Card>
        )}
      </div>

      {editing && (
        <ChannelModal
          channel={editing === "new" ? null : editing}
          webhooksAllowed={webhooksAllowed}
          planName={sub.data?.plan_name}
          onClose={() => setEditing(null)}
          onSaved={(c) => {
            channels.reload();
            if (c.signing_secret) setSecret({ name: c.name, secret: c.signing_secret });
          }}
        />
      )}
      <SecretModal value={secret} onClose={() => setSecret(null)} />
      <ConfirmDialog
        open={!!rotating}
        onClose={() => setRotating(null)}
        title="Rotate signing secret?"
        description="The current secret stops working immediately. Update your endpoint with the new secret right after rotating, or deliveries will fail verification."
        confirmLabel="Rotate secret"
        onConfirm={async () => {
          if (!rotating) return;
          const r = await patch(rotating, { rotate_secret: true }, "Signing secret rotated");
          if (r?.signing_secret) setSecret({ name: r.name, secret: r.signing_secret });
        }}
      />
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Delete channel?"
        description={
          <>
            <span className="font-medium text-ink">{deleting?.name}</span> will stop receiving alerts. Monitors that use it specifically will fall back to default channels.
          </>
        }
        confirmLabel="Delete channel"
        danger
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await api(`/notification-channels/${deleting.id}`, { method: "DELETE" });
            toast({ kind: "success", title: "Channel deleted" });
            channels.reload();
          } catch (e) {
            throw e; // ConfirmDialog shows the message and stays open
          }
        }}
      />
    </div>
  );
}

function ChannelMenu({ channel, disabled, onToggle, onRotate, onDelete }: { channel: Channel; disabled: boolean; onToggle: () => void; onRotate: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const item = "flex w-full items-center px-3 py-2 text-left text-[13px] hover:bg-bg focus-visible:bg-bg focus-visible:outline-none";
  return (
    <div
      className="relative"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === "Escape") setOpen(false);
      }}
    >
      <Button variant="ghost" size="sm" aria-haspopup="menu" aria-expanded={open} aria-label={`More actions for ${channel.name}`} onClick={() => setOpen((o) => !o)} disabled={disabled}>
        <MoreHorizontal className="size-4" />
      </Button>
      {open && (
        <div role="menu" className="absolute right-0 top-9 z-20 w-48 overflow-hidden rounded-[9px] border border-line bg-surface py-1 shadow-[var(--shadow-pop)]">
          <button role="menuitem" className={item} onClick={() => { setOpen(false); onToggle(); }}>
            {channel.enabled ? "Disable" : "Enable"}
          </button>
          {channel.kind === "webhook" && (
            <button role="menuitem" className={item} onClick={() => { setOpen(false); onRotate(); }}>
              Rotate signing secret
            </button>
          )}
          <button role="menuitem" className={cn(item, "text-bad")} onClick={() => { setOpen(false); onDelete(); }}>
            Delete
          </button>
        </div>
      )}
    </div>
  );
}

function ChannelModal({
  channel,
  webhooksAllowed,
  planName,
  onClose,
  onSaved,
}: {
  channel: Channel | null;
  webhooksAllowed: boolean;
  planName?: string;
  onClose: () => void;
  onSaved: (c: Channel) => void;
}) {
  const toast = useToast();
  const clients = useClientOptions();
  const kinds = useApi<{ sms: boolean; whatsapp: boolean }>("/notification-channels/kinds");
  const [kind, setKind] = useState<ChannelKind>(channel?.kind ?? "email");
  const [name, setName] = useState(channel?.name ?? "");
  const [recipients, setRecipients] = useState((channel?.recipients ?? []).join(", "));
  const [url, setUrl] = useState(channel?.kind === "webhook" ? (channel?.url ?? "") : "");
  const [botToken, setBotToken] = useState("");
  const [chatId, setChatId] = useState(channel?.chat_id ?? "");
  const [phone, setPhone] = useState(channel?.phone ?? "");
  const [via, setVia] = useState<"sms" | "whatsapp">(channel?.via ?? "sms");
  const [events, setEvents] = useState<string[]>(channel?.events ?? ["incident.opened", "incident.resolved"]);
  const [clientId, setClientId] = useState(channel?.client_id ?? "");
  const [isDefault, setIsDefault] = useState(channel?.is_default ?? true);
  const [enabled, setEnabled] = useState(channel?.enabled ?? true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  const info = KIND[kind];
  const smsReady = via === "whatsapp" ? kinds.data?.whatsapp : kinds.data?.sms;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const list = recipients.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean);
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = "Give the channel a name.";
    if (kind === "email") {
      if (!list.length) errs.recipients = "Add at least one recipient.";
      else if (list.some((r) => !/^\S+@\S+\.\S+$/.test(r))) errs.recipients = "One of the addresses isn't valid.";
      else if (list.length > 20) errs.recipients = "Up to 20 recipients.";
    } else if (kind === "webhook") {
      // http:// is allowed only for development receivers the server allowlists; the server decides (A-07).
      if (!/^https?:\/\//i.test(url.trim())) errs.url = "Use an https:// URL.";
    } else if (isChat(kind)) {
      if (!channel && !/^https:\/\//i.test(url.trim())) errs.url = "Paste the webhook URL (it starts with https://).";
    } else if (kind === "telegram") {
      if (!channel && !botToken.trim()) errs.bot_token = "Paste the bot token from @BotFather.";
      if (!chatId.trim()) errs.chat_id = "Enter the chat id.";
    } else if (kind === "sms" && !/^\+[1-9]\d{6,14}$/.test(phone.replace(/[\s()-]/g, ""))) errs.phone = "Use international format, e.g. +919812345678.";
    if (!events.length) errs.events = "Choose at least one event.";
    setFe(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    setError(null);
    const target: Record<string, unknown> =
      kind === "email"
        ? { recipients: list }
        : kind === "webhook" || isChat(kind)
          ? url.trim()
            ? { url: url.trim() }
            : {}
          : kind === "telegram"
            ? { chat_id: chatId.trim(), ...(botToken.trim() ? { bot_token: botToken.trim() } : {}) }
            : { phone: phone.replace(/[\s()-]/g, ""), via };
    const body: Record<string, unknown> = { name: name.trim(), events, client_id: clientId || null, is_default: isDefault, enabled, ...target };
    try {
      const r = channel
        ? await api<Channel>(`/notification-channels/${channel.id}`, { method: "PATCH", body })
        : await api<Channel>("/notification-channels", { body: { kind, ...body } });
      toast({ kind: "success", title: channel ? "Channel saved" : "Channel created", description: channel ? undefined : "Press Test to send a sample alert." });
      onSaved(r.data);
      onClose();
    } catch (err) {
      if (err instanceof ApiError) {
        const mapped: Record<string, string> = {};
        for (const [k, v] of Object.entries(err.fieldErrors)) mapped[k.split(".")[0]] = v;
        if (err.code === "RECIPIENTS_REQUIRED") mapped.recipients = err.message;
        if (["URL_REQUIRED", "HTTPS_REQUIRED", "BLOCKED_DESTINATION", "INVALID_WEBHOOK_URL"].includes(err.code)) mapped.url = err.message;
        if (["TOKEN_REQUIRED", "INVALID_TOKEN"].includes(err.code)) mapped.bot_token = err.message;
        if (err.code === "INVALID_CHAT_ID") mapped.chat_id = err.message;
        if (["INVALID_PHONE", "SMS_NOT_CONFIGURED"].includes(err.code)) mapped.phone = err.message;
        if (Object.keys(mapped).length) setFe(mapped);
        else setError(err);
      } else setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={channel ? `Edit ${channel.name}` : "Add notification channel"}
      size="lg"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" form="channel-form" loading={busy} disabled={(kind === "webhook" && !webhooksAllowed && !channel) || (kind === "sms" && !smsReady && !channel)}>
            {channel ? "Save changes" : "Create channel"}
          </Button>
        </>
      }
    >
      <form id="channel-form" onSubmit={submit} noValidate className="grid gap-4">
        {!channel && (
          <div role="radiogroup" aria-label="Channel type" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {KINDS.map((o) => (
              <button
                key={o.id}
                type="button"
                role="radio"
                aria-checked={kind === o.id}
                onClick={() => {
                  setKind(o.id);
                  setFe({});
                }}
                className={cn("flex items-start gap-2.5 rounded-[8px] border px-3 py-2.5 text-left transition-colors", kind === o.id ? "border-accent bg-accent-soft" : "border-line hover:border-line-strong")}
              >
                <o.Icon className="mt-0.5 size-4 shrink-0 text-muted" aria-hidden />
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-medium text-ink">{o.label}</span>
                  <span className="block text-[12px] text-muted">{o.d}</span>
                </span>
              </button>
            ))}
          </div>
        )}
        {kind === "webhook" && !webhooksAllowed && !channel && (
          <UpgradeNotice error={new ApiError(402, "FEATURE_NOT_IN_PLAN", `Webhook notifications are not included in your ${planName ?? "current"} plan.`)} />
        )}
        {info.steps && (
          <div className="rounded-[10px] border border-line bg-bg px-3.5 py-3">
            <p className="mb-1.5 text-[12.5px] font-semibold uppercase tracking-wide text-muted">How to set it up</p>
            <ol className="list-decimal space-y-1 pl-4 text-[13px] text-ink">
              {info.steps.map((st) => (
                <li key={st}>{st}</li>
              ))}
            </ol>
          </div>
        )}
        <Field label="Name" error={fe.name} required>
          {(p) => <Input {...p} value={name} maxLength={120} onChange={(e) => setName(e.target.value)} placeholder={kind === "email" ? "On-call team" : kind === "webhook" ? "Ops webhook" : `${info.label} alerts`} />}
        </Field>
        {kind === "email" && (
          <Field label="Recipients" error={fe.recipients} hint="Separate addresses with commas or new lines. Up to 20." required>
            {(p) => <Textarea {...p} rows={2} value={recipients} onChange={(e) => setRecipients(e.target.value)} className="font-mono text-[13px]" placeholder="oncall@agency.com, cto@client.com" />}
          </Field>
        )}
        {kind === "webhook" && (
          <Field label="Endpoint URL" error={fe.url} hint={channel ? "Leave as is to keep the current URL." : "Must be https. We sign every request; the secret is shown once after creating."} required>
            {(p) => <Input {...p} type="url" inputMode="url" value={url} onChange={(e) => setUrl(e.target.value)} className="font-mono text-[13px]" placeholder="https://hooks.example.com/pulseboard" />}
          </Field>
        )}
        {isChat(kind) && (
          <Field
            label="Webhook URL"
            error={fe.url}
            hint={channel ? `Saved: ${channel.target ?? "hidden"}. Leave empty to keep it, or paste a new one.` : "Stored encrypted. We only ever show the last few characters."}
            required={!channel}
          >
            {(p) => <Input {...p} type="url" inputMode="url" autoComplete="off" value={url} onChange={(e) => setUrl(e.target.value)} className="font-mono text-[13px]" placeholder={kind === "slack" ? "https://hooks.slack.com/services/…" : kind === "discord" ? "https://discord.com/api/webhooks/…" : "https://…webhook.office.com/…"} />}
          </Field>
        )}
        {kind === "telegram" && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Bot token" error={fe.bot_token} hint={channel ? "Leave empty to keep the saved token." : "Stored encrypted."} required={!channel}>
              {(p) => <Input {...p} type="password" autoComplete="off" value={botToken} onChange={(e) => setBotToken(e.target.value)} className="font-mono text-[13px]" placeholder="123456789:AA…" />}
            </Field>
            <Field label="Chat id" error={fe.chat_id} required>
              {(p) => <Input {...p} value={chatId} onChange={(e) => setChatId(e.target.value)} className="font-mono text-[13px]" placeholder="-1001234567890" />}
            </Field>
          </div>
        )}
        {kind === "sms" && (
          <>
            {kinds.data && !smsReady && (
              <p role="alert" className="rounded-[8px] border border-[#f0d9b5] bg-warn-soft px-3 py-2.5 text-[13px] text-[#8a5410]">
                {via === "whatsapp" ? "WhatsApp" : "SMS"} isn&apos;t set up on this server yet. The server owner needs to add Twilio credentials (TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN and a sender number).
              </p>
            )}
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Send by">
                {(p) => (
                  <Select {...p} value={via} onChange={(e) => setVia(e.target.value as "sms" | "whatsapp")}>
                    <option value="sms">SMS text message</option>
                    <option value="whatsapp">WhatsApp</option>
                  </Select>
                )}
              </Field>
              <Field label="Phone number" error={fe.phone} hint="International format with country code." required>
                {(p) => <Input {...p} type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} className="font-mono text-[13px]" placeholder="+919812345678" />}
              </Field>
            </div>
          </>
        )}
        <fieldset>
          <legend className="text-[13px] font-medium text-ink">Events</legend>
          <div className="mt-1.5 divide-y divide-line rounded-[8px] border border-line">
            {EVENTS.map((ev) => (
              <label key={ev.id} className="flex cursor-pointer items-start gap-3 px-3 py-2">
                <input
                  type="checkbox"
                  className="mt-1 accent-[#3859d6]"
                  checked={events.includes(ev.id)}
                  onChange={(e) => setEvents((cur) => (e.target.checked ? [...cur, ev.id] : cur.filter((x) => x !== ev.id)))}
                />
                <span>
                  <span className="block text-[13px] text-ink">{ev.label}</span>
                  <span className="block text-[12px] text-muted">{ev.hint}</span>
                </span>
              </label>
            ))}
          </div>
          {fe.events && (
            <p role="alert" className="mt-1 text-[12px] text-bad">
              {fe.events}
            </p>
          )}
        </fieldset>
        <Field label="Client scope" error={fe.client_id} hint="Limit this channel to one client's incidents.">
          {(p) => (
            <Select {...p} value={clientId} onChange={(e) => setClientId(e.target.value)}>
              <option value="">All clients</option>
              {(clients.data ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="grid gap-3 rounded-[8px] border border-line px-3 py-3">
          <Switch
            checked={isDefault}
            onChange={setIsDefault}
            label="Default channel"
            description="Alerts from monitors that don't pick specific channels go to every default channel."
          />
          <div className="h-px bg-line" />
          <Switch checked={enabled} onChange={setEnabled} label="Enabled" description="Disabled channels keep their settings but receive nothing." />
        </div>
        <FormError error={error} />
      </form>
    </Modal>
  );
}

function SecretModal({ value, onClose }: { value: { name: string; secret: string } | null; onClose: () => void }) {
  return (
    <Modal open={!!value} onClose={onClose} title="Webhook signing secret" description={value ? `For ${value.name}` : undefined} footer={<Button onClick={onClose}>I&apos;ve saved it</Button>}>
      {value && (
        <div className="grid gap-3">
          <div role="alert" className="flex items-start gap-2.5 rounded-[8px] border border-[#f0d9b5] bg-warn-soft px-3 py-2.5 text-[13px] text-[#8a5410]">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>
              <span className="font-medium">This is the only time the secret is shown.</span> Store it in your endpoint&apos;s environment
              (for example <span className="font-mono">PULSEBOARD_WEBHOOK_SECRET</span>). If you lose it, rotate it.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Input readOnly value={value.secret} className="font-mono text-[12.5px]" aria-label="Signing secret" onFocus={(e) => e.currentTarget.select()} />
            <CopyButton value={value.secret} />
          </div>
        </div>
      )}
    </Modal>
  );
}

function DeliveryLog({ channels }: { channels: Channel[] }) {
  const [status, setStatus] = useState("");
  const [channelId, setChannelId] = useState("");
  const [page, setPage] = useState(1);
  const log = useApi<Delivery[]>(
    "/notification-deliveries",
    { status: status || undefined, channel_id: channelId || undefined, page, page_size: 25 },
    { refreshMs: 10000 },
  );
  return (
    <Card
      pad={false}
      title="Delivery log"
      action={
        <span className="flex items-center gap-1.5 text-[12px] text-muted">
          <span className="size-1.5 rounded-full bg-ok" aria-hidden /> Auto-refreshes every 10s
        </span>
      }
    >
      <div className="flex flex-wrap gap-2 border-b border-line px-4 py-3">
        <FilterSelect label="Status" value={status} onChange={(v) => { setStatus(v); setPage(1); }}>
          <option value="">All</option>
          <option value="sent">Sent</option>
          <option value="pending">Pending / retrying</option>
          <option value="failed">Failed</option>
        </FilterSelect>
        <FilterSelect label="Channel" value={channelId} onChange={(v) => { setChannelId(v); setPage(1); }} className="min-w-[180px]">
          <option value="">All channels</option>
          {channels.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </FilterSelect>
      </div>
      {log.loading && !log.data ? (
        <SkeletonRows rows={4} cols={6} />
      ) : log.error ? (
        <ErrorState error={log.error} onRetry={log.reload} />
      ) : !log.data?.length ? (
        <EmptyState icon={Send} title="No deliveries yet" description="Send a test to a channel, or wait for the next incident." />
      ) : (
        <>
          <TableWrap>
            <thead className="border-b border-line bg-[#fbfbfc]">
              <tr>
                <Th>Created</Th>
                <Th>Channel</Th>
                <Th>Event</Th>
                <Th>Status</Th>
                <Th className="text-right">Attempts</Th>
                <Th className="text-right">Response</Th>
                <Th>Error</Th>
                <Th>Sent / next try</Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {log.data.map((d) => (
                <tr key={d.id}>
                  <Td className="whitespace-nowrap font-mono text-[12.5px] tabular-nums text-muted">{fmtDateTime(d.created_at, { second: "2-digit" })}</Td>
                  <Td className="whitespace-nowrap">{d.channel_name ?? <span className="text-muted">Deleted channel</span>}</Td>
                  <Td className="font-mono text-[12.5px]">{d.event}</Td>
                  <Td>
                    {d.status === "sent" ? (
                      <StatusBadge status="operational" label="Sent" />
                    ) : d.status === "failed" ? (
                      <StatusBadge status="down" label="Failed" />
                    ) : (
                      <StatusBadge status="pending" label={d.attempts > 0 ? "Retrying" : "Pending"} />
                    )}
                  </Td>
                  <Td className="text-right font-mono text-[12.5px] tabular-nums">{d.attempts}</Td>
                  <Td className="text-right font-mono text-[12.5px] tabular-nums">{d.response_code ?? "—"}</Td>
                  <Td className="max-w-[260px]">
                    <span className="line-clamp-2 text-[12.5px] text-muted" title={d.last_error ?? undefined}>
                      {d.last_error ?? "—"}
                    </span>
                  </Td>
                  <Td className="whitespace-nowrap font-mono text-[12.5px] tabular-nums text-muted">
                    {d.sent_at ? fmtDateTime(d.sent_at, { second: "2-digit" }) : d.next_attempt_at ? `retry ${timeAgo(d.next_attempt_at)}` : "—"}
                  </Td>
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
