import type { MetadataRoute } from "next";

import { canonicalUrl } from "@/config/site-url";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      disallow: ["/runs/", "/experiments/view", "/v1/"],
    },
    sitemap: canonicalUrl("/sitemap.xml"),
  };
}
