import type { Metadata } from "next";
import { Suspense } from "react";
import { SettingsPage } from "@/components/app/ops/settings";

export const metadata: Metadata = { title: "Settings" };

export default function Page() {
  return (
    <Suspense fallback={null}>
      <SettingsPage />
    </Suspense>
  );
}
