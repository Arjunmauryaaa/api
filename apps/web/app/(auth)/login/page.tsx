import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthCard, AuthLoading } from "@/components/app/ops/auth-ui";
import { LoginForm } from "@/components/app/ops/auth-forms";

export const metadata: Metadata = { title: "Sign in" };

export default function Page() {
  return (
    <Suspense
      fallback={
        <AuthCard title="Sign in">
          <AuthLoading label="Loading…" />
        </AuthCard>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
