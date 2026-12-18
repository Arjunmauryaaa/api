"use client";
import { Suspense } from "react";
import { SkeletonBlock } from "@/components/app/ui";
import { CredentialsPage } from "@/components/app/import/credentials-page";

export default function Page() {
  return (
    <Suspense fallback={<SkeletonBlock className="h-96" />}>
      <CredentialsPage />
    </Suspense>
  );
}
