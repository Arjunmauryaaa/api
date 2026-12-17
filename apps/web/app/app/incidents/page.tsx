import type { Metadata } from "next";
import { Suspense } from "react";
import { SkeletonRows } from "@/components/app/ui";
import { IncidentsList } from "@/components/app/ops/incidents";

export const metadata: Metadata = { title: "Incidents" };

export default function IncidentsPage() {
  return (
    <Suspense fallback={<SkeletonRows rows={6} cols={5} />}>
      <IncidentsList />
    </Suspense>
  );
}
