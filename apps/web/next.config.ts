import type { NextConfig } from "next";

const API_ORIGIN = process.env.API_ORIGIN ?? "http://127.0.0.1:8000";
const isDev = process.env.NODE_ENV === "development";

/** Browser error reports go straight to Sentry's ingest host, so CSP must allow it (only when a DSN is set). */
function sentryOrigin(): string {
  try {
    return process.env.NEXT_PUBLIC_SENTRY_DSN ? new URL(process.env.NEXT_PUBLIC_SENTRY_DSN).origin : "";
  } catch {
    return "";
  }
}

/**
 * Content-Security-Policy without nonces (pages stay static). Next/React hydration uses inline scripts, so
 * script-src needs 'unsafe-inline'; dev additionally needs 'unsafe-eval' (React debugging) and HMR websockets.
 * img-src allows https: because agencies can set an external logo URL for branded reports.
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self'${sentryOrigin() ? ` ${sentryOrigin()}` : ""}${isDev ? " ws: wss:" : ""}`,
  "frame-src 'none'",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'self'",
  ...(isDev ? [] : ["upgrade-insecure-requests"]),
].join("; ");

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // Docker builds set NEXT_OUTPUT=standalone (small self-contained server.js); Vercel and `next dev` ignore it.
  ...(process.env.NEXT_OUTPUT === "standalone" ? { output: "standalone" as const } : {}),
  // Hide the floating Next.js dev badge (development only; never shown in production).
  devIndicators: false,
  // `next dev` only trusts `localhost` for its dev assets and HMR socket; opening the app at 127.0.0.1:3000 got
  // 403s on /_next/* and hung on "Loading your workspace…". Allow the loopback IP too. Dev-only: production ignores it.
  ...(isDev ? { allowedDevOrigins: ["127.0.0.1"] } : {}),
  turbopack: {
    root: __dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  // The browser talks to FastAPI through the same origin, so the session cookie stays first-party.
  async rewrites() {
    return [{ source: "/api/v1/:path*", destination: `${API_ORIGIN}/api/v1/:path*` }];
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), interest-cohort=(), browsing-topics=()",
          },
          { key: "Content-Security-Policy", value: csp },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
        ],
      },
      {
        source: "/(app|login|signup|verify-email|reset-password|forgot-password|invite|r)/:path*",
        headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }],
      },
    ];
  },
};

export default nextConfig;
