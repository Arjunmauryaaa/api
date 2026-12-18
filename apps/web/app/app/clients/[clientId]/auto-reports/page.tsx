"use client";
import { useParams } from "next/navigation";
import { useApi } from "@/lib/api";
import type { Client } from "@/lib/types";
import { PageHeader } from "@/components/app/ui";
import { ReportScheduleSettings } from "@/components/agency/report-schedule-settings";

/** Automatic, branded reliability reports for one client. */
export default function ClientAutoReportsRoute() {
  const { clientId } = useParams<{ clientId: string }>();
  const client = useApi<Client>(`/clients/${clientId}`);
  return (
    <div className="max-w-4xl">
      <PageHeader
        back={{ href: `/app/clients/${clientId}`, label: client.data?.name ?? "Client" }}
        title="Automatic reports"
        description="A short reliability report emailed to your client every week or month."
      />
      <ReportScheduleSettings clientId={clientId} />
    </div>
  );
}
