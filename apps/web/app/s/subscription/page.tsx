import type { Metadata } from "next";
import { Suspense } from "react";
import { SubscriptionAction } from "@/components/agency/status-page-client";

export const metadata: Metadata = {
  title: { absolute: "Status updates" },
  robots: { index: false, follow: false },
};

export default function SubscriptionPage() {
  return (
    <Suspense fallback={null}>
      <SubscriptionAction />
    </Suspense>
  );
}
