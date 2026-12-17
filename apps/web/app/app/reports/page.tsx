import type { Metadata } from "next";
import { ReportsList } from "@/components/app/ops/reports";

export const metadata: Metadata = { title: "Reports" };

export default function ReportsPage() {
  return <ReportsList />;
}
