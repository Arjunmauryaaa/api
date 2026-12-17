"use client";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { AlertTriangle, Download, Link2, RefreshCw, Trash2 } from "lucide-react";
import { api, ApiError, download, useApi } from "@/lib/api";
import { fmtDate, fmtDateTime } from "@/lib/format";
import type { Report } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { Field, Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { StatusBadge } from "@/components/ui/status";
import { useToast } from "@/components/ui/toast";
import { useSession } from "@/components/app/session";
import { Card, ConfirmDialog, EmptyState, ErrorState, FormError, PageHeader, SkeletonBlock, TableWrap, Td, Th } from "@/components/app/ui";
import { ReportStatusBadge } from "./reports";
import { ReportView } from "./report-view";
import { REPORT_KINDS } from "./shared";

export function pdfName(r: { title: string; period_end?: string }) {
  const safe = r.title.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "report";
  return `${safe}${r.period_end ? `-${r.period_end.slice(0, 10)}` : ""}.pdf`;
}

export function ReportDetail() {
  const { reportId } = useParams<{ reportId: string }>();
  const router = useRouter();
  const toast = useToast();
  const { can } = useSession();
  const res = useApi<Report>(`/reports/${reportId}`);
  const [busy, setBusy] = useState<"pdf" | "regen" | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [revoke, setRevoke] = useState<string | null>(null);

  if (res.loading && !res.data) {
    return (
      <div aria-busy>
        <SkeletonBlock className="mb-3 h-4 w-24" />
        <SkeletonBlock className="mb-8 h-8 w-96 max-w-full" />
        <SkeletonBlock className="h-[520px]" />
      </div>
    );
  }
  if (res.error || !res.data) {
    return (
      <div>
        <PageHeader title="Report" back={{ href: "/app/reports", label: "Reports" }} />
        <Card>
          {res.error instanceof ApiError && res.error.status === 404 ? (
            <EmptyState title="Report not found" description="It may have been deleted." />
          ) : (
            <ErrorState error={res.error} onRetry={res.reload} />
          )}
        </Card>
      </div>
    );
  }

  const r = res.data;
  const manage = can("manage");
  const ready = r.status === "ready" && !!r.data && !("error" in (r.data as object));

  const pdf = async () => {
    setBusy("pdf");
    try {
      await download(`/reports/${r.id}/pdf`, pdfName(r));
    } catch (e) {
      toast({ kind: "error", title: "Download failed", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(null);
    }
  };
  const regenerate = async () => {
    setBusy("regen");
    try {
      const out = await api<Report>(`/reports/${r.id}/generate`, { method: "POST" });
      res.setData(out.data);
      toast({ kind: "success", title: "Report regenerated", description: "The snapshot now reflects the latest data." });
    } catch (e) {
      toast({ kind: "error", title: "Couldn't regenerate", description: e instanceof Error ? e.message : undefined });
    } finally {
      setBusy(null);
    }
  };

  const shares = r.shares ?? [];

  return (
    <div>
      <PageHeader
        back={{ href: "/app/reports", label: "Reports" }}
        eyebrow={<ReportStatusBadge status={r.status} />}
        title={r.title}
        description={
          <span>
            {REPORT_KINDS[r.kind] ?? r.kind} · {r.client_name ?? "All clients"}
            {r.project_name ? ` · ${r.project_name}` : ""} ·{" "}
            <span className="font-mono text-[13px] tabular-nums">
              {fmtDate(r.period_start)} – {fmtDate(r.period_end)}
            </span>
          </span>
        }
        actions={
          <>
            {manage && (
              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(true)} aria-label="Delete report">
                <Trash2 className="size-3.5" aria-hidden /> Delete
              </Button>
            )}
            {manage && (
              <Button variant="secondary" size="sm" onClick={regenerate} loading={busy === "regen"}>
                <RefreshCw className="size-3.5" aria-hidden /> Regenerate
              </Button>
            )}
            {manage && ready && (
              <Button variant="secondary" size="sm" onClick={() => setShareOpen(true)}>
                <Link2 className="size-3.5" aria-hidden /> Share
              </Button>
            )}
            <Button size="sm" onClick={pdf} loading={busy === "pdf"} disabled={!ready}>
              <Download className="size-3.5" aria-hidden /> Download PDF
            </Button>
          </>
        }
      />

      {ready && r.data ? (
        <ReportView data={r.data} />
      ) : (
        <Card>
          <EmptyState
            icon={AlertTriangle}
            title={r.status === "failed" ? "This report failed to generate" : "This report hasn't been generated yet"}
            description={manage ? "Regenerate it to build a fresh snapshot." : "Ask an admin to regenerate it."}
            action={
              manage ? (
                <Button size="sm" onClick={regenerate} loading={busy === "regen"}>
                  Regenerate
                </Button>
              ) : undefined
            }
          />
        </Card>
      )}

      {manage && (
        <Card
          className="mt-6"
          pad={false}
          title="Share links"
          action={
            ready ? (
              <Button variant="secondary" size="sm" onClick={() => setShareOpen(true)}>
                New link
              </Button>
            ) : undefined
          }
        >
          {shares.length === 0 ? (
            <p className="px-4 py-6 text-[13px] text-muted">
              No share links. A link lets your client open this report in the browser without an account.
            </p>
          ) : (
            <TableWrap>
              <thead className="border-b border-line bg-[#fbfbfc]">
                <tr>
                  <Th>Link</Th>
                  <Th>Created</Th>
                  <Th>Expires</Th>
                  <Th className="text-right">Views</Th>
                  <Th>Status</Th>
                  <Th className="text-right">
                    <span className="sr-only">Actions</span>
                  </Th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {shares.map((s) => (
                  <tr key={s.id}>
                    <Td className="font-mono text-[12.5px] text-muted">/r/{s.token_prefix}…</Td>
                    <Td className="whitespace-nowrap font-mono text-[12.5px] tabular-nums text-muted">{fmtDateTime(s.created_at)}</Td>
                    <Td className="whitespace-nowrap font-mono text-[12.5px] tabular-nums text-muted">{s.expires_at ? fmtDateTime(s.expires_at) : "Never"}</Td>
                    <Td className="text-right font-mono text-[12.5px] tabular-nums">{s.view_count}</Td>
                    <Td>
                      {s.active ? (
                        <StatusBadge status="operational" label="Active" />
                      ) : s.revoked_at ? (
                        <StatusBadge status="paused" label="Revoked" />
                      ) : (
                        <StatusBadge status="pending" label="Expired" />
                      )}
                    </Td>
                    <Td className="text-right">
                      {s.active && (
                        <Button variant="ghost" size="sm" onClick={() => setRevoke(s.id)}>
                          Revoke
                        </Button>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          )}
        </Card>
      )}

      <ConfirmDialog
        open={confirmDelete}
        onClose={() => setConfirmDelete(false)}
        title="Delete report?"
        description={
          <>
            <span className="font-medium text-ink">{r.title}</span> and all of its share links will be removed. Clients with a link will no longer be able to open it.
          </>
        }
        confirmLabel="Delete report"
        danger
        onConfirm={async () => {
          try {
            await api(`/reports/${r.id}`, { method: "DELETE" });
            toast({ kind: "success", title: "Report deleted" });
            router.push("/app/reports");
          } catch (e) {
            toast({ kind: "error", title: "Couldn't delete", description: e instanceof Error ? e.message : undefined });
          }
        }}
      />
      <ConfirmDialog
        open={!!revoke}
        onClose={() => setRevoke(null)}
        title="Revoke share link?"
        description="Anyone using this link will see an 'invalid link' page. This can't be undone; you can create a new link at any time."
        confirmLabel="Revoke link"
        danger
        onConfirm={async () => {
          try {
            await api(`/report-shares/${revoke}`, { method: "DELETE" });
            toast({ kind: "success", title: "Share link revoked" });
            res.reload();
          } catch (e) {
            toast({ kind: "error", title: "Couldn't revoke", description: e instanceof Error ? e.message : undefined });
          }
        }}
      />
      <ShareModal open={shareOpen} reportId={r.id} onClose={() => setShareOpen(false)} onCreated={res.reload} />
    </div>
  );
}

function ShareModal({ open, reportId, onClose, onCreated }: { open: boolean; reportId: string; onClose: () => void; onCreated: () => void }) {
  const toast = useToast();
  const [expiry, setExpiry] = useState("30");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [created, setCreated] = useState<{ url: string; expires_at: string | null } | null>(null);

  const close = () => {
    setCreated(null);
    setError(null);
    onClose();
  };

  const create = async () => {
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ id: string; url: string; expires_at: string | null }>(`/reports/${reportId}/share`, {
        body: { expires_in_days: expiry === "never" ? null : Number(expiry) },
      });
      setCreated(r.data);
      onCreated();
      toast({ kind: "success", title: "Share link created" });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      title={created ? "Copy your share link" : "Create a share link"}
      description={created ? undefined : "Anyone with the link can view this report and download its PDF. No sign-in required."}
      footer={
        created ? (
          <Button onClick={close}>Done</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={close} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={create} loading={busy}>
              Create link
            </Button>
          </>
        )
      }
    >
      {created ? (
        <div className="grid gap-3">
          <div className="flex items-start gap-2.5 rounded-[8px] border border-[#f0d9b5] bg-warn-soft px-3 py-2.5 text-[13px] text-[#8a5410]" role="alert">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
            <p>
              <span className="font-medium">Copy it now.</span> For security we only store a fingerprint of this link, so it can&apos;t be shown again.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Input readOnly value={created.url} className="font-mono text-[12.5px]" aria-label="Share link" onFocus={(e) => e.currentTarget.select()} />
            <CopyButton value={created.url} />
          </div>
          <p className="text-[12.5px] text-muted">{created.expires_at ? `Expires ${fmtDateTime(created.expires_at, { year: "numeric" })}.` : "This link never expires. Revoke it when it's no longer needed."}</p>
        </div>
      ) : (
        <div className="grid gap-4">
          <Field label="Link expires">
            {(p) => (
              <Select {...p} value={expiry} onChange={(e) => setExpiry(e.target.value)}>
                <option value="7">In 7 days</option>
                <option value="30">In 30 days</option>
                <option value="90">In 90 days</option>
                <option value="never">Never</option>
              </Select>
            )}
          </Field>
          <FormError error={error} />
        </div>
      )}
    </Modal>
  );
}
