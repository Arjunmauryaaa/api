import type { Metadata } from "next";
import { ReportDetail } from "@/components/app/ops/report-detail";

export const metadata: Metadata = { title: "Report" };

export default function ReportPage() {
  return <ReportDetail />;
}
