import type { MetadataRoute } from "next";
import { GUIDES } from "@/lib/guides";
import { TOOLS } from "@/lib/tools/registry";
import { absUrl } from "@/lib/seo";
import { COMPARE_REVIEWED, COMPETITORS } from "@/lib/compare";

/** Public marketing pages, tools and guides only. /app, auth pages and /r/* are intentionally excluded. */
export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const page = (
    path: string,
    priority: number,
    changeFrequency: MetadataRoute.Sitemap[number]["changeFrequency"] = "monthly",
    lastModified: Date = now,
  ) => ({ url: absUrl(path), lastModified, changeFrequency, priority });

  return [
    page("/", 1, "weekly"),
    page("/features", 0.8),
    page("/pricing", 0.8, "weekly"),
    page("/solutions", 0.7),
    page("/solutions/software-agencies", 0.7),
    page("/solutions/freelancers", 0.7),
    page("/solutions/saas-startups", 0.7),
    page("/solutions/project-managers", 0.7),
    page("/compare", 0.7, "monthly", new Date(`${COMPARE_REVIEWED}T00:00:00Z`)),
    ...COMPETITORS.map((c) => page(`/compare/${c.slug}`, 0.6, "monthly", new Date(`${COMPARE_REVIEWED}T00:00:00Z`))),
    page("/tools", 0.9, "weekly"),
    ...TOOLS.map((t) => page(`/tools/${t.slug}`, 0.8)),
    page("/resources", 0.7, "weekly"),
    ...GUIDES.map((g) => page(`/resources/guides/${g.slug}`, 0.7, "monthly", new Date(`${g.updated}T00:00:00Z`))),
    page("/docs", 0.7),
    page("/security", 0.5),
    page("/about", 0.5),
    page("/contact", 0.5),
    page("/status", 0.4, "daily"),
    page("/privacy", 0.3, "yearly"),
    page("/terms", 0.3, "yearly"),
    page("/cookies", 0.3, "yearly"),
  ];
}
