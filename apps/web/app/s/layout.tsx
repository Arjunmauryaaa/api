import type { Metadata } from "next";

export const metadata: Metadata = {
  referrer: "no-referrer",
};

/** Public, white-label client status pages: no Pulseboard site chrome. */
export default function StatusLayout({ children }: { children: React.ReactNode }) {
  return <div className="flex min-h-screen flex-col bg-bg">{children}</div>;
}
