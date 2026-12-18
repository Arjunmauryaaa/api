import type { Metadata } from "next";
import { Suspense } from "react";
import { SkeletonRows } from "@/components/app/ui";
import { IncidentsList } from "@/components/app/ops/incidents";
import { ByViewMode } from "@/components/app/view-mode";
import { SimpleProblems } from "@/components/app/simple/problems";

export const metadata: Metadata = { title: "Incidents" };

export default function IncidentsPage() {
  return (
    <ByViewMode
      simple={<SimpleProblems />}
      detailed={
        <Suspense fallback={<SkeletonRows rows={6} cols={5} />}>
          <IncidentsList />
        </Suspense>
      }
    />
  );
}
