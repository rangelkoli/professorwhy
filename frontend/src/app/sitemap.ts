import type { MetadataRoute } from "next";

const site = process.env.NEXT_PUBLIC_SITE_URL;

// ponytail: the landing page is the only public route; add entries when more public pages exist
export default function sitemap(): MetadataRoute.Sitemap {
  return site ? [{ url: new URL("/", site).href, changeFrequency: "monthly", priority: 1 }] : [];
}
