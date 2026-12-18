"use client";
import { useState } from "react";
import { KeyRound, Plus } from "lucide-react";
import { api, useApi } from "@/lib/api";
import { fmtDateTime, timeAgo } from "@/lib/format";
import type { ApiKey } from "@/lib/reliability";
import type { Project } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Field, Input, Select } from "@/components/ui/field";
import { useToast } from "@/components/ui/toast";
import { Card, ConfirmDialog, EmptyState, ErrorState, FormError, SkeletonRows, TableWrap, Td, Th } from "@/components/app/ui";

/** Settings → API keys: workspace keys for CI (scope checks:run). The full key is shown once. */
export function ApiKeysSettings() {
  const toast = useToast();
  const keys = useApi<ApiKey[]>("/api-keys");
  const projects = useApi<Project[]>("/projects", { page_size: 200 });
  const [name, setName] = useState("GitHub Actions");
  const [projectId, setProjectId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [created, setCreated] = useState<ApiKey | null>(null);
  const [revoking, setRevoking] = useState<ApiKey | null>(null);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api<ApiKey>("/api-keys", { method: "POST", body: { name: name.trim(), scopes: ["checks:run"], project_id: projectId || null } });
      setCreated(r.data);
      keys.reload();
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function revoke() {
    if (!revoking) return;
    const r = await api(`/api-keys/${revoking.id}`, { method: "DELETE" });
    toast({ kind: "success", title: "API key revoked", description: r.message });
    keys.reload();
  }

  return (
    <div className="flex flex-col gap-5">
      <Card title="Create an API key">
        <p className="mb-4 text-[13.5px] text-muted">
          API keys let your CI pipeline run this workspace&apos;s checks against a staging or preview deploy, and fail the build when something breaks. Keys can only run checks (scope <code className="font-mono text-[12.5px]">checks:run</code>); they can&apos;t read or change anything else. See <code className="font-mono text-[12.5px]">docs/ci.md</code> for the GitHub Action.
        </p>
        <form onSubmit={create} className="grid gap-3 sm:grid-cols-[1fr_1fr_auto] sm:items-end">
          <Field label="Name" required>
            {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} required />}
          </Field>
          <Field label="Limit to a project" hint="Optional. A limited key can only run that project.">
            {(p) => (
              <Select {...p} value={projectId} onChange={(e) => setProjectId(e.target.value)}>
                <option value="">Any project</option>
                {(projects.data ?? []).map((pr) => (
                  <option key={pr.id} value={pr.id}>
                    {pr.client_name ? `${pr.client_name} / ` : ""}
                    {pr.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Button type="submit" loading={busy} disabled={!name.trim()}>
            {!busy && <Plus className="size-4" />} Create key
          </Button>
        </form>
        {error != null && (
          <div className="mt-3">
            <FormError error={error} />
          </div>
        )}
        {created?.key && (
          <div role="status" className="mt-4 rounded-[10px] border border-[#f1dcb6] bg-warn-soft p-4">
            <p className="text-[13.5px] font-semibold text-ink">Copy your new key now. It won&apos;t be shown again.</p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className="min-w-0 flex-1 break-all rounded-[8px] border border-line bg-surface px-3 py-2 font-mono text-[12.5px] text-ink" data-testid="new-api-key">
                {created.key}
              </code>
              <CopyButton value={created.key} label="Copy key" />
            </div>
            <p className="mt-2 text-[12.5px] text-muted">
              Save it as a CI secret named <code className="font-mono">PULSEBOARD_API_KEY</code>. We only store a hash of it.
            </p>
            <Button variant="ghost" size="sm" className="mt-2" onClick={() => setCreated(null)}>
              I&apos;ve saved it
            </Button>
          </div>
        )}
      </Card>

      <Card pad={false} title="API keys">
        {keys.loading && !keys.data ? (
          <SkeletonRows rows={3} cols={5} />
        ) : keys.error ? (
          <ErrorState error={keys.error} onRetry={keys.reload} />
        ) : !keys.data?.length ? (
          <EmptyState icon={KeyRound} title="No API keys yet" description="Create one above to run your checks from CI." />
        ) : (
          <TableWrap>
            <thead className="border-b border-line bg-[#fbfbfc]">
              <tr>
                <Th>Name</Th>
                <Th>Key</Th>
                <Th>Can</Th>
                <Th>Last used</Th>
                <Th>Created</Th>
                <Th />
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {keys.data.map((k) => (
                <tr key={k.id} className={k.active ? "" : "opacity-60"}>
                  <Td>
                    {k.name}
                    {k.project_name && <span className="block text-[12px] text-muted">Only {k.project_name}</span>}
                  </Td>
                  <Td className="whitespace-nowrap font-mono text-[12.5px]">{k.prefix}…</Td>
                  <Td className="text-muted">Run checks</Td>
                  <Td className="whitespace-nowrap text-muted">{k.last_used_at ? timeAgo(k.last_used_at) : "Never"}</Td>
                  <Td className="whitespace-nowrap text-muted">{fmtDateTime(k.created_at)}</Td>
                  <Td className="text-right">
                    {k.active ? (
                      <Button variant="ghost" size="sm" className="text-bad hover:bg-bad-soft hover:text-bad" onClick={() => setRevoking(k)}>
                        Revoke
                      </Button>
                    ) : (
                      <span className="text-[12px] text-muted">Revoked</span>
                    )}
                  </Td>
                </tr>
              ))}
            </tbody>
          </TableWrap>
        )}
      </Card>

      <ConfirmDialog
        open={revoking != null}
        onClose={() => setRevoking(null)}
        onConfirm={revoke}
        danger
        title={`Revoke ${revoking?.name ?? "this key"}?`}
        confirmLabel="Revoke key"
        description="Anything using this key (like a CI pipeline) stops working right away. This can't be undone."
      />
    </div>
  );
}
