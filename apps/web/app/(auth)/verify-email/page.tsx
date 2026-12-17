import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCard, AuthLoading } from "@/components/app/ops/auth-ui";
import { VerifyEmail } from "@/components/app/ops/verify-email";

export const metadata: Metadata = { title: "Verify your email" };

export default function Page() {
  return (
    <Suspense
      fallback={
        <AuthCard title="Verify your email">
          <AuthLoading label="Loading…" />
        </AuthCard>
      }
    >
      <VerifyEmail />
    </Suspense>
  );
}
