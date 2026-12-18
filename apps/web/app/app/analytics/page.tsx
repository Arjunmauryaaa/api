import type { Metadata } from "next";
import { PortfolioAnalyticsView } from "@/components/app/analytics/portfolio";

export const metadata: Metadata = { title: "Analytics" };

export default function AnalyticsPage() {
  return <PortfolioAnalyticsView />;
}
