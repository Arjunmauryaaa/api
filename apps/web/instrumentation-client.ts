/** Browser errors -> Sentry, only when NEXT_PUBLIC_SENTRY_DSN was set at build time (otherwise this is a no-op). */
import { reportError } from "./lib/error-reporting";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN;

if (dsn && typeof window !== "undefined") {
  window.addEventListener("error", (event) => {
    void reportError({ error: event.error ?? event.message, component: "web-browser", path: window.location.pathname }, dsn);
  });
  window.addEventListener("unhandledrejection", (event) => {
    void reportError({ error: event.reason, component: "web-browser", path: window.location.pathname }, dsn);
  });
}
