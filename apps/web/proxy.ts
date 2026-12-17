import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

/** Redirect unauthenticated visitors away from the dashboard. The backend still validates every request. */
export function proxy(request: NextRequest) {
  const hasSession = request.cookies.has("pb_session");
  if (!hasSession) {
    const url = new URL("/login", request.url);
    url.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/app/:path*"],
};
