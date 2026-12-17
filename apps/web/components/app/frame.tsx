"use client";
import { usePathname } from "next/navigation";
import { SessionProvider } from "./session";
import { AppShell } from "./shell";

export function AppFrame({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const bare = pathname.startsWith("/app/onboarding") || pathname.startsWith("/app/billing/checkout");
  return <SessionProvider>{bare ? children : <AppShell>{children}</AppShell>}</SessionProvider>;
}
