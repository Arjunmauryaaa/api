import Link from "next/link";
import { SITE } from "@/lib/site";

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <p className="font-mono text-[13px] text-muted">404</p>
      <h1 className="mt-2 text-[28px] font-semibold tracking-tight text-ink">This page doesn&apos;t exist</h1>
      <p className="mt-2 max-w-sm text-[14px] text-muted">The link may be broken or the page may have moved.</p>
      <div className="mt-6 flex gap-3 text-[14px] font-medium">
        <Link href="/" className="text-accent hover:underline">{SITE.name} home</Link>
        <span className="text-line-strong">·</span>
        <Link href="/tools" className="text-accent hover:underline">Free developer tools</Link>
      </div>
    </main>
  );
}
