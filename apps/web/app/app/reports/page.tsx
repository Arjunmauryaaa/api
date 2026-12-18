import type { Metadata } from "next";
import { ReportsList } from "@/components/app/ops/reports";
import { ByViewMode } from "@/components/app/view-mode";
import { SimpleReports } from "@/components/app/simple/reports";

export const metadata: Metadata = { title: "Reports" };

/** Simple mode (make a report in one step) by default; the full list with filters in Detailed mode. */
export default function ReportsPage() {
  return <ByViewMode simple={<SimpleReports />} detailed={<ReportsList />} />;
}
