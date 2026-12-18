"use client";
/**
 * Settings → Security: two-step verification (TOTP), signed-in devices, data export and deletion.
 * Copy is plain English so it reads the same in Simple and Detailed view.
 */
import { useMemo, useState } from "react";
import qrcode from "qrcode-generator";
import { Copy, Download, KeyRound, LaptopMinimal, ShieldCheck, ShieldOff, Trash2 } from "lucide-react";
import { api, ApiError, download, useApi } from "@/lib/api";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { StatusBadge } from "@/components/ui/status";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { Card, ErrorState, FormError, SkeletonRows } from "@/components/app/ui";

type Security = { two_factor_enabled: boolean; two_factor_enabled_at: string | null; recovery_codes_remaining: number };
type SessionRow = { id: string; device: string; ip: string | null; created_at: string; expires_at: string; current: boolean };
type DeletionPreview = {
  workspaces_deleted: { id: string; name: string }[];
  workspaces_left: number;
  purge_days: number;
  purge_on: string;
  two_factor_required: boolean;
};

export function SecuritySettings() {
  const sec = useApi<Security>("/account/security");
  const { workspace, user } = useSession();
  const owner = user.workspaces.find((w) => w.id === workspace.id)?.role === "owner";
  return (
    <div className="flex max-w-[760px] flex-col gap-6">
      <TwoFactorCard sec={sec.data} loading={sec.loading && !sec.data} error={sec.error} reload={sec.reload} />
      <SessionsCard />
      {owner && <WorkspaceDataCard twoFactor={!!sec.data?.two_factor_enabled} />}
      <DeleteAccountCard />
    </div>
  );
}

/* ------------------------------------------------------------------ 2FA */
function QrCode({ text, size = 176 }: { text: string; size?: number }) {
  const { path, n } = useMemo(() => {
    const qr = qrcode(0, "M");
    qr.addData(text);
    qr.make();
    const count = qr.getModuleCount();
    let d = "";
    for (let r = 0; r < count; r++) for (let c = 0; c < count; c++) if (qr.isDark(r, c)) d += `M${c + 2} ${r + 2}h1v1h-1z`;
    return { path: d, n: count + 4 };
  }, [text]);
  return (
    <svg role="img" aria-label="QR code for your authenticator app" width={size} height={size} viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" className="rounded-[8px] border border-line bg-white">
      <rect width={n} height={n} fill="#fff" />
      <path d={path} fill="#14161b" />
    </svg>
  );
}

function RecoveryCodes({ codes }: { codes: string[] }) {
  const toast = useToast();
  const text = codes.join("\n");
  const save = () => {
    const url = URL.createObjectURL(new Blob([`Pulseboard recovery codes\nEach code works once.\n\n${text}\n`], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "pulseboard-recovery-codes.txt";
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  return (
    <div>
      <p className="text-[13px] leading-relaxed text-muted">
        Save these somewhere safe, like a password manager. If you lose your phone, each code lets you sign in once. <span className="font-medium text-ink">You won&apos;t see them again.</span>
      </p>
      <ul className="mt-3 grid grid-cols-2 gap-1.5 rounded-[8px] border border-line bg-bg p-3 font-mono text-[13px] text-ink" aria-label="Recovery codes">
        {codes.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="mt-3 flex gap-2">
        <Button size="sm" variant="secondary" onClick={save}>
          <Download className="size-3.5" aria-hidden /> Download
        </Button>
        <Button
          size="sm"
          variant="secondary"
          onClick={() => navigator.clipboard?.writeText(text).then(() => toast({ kind: "success", title: "Codes copied" }), () => {})}
        >
          <Copy className="size-3.5" aria-hidden /> Copy
        </Button>
      </div>
    </div>
  );
}

function TwoFactorCard({ sec, loading, error, reload }: { sec?: Security; loading: boolean; error?: ApiError; reload: () => void }) {
  const { refresh } = useSession();
  const [open, setOpen] = useState<null | "enable" | "disable" | "codes">(null);
  const close = () => {
    setOpen(null);
    reload();
    refresh();
  };
  return (
    <Card title="Two-step verification">
      {loading ? (
        <SkeletonRows rows={2} cols={2} />
      ) : error || !sec ? (
        <ErrorState error={error} onRetry={reload} />
      ) : (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            {sec.two_factor_enabled ? <ShieldCheck className="mt-0.5 size-5 shrink-0 text-ok" aria-hidden /> : <ShieldOff className="mt-0.5 size-5 shrink-0 text-muted" aria-hidden />}
            <div>
              <div className="flex items-center gap-2">
                <p className="text-[14px] font-medium text-ink">{sec.two_factor_enabled ? "On" : "Off"}</p>
                {sec.two_factor_enabled ? <StatusBadge status="operational" label="Protected" /> : <StatusBadge status="pending" label="Recommended" />}
              </div>
              <p className="mt-1 text-[13px] leading-relaxed text-muted">
                {sec.two_factor_enabled
                  ? `Signing in needs your password and a code from your authenticator app. ${sec.recovery_codes_remaining} recovery code${sec.recovery_codes_remaining === 1 ? "" : "s"} left.`
                  : "Add a second step to sign-in: a 6-digit code from an app like Google Authenticator, 1Password or Authy. Someone with your password still can't get in."}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {sec.two_factor_enabled ? (
              <>
                <Button size="sm" variant="secondary" onClick={() => setOpen("codes")}>
                  <KeyRound className="size-3.5" aria-hidden /> New recovery codes
                </Button>
                <Button size="sm" variant="secondary" onClick={() => setOpen("disable")}>
                  Turn off
                </Button>
              </>
            ) : (
              <Button size="sm" onClick={() => setOpen("enable")}>
                Turn on
              </Button>
            )}
          </div>
        </div>
      )}
      {open === "enable" && <EnableTwoFactor onClose={close} />}
      {(open === "disable" || open === "codes") && <ConfirmWithCode mode={open} onClose={close} />}
    </Card>
  );
}

function EnableTwoFactor({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [step, setStep] = useState<"password" | "scan" | "codes">("password");
  const [password, setPassword] = useState("");
  const [setup, setSetup] = useState<{ secret: string; otpauth_uri: string } | null>(null);
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ secret: string; otpauth_uri: string }>("/account/2fa/setup", { body: { password } });
      setSetup(r.data);
      setPassword("");
      setStep("scan");
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ recovery_codes: string[] }>("/account/2fa/enable", { body: { code } });
      setCodes(r.data.recovery_codes);
      setStep("codes");
      toast({ kind: "success", title: "Two-step verification is on" });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };

  const title = step === "codes" ? "Save your recovery codes" : "Turn on two-step verification";
  return (
    <Modal
      open
      onClose={onClose}
      title={title}
      description={step === "password" ? "First, confirm it's you." : step === "scan" ? "Scan the code with your authenticator app, then type the 6-digit code it shows." : undefined}
      footer={step === "codes" ? <Button onClick={onClose}>I&apos;ve saved them</Button> : undefined}
    >
      {step === "password" && (
        <form onSubmit={start} className="flex flex-col gap-4">
          <Field label="Your password">{(p) => <Input {...p} type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
          <FormError error={error} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy} disabled={!password}>
              Continue
            </Button>
          </div>
        </form>
      )}
      {step === "scan" && setup && (
        <form onSubmit={confirm} className="flex flex-col gap-4">
          <div className="flex flex-col items-center gap-3 sm:flex-row sm:items-start">
            <QrCode text={setup.otpauth_uri} />
            <div className="min-w-0 text-[12.5px] leading-relaxed text-muted">
              <p>Can&apos;t scan? Enter this key in your app instead:</p>
              <p className="mt-1.5 break-all rounded-[6px] bg-bg px-2 py-1.5 font-mono text-[12.5px] text-ink" data-testid="totp-secret">
                {setup.secret.replace(/(.{4})/g, "$1 ").trim()}
              </p>
            </div>
          </div>
          <Field label="6-digit code">
            {(p) => (
              <Input
                {...p}
                autoFocus
                inputMode="numeric"
                autoComplete="one-time-code"
                className="font-mono tracking-[0.2em]"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="123456"
              />
            )}
          </Field>
          <FormError error={error} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={busy} disabled={code.length !== 6}>
              Turn on
            </Button>
          </div>
        </form>
      )}
      {step === "codes" && <RecoveryCodes codes={codes} />}
    </Modal>
  );
}

function ConfirmWithCode({ mode, onClose }: { mode: "disable" | "codes"; onClose: () => void }) {
  const toast = useToast();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [codes, setCodes] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === "disable") {
        await api("/account/2fa/disable", { body: { password, code } });
        toast({ kind: "success", title: "Two-step verification is off" });
        onClose();
      } else {
        const r = await api<{ recovery_codes: string[] }>("/account/2fa/recovery-codes", { body: { password, code } });
        setCodes(r.data.recovery_codes);
      }
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title={mode === "disable" ? "Turn off two-step verification?" : codes ? "Your new recovery codes" : "Create new recovery codes"}
      description={codes ? undefined : mode === "disable" ? "Your account will be protected by your password only." : "Your old recovery codes will stop working."}
      footer={codes ? <Button onClick={onClose}>I&apos;ve saved them</Button> : undefined}
    >
      {codes ? (
        <RecoveryCodes codes={codes} />
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label="Your password">{(p) => <Input {...p} type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
          <Field label="Code from your app (or a recovery code)">
            {(p) => <Input {...p} autoComplete="one-time-code" className="font-mono" value={code} onChange={(e) => setCode(e.target.value)} />}
          </Field>
          <FormError error={error} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant={mode === "disable" ? "danger" : "primary"} loading={busy} disabled={!password || code.trim().length < 6}>
              {mode === "disable" ? "Turn off" : "Create new codes"}
            </Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

/* ------------------------------------------------------------------ sessions */
function SessionsCard() {
  const toast = useToast();
  const list = useApi<SessionRow[]>("/account/sessions");
  const [busy, setBusy] = useState<string | null>(null);
  const others = list.data?.filter((s) => !s.current).length ?? 0;
  const act = async (id: string | "others") => {
    setBusy(id);
    try {
      const r = id === "others" ? await api("/account/sessions/revoke-others", { method: "POST" }) : await api(`/account/sessions/${id}`, { method: "DELETE" });
      toast({ kind: "success", title: r.message ?? "Signed out" });
      list.reload();
    } catch (e) {
      toast({ kind: "error", title: "Couldn't sign out", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card
      pad={false}
      title="Where you're signed in"
      action={
        others > 0 ? (
          <Button size="sm" variant="secondary" loading={busy === "others"} onClick={() => act("others")}>
            Sign out everywhere else
          </Button>
        ) : null
      }
    >
      {list.loading && !list.data ? (
        <SkeletonRows rows={2} cols={3} />
      ) : list.error ? (
        <ErrorState error={list.error} onRetry={list.reload} />
      ) : (
        <ul className="divide-y divide-line">
          {list.data?.map((s) => (
            <li key={s.id} className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="flex min-w-0 items-center gap-3">
                <LaptopMinimal className="size-4 shrink-0 text-muted" aria-hidden />
                <div className="min-w-0">
                  <p className="truncate text-[13.5px] font-medium text-ink">
                    {s.device} {s.current && <span className="ml-1 rounded-full bg-accent-soft px-1.5 py-px text-[11px] font-semibold text-accent">This device</span>}
                  </p>
                  <p className="truncate text-[12px] text-muted">
                    Signed in {fmtDateTime(s.created_at)}
                    {s.ip ? ` · ${s.ip}` : ""}
                  </p>
                </div>
              </div>
              {!s.current && (
                <Button size="sm" variant="ghost" loading={busy === s.id} onClick={() => act(s.id)}>
                  Sign out
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ workspace data */
function WorkspaceDataCard({ twoFactor }: { twoFactor: boolean }) {
  const { workspace } = useSession();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [del, setDel] = useState(false);
  const exportData = async () => {
    setBusy(true);
    try {
      await download("/account/export", `pulseboard-${workspace.slug}.json`);
    } catch (e) {
      toast({ kind: "error", title: "Export failed", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Your workspace data">
      <div className="flex flex-col gap-4">
        <Row
          title="Download a copy"
          text={`Everything in ${workspace.name} as a JSON file: clients, projects, monitors, incidents and check summaries. Passwords, tokens and API keys are never included.`}
          action={
            <Button size="sm" variant="secondary" loading={busy} onClick={exportData}>
              <Download className="size-3.5" aria-hidden /> Export data
            </Button>
          }
        />
        <div className="border-t border-line" />
        <Row
          title="Delete this workspace"
          text="Stops all checks, cancels the subscription and turns off shared report links right away. Everything is erased for good after 7 days."
          action={
            <Button size="sm" variant="secondary" className="text-bad" onClick={() => setDel(true)}>
              <Trash2 className="size-3.5" aria-hidden /> Delete workspace
            </Button>
          }
        />
      </div>
      {del && <DeleteWorkspaceModal twoFactor={twoFactor} onClose={() => setDel(false)} />}
    </Card>
  );
}

function Row({ title, text, action }: { title: string; text: string; action: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p className="text-[13.5px] font-medium text-ink">{title}</p>
        <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted">{text}</p>
      </div>
      <div className="shrink-0">{action}</div>
    </div>
  );
}

function DeleteWorkspaceModal({ twoFactor, onClose }: { twoFactor: boolean; onClose: () => void }) {
  const { workspace } = useSession();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/account/workspace/delete", { body: { confirm_name: name, password, code: code || null } });
      window.location.assign(new URL("/app", window.location.origin).href); // full reload: the session changes
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title={`Delete ${workspace.name}?`} description="Everyone loses access now. The data is permanently erased after 7 days.">
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label={`Type the workspace name (${workspace.name})`}>{(p) => <Input {...p} autoFocus value={name} onChange={(e) => setName(e.target.value)} />}</Field>
        <Field label="Your password">{(p) => <Input {...p} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        {twoFactor && <Field label="Code from your authenticator app">{(p) => <Input {...p} autoComplete="one-time-code" className="font-mono" value={code} onChange={(e) => setCode(e.target.value)} />}</Field>}
        <FormError error={error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Keep workspace
          </Button>
          <Button type="submit" variant="danger" loading={busy} disabled={name.trim() !== workspace.name.trim() || !password}>
            Delete workspace
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ account */
function DeleteAccountCard() {
  const [open, setOpen] = useState(false);
  return (
    <Card title="Delete your account">
      <Row
        title="Close your account"
        text="Signs you out everywhere, removes you from shared workspaces and deletes the workspaces only you own. Everything is erased for good after 7 days."
        action={
          <Button size="sm" variant="secondary" className="text-bad" onClick={() => setOpen(true)}>
            Delete account
          </Button>
        }
      />
      {open && <DeleteAccountModal onClose={() => setOpen(false)} />}
    </Card>
  );
}

function DeleteAccountModal({ onClose }: { onClose: () => void }) {
  const preview = useApi<DeletionPreview>("/account/deletion-preview");
  const [confirm, setConfirm] = useState("");
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const p = preview.data;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api("/account/delete", { body: { confirm, password, code: code || null } });
      window.location.assign(new URL("/?account=deleted", window.location.origin).href);
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };
  return (
    <Modal open onClose={onClose} title="Delete your account?" description="This can't be undone after the 7-day grace period.">
      <form onSubmit={submit} className="flex flex-col gap-4">
        {p && (
          <div className="rounded-[8px] border border-[#f3c9c9] bg-bad-soft px-3 py-2.5 text-[13px] leading-relaxed text-[#a23636]">
            {p.workspaces_deleted.length ? (
              <>
                These workspaces will be deleted, with any paid subscription canceled: <span className="font-medium">{p.workspaces_deleted.map((w) => w.name).join(", ")}</span>.
              </>
            ) : (
              "You don't own any workspaces alone, so no workspace will be deleted."
            )}
            {p.workspaces_left > 0 && ` You'll be removed from ${p.workspaces_left} other workspace${p.workspaces_left === 1 ? "" : "s"}.`} Data is erased for good on {fmtDate(p.purge_on)}.
          </div>
        )}
        <Field label="Type DELETE to confirm">{(f) => <Input {...f} autoFocus value={confirm} onChange={(e) => setConfirm(e.target.value)} />}</Field>
        <Field label="Your password">{(f) => <Input {...f} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
        {p?.two_factor_required && (
          <Field label="Code from your authenticator app">{(f) => <Input {...f} autoComplete="one-time-code" className="font-mono" value={code} onChange={(e) => setCode(e.target.value)} />}</Field>
        )}
        <FormError error={error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Keep my account
          </Button>
          <Button type="submit" variant="danger" loading={busy} disabled={confirm.trim().toUpperCase() !== "DELETE" || !password}>
            Delete account
          </Button>
        </div>
      </form>
    </Modal>
  );
}
