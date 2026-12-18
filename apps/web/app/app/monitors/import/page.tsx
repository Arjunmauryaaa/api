"use client";
import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { Lock } from "lucide-react";
import { useSession } from "@/components/app/session";
import { Card, EmptyState, PageHeader, SkeletonBlock } from "@/components/app/ui";
import { ImportFlow } from "@/components/app/import/import-flow";

export default function ImportPage() {
  return (
    <Suspense fallback={<SkeletonBlock className="h-96" />}>
      <ImportView />
    </Suspense>
  );
}

function ImportView() {
  const { can } = useSession();
  const params = useSearchParams();
  if (!can("manage")) {
    return (
      <>
        <PageHeader title="Import APIs" back={{ href: "/app/monitors", label: "Monitors" }} />
        <Card>
          <EmptyState icon={Lock} title="You can't add monitors" description="Only workspace admins and owners can import APIs. Ask an admin to import them, or to change your role." />
        </Card>
      </>
    );
  }
  return (
    <>
      <PageHeader
        title="Import APIs"
        description="Bring what your team already has: a Postman collection, a Swagger link, a spreadsheet or just a list of links. No technical knowledge needed."
        back={{ href: "/app/monitors", label: "Monitors" }}
      />
      <ImportFlow preset={{ clientId: params.get("client_id") ?? undefined, projectId: params.get("project_id") ?? undefined }} />
    </>
  );
}
