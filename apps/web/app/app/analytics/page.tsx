import type { Metadata } from "next";
import { PortfolioAnalyticsView } from "@/components/app/analytics/portfolio";
import { ByViewMode } from "@/components/app/view-mode";
import { SimpleAnalytics } from "@/components/app/simple/analytics";

export const metadata: Metadata = { title: "Analytics" };

/** Simple mode (three plain questions) by default; the full command center in Detailed mode. */
export default function AnalyticsPage() {
  return <ByViewMode simple={<SimpleAnalytics />} detailed={<PortfolioAnalyticsView />} />;
}
