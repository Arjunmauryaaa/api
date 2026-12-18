import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/**
 * 1. Redirect unauthenticated visitors away from the dashboard. The backend still validates every request.
 * 2. Custom status-page domains: a request whose Host is a client's VERIFIED domain (status.client.com,
 *    CNAMEd to us) is served that client's status page. TLS for those hosts is issued by Caddy on-demand TLS,
 *    which asks the API (`/api/v1/public/status-domains/resolve?host=`) before issuing a certificate.
 */
const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:8000";
// Hosts that serve the normal app. Anything else is looked up as a possible status-page domain.
const APP_HOSTS = new Set(
  ["localhost", "127.0.0.1", "[::1]", ...(process.env.APP_HOSTS ?? "").split(","), hostOf(process.env.NEXT_PUBLIC_SITE_URL), hostOf(process.env.PUBLIC_WEB_URL)]
    .map((h) => (h ?? "").trim().toLowerCase())
    .filter(Boolean),
);
const cache = new Map<string, { slug: string | null; until: number }>();

function hostOf(url?: string) {
  try {
    return url ? new URL(url).hostname : "";
  } catch {
    return "";
  }
}

async function slugForHost(host: string): Promise<string | null> {
  const hit = cache.get(host);
  if (hit && hit.until > Date.now()) return hit.slug;
  let slug: string | null = null;
  try {
    const res = await fetch(`${API_ORIGIN}/api/v1/public/status-domains/resolve?host=${encodeURIComponent(host)}`, { cache: "no-store" });
    if (res.ok) slug = ((await res.json()) as { data?: { slug?: string } }).data?.slug ?? null;
  } catch {
    /* API unreachable: fall through to the normal site */
  }
  if (cache.size > 2000) cache.clear();
  cache.set(host, { slug, until: Date.now() + (slug ? 60_000 : 15_000) });
  return slug;
}

export async function proxy(request: NextRequest) {
  const host = (request.headers.get("host") ?? "").split(":")[0].toLowerCase();
  const path = request.nextUrl.pathname;

  if (host && !APP_HOSTS.has(host) && !host.endsWith(".localhost")) {
    const slug = await slugForHost(host);
    if (slug) {
      if (path.startsWith("/s/") || path.startsWith("/_next") || path.startsWith("/api/")) return NextResponse.next();
      if (path === "/" || path === "") return NextResponse.rewrite(new URL(`/s/${slug}`, request.url));
      return NextResponse.redirect(new URL("/", request.url));
    }
  }

  if (path.startsWith("/app")) {
    const hasSession = request.cookies.has("pb_session");
    if (!hasSession) {
      const url = new URL("/login", request.url);
      url.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
      return NextResponse.redirect(url);
    }
  }
  return NextResponse.next();
}

export const config = {
  // Everything except static assets and the API rewrite (status-page custom domains need "/").
  matcher: ["/((?!api/|_next/static|_next/image|favicon.ico|robots.txt|sitemap.xml|.*\\.(?:png|jpg|jpeg|svg|webp|ico|css|js|map|txt)$).*)"],
};
