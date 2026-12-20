import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/site.ts";

export const dynamic = "force-static";

/** One page: the interactive map (?map) is the same page, so it isn't listed separately. */
export default function sitemap(): MetadataRoute.Sitemap {
  return [{ url: `${SITE_URL}/`, changeFrequency: "monthly", priority: 1 }];
}
