"use client";
import { ByViewMode } from "@/components/app/view-mode";
import { SimpleAddApi } from "@/components/app/simple/add-api";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Lock } from "lucide-react";
import { useApi } from "@/lib/api";
import type { Project } from "@/lib/types";
import { useSession } from "@/components/app/session";
import { Card, EmptyState, PageHeader, SkeletonBlock } from "@/components/app/ui";
import { defaultConfig } from "@/components/app/monitoring/monitor-form";
import { MonitorWizard } from "@/components/app/monitoring/wizard";

function DetailedNewMonitorPage() {
  return (
    <Suspense fallback={<WizardSkeleton />}>
      <NewMonitor />
    </Suspense>
  );
}

function NewMonitor() {
  const { can } = useSession();
  const params = useSearchParams();
  const projectId = params.get("project_id") ?? "";
  const clientId = params.get("client_id") ?? "";
  const project = useApi<Project>(projectId ? `/projects/${projectId}` : null);

  if (!can("manage")) {
    return (
      <>
        <PageHeader title="Add monitor" back={{ href: "/app/monitors", label: "Monitors" }} />
        <Card>
          <EmptyState icon={Lock} title="You can't create monitors" description="Only workspace admins and owners can add monitors. Ask an admin to add it, or to change your role." />
        </Card>
      </>
    );
  }
  if (projectId && project.loading && !project.data) return <WizardSkeleton />;

  const p = project.data;
  const initial = p ? defaultConfig(p.id, p.client_id) : defaultConfig("", clientId);
  return (
    <>
      <PageHeader
        title="Add monitor"
        description={p ? `For ${p.client_name ?? "client"} / ${p.name}` : "Check an endpoint on a schedule and validate what it returns."}
        back={p ? { href: `/app/projects/${p.id}`, label: p.name } : { href: "/app/monitors", label: "Monitors" }}
      />
      {project.error && (
        <p role="alert" className="mb-4 rounded-[8px] border border-line bg-warn-soft px-3 py-2 text-[13px] text-ink">
          The pre-selected project couldn&apos;t be loaded ({project.error.message}). Choose a client and project below.
        </p>
      )}
      <MonitorWizard key={p?.id ?? clientId ?? "new"} initial={initial} />
    </>
  );
}

function WizardSkeleton() {
  return (
    <div aria-busy aria-label="Loading">
      <SkeletonBlock className="mb-2 h-7 w-48" />
      <SkeletonBlock className="mb-6 h-4 w-72" />
      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <SkeletonBlock className="h-64" />
        <SkeletonBlock className="h-96" />
      </div>
    </div>
  );
}

/** Simple mode (plain-English) by default; the full technical page in Detailed mode. */
export default function NewMonitorPage() {
  return <ByViewMode simple={<SimpleAddApi />} detailed={<DetailedNewMonitorPage />} />;
}
