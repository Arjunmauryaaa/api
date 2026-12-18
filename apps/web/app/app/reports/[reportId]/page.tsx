import type { Metadata } from "next";
import { ReportDetail } from "@/components/app/ops/report-detail";
import { ByViewMode } from "@/components/app/view-mode";
import { SimpleReportDetail } from "@/components/app/simple/reports";

export const metadata: Metadata = { title: "Report" };

export default function ReportPage() {
  return <ByViewMode simple={<SimpleReportDetail />} detailed={<ReportDetail />} />;
}
