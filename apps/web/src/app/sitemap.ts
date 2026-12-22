import type { MetadataRoute } from "next";

import { canonicalUrl } from "@/config/site-url";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    "/",
    "/simulate",
    "/scenarios",
    "/experiments",
    "/experiments/new",
    "/overview",
    "/jobs",
    "/library",
  ].map((pathname) => ({
    url: canonicalUrl(pathname),
    changeFrequency: pathname === "/" ? "monthly" : "yearly",
    priority: pathname === "/" ? 1 : 0.7,
  }));
}
