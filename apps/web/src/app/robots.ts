import type { MetadataRoute } from "next";
import { WEB } from "@/lib/config";

export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/account", "/saved", "/q/", "/embed/", "/studio", "/brand/", "/admin"] }, sitemap: `${WEB}/sitemap.xml` };
}
