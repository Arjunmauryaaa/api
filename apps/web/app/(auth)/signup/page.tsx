import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCard, AuthLoading } from "@/components/app/ops/auth-ui";
import { SignupForm } from "@/components/app/ops/auth-forms";

export const metadata: Metadata = { title: "Create your account" };

export default function Page() {
  return (
    <Suspense
      fallback={
        <AuthCard title="Create your account">
          <AuthLoading label="Loading…" />
        </AuthCard>
      }
    >
      <SignupForm />
    </Suspense>
  );
}
