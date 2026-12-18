import type { Instrumentation } from "next";

/** Server-side errors (Server Components, route handlers, actions, proxy) -> Sentry, only when SENTRY_DSN is set. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  const dsn = process.env.SENTRY_DSN || process.env.NEXT_PUBLIC_SENTRY_DSN;
  if (!dsn) return;
  const { reportError } = await import("./lib/error-reporting");
  await reportError(
    { error, component: "web-server", path: request.path, tags: { route: context.routePath, route_type: context.routeType } },
    dsn,
  );
};
