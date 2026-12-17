import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCard, AuthLoading } from "@/components/app/ops/auth-ui";
import { ForgotPasswordForm } from "@/components/app/ops/auth-forms";

export const metadata: Metadata = { title: "Reset your password" };

export default function Page() {
  return (
    <Suspense
      fallback={
        <AuthCard title="Reset your password">
          <AuthLoading label="Loading…" />
        </AuthCard>
      }
    >
      <ForgotPasswordForm />
    </Suspense>
  );
}
