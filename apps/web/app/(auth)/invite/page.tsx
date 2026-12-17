import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCard, AuthLoading } from "@/components/app/ops/auth-ui";
import { InviteView } from "@/components/app/ops/invite";

export const metadata: Metadata = { title: "Workspace invitation" };

export default function Page() {
  return (
    <Suspense
      fallback={
        <AuthCard title="Workspace invitation">
          <AuthLoading label="Loading…" />
        </AuthCard>
      }
    >
      <InviteView />
    </Suspense>
  );
}
