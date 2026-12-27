import type { MetadataRoute } from "next";
import { CATEGORY_PAGES } from "@/lib/categories.ts";
import { SITE_URL } from "@/lib/site.ts";

export const dynamic = "force-static";

/** The home page and each category's page. The interactive map (?map) is the home page, so it isn't listed. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${SITE_URL}/`, changeFrequency: "monthly", priority: 1 },
    ...CATEGORY_PAGES.map((p) => ({ url: `${SITE_URL}/${p.slug}`, changeFrequency: "monthly" as const, priority: 0.8 })),
  ];
}
