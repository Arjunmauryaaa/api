import type { Metadata } from "next";
import Link from "next/link";
import { Logo } from "@/components/app/shell";
import { AuthMobileBand, AuthShowcase } from "@/components/motion/auth-showcase";
import { SITE } from "@/lib/site";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen bg-bg lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <div className="relative flex min-h-screen flex-col">
        <div aria-hidden className="app-backdrop pointer-events-none absolute inset-0" />
        <header className="relative flex px-6 pb-2 pt-8 sm:px-10 sm:pt-10">
          <Link href="/" aria-label={`${SITE.name} home`} className="rounded-[8px]">
            <Logo />
          </Link>
        </header>
        <main className="relative flex flex-1 items-center justify-center px-4 py-8 sm:px-6">
          <div className="w-full max-w-[408px]">
            <div className="mb-5">
              <AuthMobileBand />
            </div>
            {children}
          </div>
        </main>
        <footer className="relative flex flex-wrap items-center justify-center gap-x-4 gap-y-1 px-6 pb-8 text-[12px] text-muted">
          <span>© {SITE.name}</span>
          <Link href="/privacy" className="hover:text-ink">
            Privacy
          </Link>
          <Link href="/terms" className="hover:text-ink">
            Terms
          </Link>
          <a href={`mailto:${SITE.supportEmail}`} className="hover:text-ink">
            Support
          </a>
        </footer>
      </div>
      <aside className="sticky top-0 hidden h-screen p-3 lg:block" aria-label="How monitoring works">
        <div className="h-full overflow-hidden rounded-[22px] shadow-[0_30px_80px_-30px_rgb(13_18_32/0.6)]">
          <AuthShowcase />
        </div>
      </aside>
    </div>
  );
}
