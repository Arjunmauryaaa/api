import type { Metadata } from "next";
import { SITE } from "@/lib/site";

/** Absolute URL for a site path. */
export function absUrl(path: string): string {
  const base = SITE.url.replace(/\/$/, "");
  return path === "/" ? base : `${base}${path.startsWith("/") ? path : `/${path}`}`;
}

/**
 * Per-page metadata with canonical URL and Open Graph.
 * `title` is the page title without the product name (the root layout template appends it).
 */
export function pageMetadata({
  title,
  description,
  path,
  ogType = "website",
  absoluteTitle,
}: {
  title: string;
  description: string;
  path: string;
  ogType?: "website" | "article";
  /** Use when the title must not get the "· Product" suffix (e.g. the home page). */
  absoluteTitle?: boolean;
}): Metadata {
  const fullTitle = absoluteTitle ? title : `${title} · ${SITE.name}`;
  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    alternates: { canonical: absUrl(path) },
    openGraph: {
      type: ogType,
      siteName: SITE.name,
      title: fullTitle,
      description,
      url: absUrl(path),
    },
    twitter: { card: "summary_large_image", title: fullTitle, description },
  };
}
