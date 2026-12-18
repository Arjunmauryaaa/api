"use client";
import { useParams } from "next/navigation";
import { useApi } from "@/lib/api";
import type { Client } from "@/lib/types";
import { PageHeader } from "@/components/app/ui";
import { StatusPageSettingsPanel } from "@/components/agency/status-page-settings";

/** Client status page settings (reachable from the client page in both Simple and Detailed modes). */
export default function ClientStatusPageRoute() {
  const { clientId } = useParams<{ clientId: string }>();
  const client = useApi<Client>(`/clients/${clientId}`);
  return (
    <div className="max-w-4xl">
      <PageHeader
        back={{ href: `/app/clients/${clientId}`, label: client.data?.name ?? "Client" }}
        title="Status page"
        description="A public page that tells your client's customers whether everything is working."
      />
      <StatusPageSettingsPanel clientId={clientId} />
    </div>
  );
}
