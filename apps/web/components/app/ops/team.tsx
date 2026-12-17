"use client";
import Link from "next/link";
import { useState } from "react";
import { AlertTriangle, MailPlus, Users } from "lucide-react";
import { api, ApiError, useApi } from "@/lib/api";
import { cn } from "@/lib/cn";
import { fmtDate } from "@/lib/format";
import type { Role } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Field, Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { StatusBadge, Tag } from "@/components/ui/status";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { Card, ConfirmDialog, EmptyState, ErrorState, FormError, PageHeader, SkeletonRows, TableWrap, Td, Th } from "@/components/app/ui";
import { useClientOptions, useSubscription } from "./hooks";
import { ROLE_INFO } from "./shared";

type Member = { id: string; user_id: string; email: string; full_name: string; role: Role; all_clients: boolean; client_ids: string[]; joined_at: string };
type Invitation = { id: string; email: string; role: Role; expires_at: string; created_at: string; expired: boolean };
type MembersResp = { members: Member[]; invitations: Invitation[] };

const RANK: Record<Role, number> = { viewer: 0, member: 1, admin: 2, owner: 3 };
const ROLES: Role[] = ["owner", "admin", "member", "viewer"];

function grantable(actor: Role): Role[] {
  if (actor === "owner") return ROLES;
  if (actor === "admin") return ["member", "viewer"];
  return [];
}

export function TeamPage() {
  const { user, workspace, can } = useSession();
  const toast = useToast();
  const res = useApi<MembersResp>(`/workspaces/${workspace.id}/members`);
  const sub = useSubscription();
  const clients = useClientOptions();
  const manage = can("members.manage");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [accessFor, setAccessFor] = useState<Member | null>(null);
  const [removing, setRemoving] = useState<Member | null>(null);
  const [revoking, setRevoking] = useState<Invitation | null>(null);
  const [savingRole, setSavingRole] = useState<string | null>(null);

  const actor = workspace.role;
  const canEdit = (m: Member) => manage && m.user_id !== user.id && (actor === "owner" || RANK[m.role] < RANK[actor]);

  const changeRole = async (m: Member, role: Role) => {
    setSavingRole(m.id);
    try {
      await api(`/workspaces/${workspace.id}/members/${m.id}`, { method: "PATCH", body: { role } });
      toast({ kind: "success", title: "Role updated", description: `${m.full_name} is now ${ROLE_INFO[role].label.toLowerCase()}.` });
      res.reload();
    } catch (e) {
      toast({ kind: "error", title: "Couldn't change role", description: e instanceof Error ? e.message : undefined });
    } finally {
      setSavingRole(null);
    }
  };

  const seats = sub.data ? { used: sub.data.usage.team_members, limit: sub.data.limits.team_members } : null;
  const clientName = (id: string) => clients.data?.find((c) => c.id === id)?.name;

  return (
    <div>
      <PageHeader
        title="Team"
        description={
          <>
            People with access to <span className="text-ink">{workspace.name}</span>
            {seats && (
              <span className="font-mono text-[13px] tabular-nums">
                {" "}
                · {seats.used} of {seats.limit} seats used
              </span>
            )}
          </>
        }
        actions={
          <>
            {can("audit.read") && (
              <Link href="/app/settings?tab=audit" className="text-[13px] font-medium text-muted hover:text-ink">
                Audit log
              </Link>
            )}
            {manage && (
              <Button onClick={() => setInviteOpen(true)}>
                <MailPlus className="size-4" aria-hidden /> Invite member
              </Button>
            )}
          </>
        }
      />

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card pad={false} title="Members">
            {res.loading && !res.data ? (
              <SkeletonRows rows={3} cols={5} />
            ) : res.error ? (
              <ErrorState error={res.error} onRetry={res.reload} />
            ) : (
              <TableWrap>
                <thead className="border-b border-line bg-[#fbfbfc]">
                  <tr>
                    <Th>Member</Th>
                    <Th>Role</Th>
                    <Th>Client access</Th>
                    <Th>Joined</Th>
                    <Th className="text-right">
                      <span className="sr-only">Actions</span>
                    </Th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {res.data?.members.map((m) => {
                    const self = m.user_id === user.id;
                    const editable = canEdit(m);
                    const options = grantable(actor).includes(m.role) ? grantable(actor) : [m.role, ...grantable(actor)];
                    return (
                      <tr key={m.id}>
                        <Td className="min-w-[220px]">
                          <div className="flex items-center gap-3">
                            <span className="grid size-8 shrink-0 place-items-center rounded-full bg-[#eef0f4] text-[12px] font-semibold text-muted" aria-hidden>
                              {m.full_name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}
                            </span>
                            <div className="min-w-0">
                              <p className="truncate font-medium text-ink">
                                {m.full_name} {self && <span className="font-normal text-muted">(you)</span>}
                              </p>
                              <p className="truncate text-[12.5px] text-muted">{m.email}</p>
                            </div>
                          </div>
                        </Td>
                        <Td>
                          {editable ? (
                            <Select
                              aria-label={`Role for ${m.full_name}`}
                              value={m.role}
                              disabled={savingRole === m.id}
                              onChange={(e) => changeRole(m, e.target.value as Role)}
                              className="h-8 w-[120px] text-[13px]"
                            >
                              {options.map((r) => (
                                <option key={r} value={r} disabled={!grantable(actor).includes(r)}>
                                  {ROLE_INFO[r].label}
                                </option>
                              ))}
                            </Select>
                          ) : (
                            <Tag className={cn(m.role === "owner" && "text-ink")}>{ROLE_INFO[m.role]?.label ?? m.role}</Tag>
                          )}
                        </Td>
                        <Td className="text-[13px]">
                          {m.role !== "member" && m.role !== "viewer" ? (
                            <span className="text-muted">All clients</span>
                          ) : (
                            <span className="flex flex-wrap items-center gap-2">
                              {m.all_clients ? (
                                <span className="text-ink">All clients</span>
                              ) : (
                                <span className="text-ink" title={m.client_ids.map((id) => clientName(id) ?? id).join(", ")}>
                                  {m.client_ids.length === 0 ? "No clients" : `${m.client_ids.length} client${m.client_ids.length === 1 ? "" : "s"}`}
                                </span>
                              )}
                              {editable && (
                                <button onClick={() => setAccessFor(m)} className="text-[12.5px] font-medium text-accent hover:underline">
                                  Edit
                                </button>
                              )}
                            </span>
                          )}
                        </Td>
                        <Td className="whitespace-nowrap font-mono text-[12.5px] tabular-nums text-muted">{fmtDate(m.joined_at)}</Td>
                        <Td className="text-right">
                          {self ? (
                            <Button variant="ghost" size="sm" onClick={() => setRemoving(m)}>
                              Leave
                            </Button>
                          ) : editable ? (
                            <Button variant="ghost" size="sm" onClick={() => setRemoving(m)}>
                              Remove
                            </Button>
                          ) : null}
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </TableWrap>
            )}
          </Card>

          {manage && (
            <Card pad={false} title="Pending invitations">
              {res.loading && !res.data ? (
                <SkeletonRows rows={2} cols={4} />
              ) : !res.data?.invitations.length ? (
                <EmptyState icon={Users} title="No pending invitations" description="Invite teammates to share incident response and reporting." />
              ) : (
                <TableWrap>
                  <thead className="border-b border-line bg-[#fbfbfc]">
                    <tr>
                      <Th>Email</Th>
                      <Th>Role</Th>
                      <Th>Sent</Th>
                      <Th>Expires</Th>
                      <Th className="text-right">
                        <span className="sr-only">Actions</span>
                      </Th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {res.data.invitations.map((inv) => (
                      <tr key={inv.id}>
                        <Td className="font-medium">{inv.email}</Td>
                        <Td>
                          <Tag>{ROLE_INFO[inv.role]?.label ?? inv.role}</Tag>
                        </Td>
                        <Td className="whitespace-nowrap font-mono text-[12.5px] tabular-nums text-muted">{fmtDate(inv.created_at)}</Td>
                        <Td className="whitespace-nowrap">
                          {inv.expired ? (
                            <StatusBadge status="pending" label="Expired" />
                          ) : (
                            <span className="font-mono text-[12.5px] tabular-nums text-muted">{fmtDate(inv.expires_at)}</span>
                          )}
                        </Td>
                        <Td className="text-right">
                          <Button variant="ghost" size="sm" onClick={() => setRevoking(inv)}>
                            Revoke
                          </Button>
                        </Td>
                      </tr>
                    ))}
                  </tbody>
                </TableWrap>
              )}
            </Card>
          )}
        </div>

        <Card title="Roles" pad={false} className="self-start">
          <dl className="divide-y divide-line">
            {ROLES.map((r) => (
              <div key={r} className="px-4 py-3">
                <dt className="flex items-center gap-2 text-[13.5px] font-medium text-ink">
                  {ROLE_INFO[r].label}
                  {r === actor && <span className="text-[11.5px] font-normal text-muted">your role</span>}
                </dt>
                <dd className="mt-0.5 text-[12.5px] leading-relaxed text-muted">{ROLE_INFO[r].text}</dd>
              </div>
            ))}
          </dl>
        </Card>
      </div>

      <InviteModal open={inviteOpen} onClose={() => setInviteOpen(false)} wsId={workspace.id} actor={actor} onInvited={res.reload} />
      {accessFor && (
        <AccessModal
          member={accessFor}
          wsId={workspace.id}
          clients={clients.data ?? []}
          clientsLoading={clients.loading}
          onClose={() => setAccessFor(null)}
          onSaved={res.reload}
        />
      )}
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={removing?.user_id === user.id ? "Leave workspace?" : "Remove member?"}
        description={
          removing?.user_id === user.id ? (
            <>You&apos;ll lose access to {workspace.name} immediately. An admin can invite you again.</>
          ) : (
            <>
              <span className="font-medium text-ink">{removing?.full_name}</span> ({removing?.email}) will lose access to {workspace.name} immediately.
            </>
          )
        }
        confirmLabel={removing?.user_id === user.id ? "Leave workspace" : "Remove member"}
        danger
        onConfirm={async () => {
          if (!removing) return;
          try {
            await api(`/workspaces/${workspace.id}/members/${removing.id}`, { method: "DELETE" });
            if (removing.user_id === user.id) {
              localStorage.removeItem("pb_workspace");
              // Full reload: the session must re-pick a workspace the user still belongs to.
              // eslint-disable-next-line @next/next/no-location-assign-relative-destination
              window.location.href = "/app/overview";
              return;
            }
            toast({ kind: "success", title: "Member removed" });
            res.reload();
          } catch (e) {
            toast({ kind: "error", title: "Couldn't remove", description: e instanceof Error ? e.message : undefined });
          }
        }}
      />
      <ConfirmDialog
        open={!!revoking}
        onClose={() => setRevoking(null)}
        title="Revoke invitation?"
        description={
          <>
            The invitation link sent to <span className="font-medium text-ink">{revoking?.email}</span> will stop working.
          </>
        }
        confirmLabel="Revoke"
        danger
        onConfirm={async () => {
          if (!revoking) return;
          try {
            await api(`/workspaces/${workspace.id}/invitations/${revoking.id}`, { method: "DELETE" });
            toast({ kind: "success", title: "Invitation revoked" });
            res.reload();
          } catch (e) {
            toast({ kind: "error", title: "Couldn't revoke", description: e instanceof Error ? e.message : undefined });
          }
        }}
      />
    </div>
  );
}

function InviteModal({ open, onClose, wsId, actor, onInvited }: { open: boolean; onClose: () => void; wsId: string; actor: Role; onInvited: () => void }) {
  const toast = useToast();
  const roles = grantable(actor).filter((r) => r !== "owner");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("member");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [fieldErr, setFieldErr] = useState<string | undefined>();
  const [sent, setSent] = useState<{ email: string; dev_invite_link?: string } | null>(null);

  const close = () => {
    setEmail("");
    setSent(null);
    setError(null);
    setFieldErr(undefined);
    onClose();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) {
      setFieldErr("Enter a valid email address.");
      return;
    }
    setBusy(true);
    setError(null);
    setFieldErr(undefined);
    try {
      const r = await api<{ email: string; dev_invite_link?: string }>(`/workspaces/${wsId}/invitations`, { body: { email: email.trim(), role } });
      toast({ kind: "success", title: r.message ?? "Invitation sent" });
      setSent(r.data);
      onInvited();
    } catch (err) {
      if (err instanceof ApiError && (err.fieldErrors.email || err.code === "ALREADY_MEMBER")) setFieldErr(err.fieldErrors.email ?? err.message);
      else setError(err);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={sent ? "Invitation sent" : "Invite a teammate"}
      description={sent ? undefined : "They'll get an email with a link that expires in 7 days."}
      footer={
        sent ? (
          <>
            <Button variant="secondary" onClick={() => { setSent(null); setEmail(""); }}>
              Invite another
            </Button>
            <Button onClick={close}>Done</Button>
          </>
        ) : (
          <>
            <Button variant="secondary" onClick={close} disabled={busy}>
              Cancel
            </Button>
            <Button type="submit" form="invite-form" loading={busy}>
              Send invitation
            </Button>
          </>
        )
      }
    >
      {sent ? (
        <div className="grid gap-3 text-[13.5px]">
          <p className="text-muted">
            We emailed an invitation to <span className="font-medium text-ink">{sent.email}</span>.
          </p>
          {sent.dev_invite_link && (
            <div className="rounded-[8px] border border-dashed border-line-strong bg-bg px-3 py-2.5">
              <p className="flex items-center gap-1.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-muted">
                <AlertTriangle className="size-3.5" aria-hidden /> Development only
              </p>
              <p className="mt-1 text-[12.5px] text-muted">Email isn&apos;t delivered locally. Share this link directly for testing:</p>
              <div className="mt-2 flex items-center gap-2">
                <Input readOnly value={sent.dev_invite_link} className="font-mono text-[12px]" aria-label="Invite link" onFocus={(e) => e.currentTarget.select()} />
                <CopyButton value={sent.dev_invite_link} />
              </div>
            </div>
          )}
        </div>
      ) : (
        <form id="invite-form" onSubmit={submit} noValidate className="grid gap-4">
          <Field label="Email" error={fieldErr} required>
            {(p) => <Input {...p} type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@agency.com" />}
          </Field>
          <fieldset>
            <legend className="text-[13px] font-medium text-ink">Role</legend>
            <div className="mt-1.5 grid gap-2">
              {roles.map((r) => (
                <label
                  key={r}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-[8px] border px-3 py-2.5 transition-colors",
                    role === r ? "border-accent bg-accent-soft" : "border-line hover:border-line-strong",
                  )}
                >
                  <input type="radio" name="role" value={r} checked={role === r} onChange={() => setRole(r)} className="mt-1 accent-[#3859d6]" />
                  <span>
                    <span className="block text-[13.5px] font-medium text-ink">{ROLE_INFO[r].label}</span>
                    <span className="block text-[12.5px] leading-relaxed text-muted">{ROLE_INFO[r].text}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <FormError error={error} />
        </form>
      )}
    </Modal>
  );
}

function AccessModal({
  member,
  wsId,
  clients,
  clientsLoading,
  onClose,
  onSaved,
}: {
  member: Member;
  wsId: string;
  clients: { id: string; name: string }[];
  clientsLoading: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const toast = useToast();
  const [all, setAll] = useState(member.all_clients);
  const [selected, setSelected] = useState<Set<string>>(new Set(member.client_ids));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      await api(`/workspaces/${wsId}/members/${member.id}`, { method: "PATCH", body: { all_clients: all, client_ids: all ? [] : Array.from(selected) } });
      toast({ kind: "success", title: "Client access updated" });
      onSaved();
      onClose();
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={`Client access for ${member.full_name}`}
      description="Members and viewers only see the clients you allow: their projects, monitors, incidents and reports."
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button onClick={save} loading={busy} disabled={!all && selected.size === 0}>
            Save access
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <div role="radiogroup" aria-label="Access scope" className="grid gap-2">
          {[
            { v: true, l: "All clients", d: "Including clients added later." },
            { v: false, l: "Selected clients only", d: "Choose below." },
          ].map((o) => (
            <label key={String(o.v)} className={cn("flex cursor-pointer items-start gap-3 rounded-[8px] border px-3 py-2.5", all === o.v ? "border-accent bg-accent-soft" : "border-line")}>
              <input type="radio" name="scope" checked={all === o.v} onChange={() => setAll(o.v)} className="mt-1 accent-[#3859d6]" />
              <span>
                <span className="block text-[13.5px] font-medium text-ink">{o.l}</span>
                <span className="block text-[12.5px] text-muted">{o.d}</span>
              </span>
            </label>
          ))}
        </div>
        {!all && (
          <fieldset className="rounded-[8px] border border-line">
            <legend className="sr-only">Clients</legend>
            {clientsLoading ? (
              <SkeletonRows rows={3} cols={1} />
            ) : clients.length === 0 ? (
              <p className="px-3 py-4 text-[13px] text-muted">No clients yet.</p>
            ) : (
              <div className="max-h-64 divide-y divide-line overflow-y-auto">
                {clients.map((c) => (
                  <label key={c.id} className="flex cursor-pointer items-center gap-3 px-3 py-2 text-[13.5px] row-hover">
                    <input
                      type="checkbox"
                      className="accent-[#3859d6]"
                      checked={selected.has(c.id)}
                      onChange={(e) => {
                        const next = new Set(selected);
                        if (e.target.checked) next.add(c.id);
                        else next.delete(c.id);
                        setSelected(next);
                      }}
                    />
                    {c.name}
                  </label>
                ))}
              </div>
            )}
          </fieldset>
        )}
        {!all && <p className="text-[12.5px] text-muted">{selected.size} selected</p>}
        <FormError error={error} />
      </div>
    </Modal>
  );
}
