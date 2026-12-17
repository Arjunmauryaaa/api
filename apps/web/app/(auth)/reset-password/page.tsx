import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCard, AuthLoading } from "@/components/app/ops/auth-ui";
import { ResetPasswordForm } from "@/components/app/ops/auth-forms";

export const metadata: Metadata = { title: "Choose a new password" };

export default function Page() {
  return (
    <Suspense
      fallback={
        <AuthCard title="Choose a new password">
          <AuthLoading label="Loading…" />
        </AuthCard>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
