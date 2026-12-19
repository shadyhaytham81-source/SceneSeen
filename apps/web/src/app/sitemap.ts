import type { MetadataRoute } from "next";
import { WEB } from "@/lib/config";
import { publicApi } from "@/lib/server-api";

export const revalidate = 3600;
const STATIC = ["", "/discover", "/shows", "/brands", "/scan", "/about", "/how-it-works", "/for-brands", "/for-productions", "/contact", "/privacy", "/terms"];
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const out: MetadataRoute.Sitemap = STATIC.map((p) => ({ url: `${WEB}${p}` }));
  try {
    const [shows, brands, products] = await Promise.all([publicApi.discover.shows({ limit: 100 }), publicApi.discover.brands({ limit: 100 }), publicApi.discover.products({ limit: 60 })]);
    for (const s of shows.items) out.push({ url: `${WEB}/shows/${s.slug}` });
    const details = await Promise.all(shows.items.map((s) => publicApi.discover.show(s.slug).catch(() => null)));
    for (const d of details) for (const se of d?.seasons ?? []) for (const e of se.episodes) out.push({ url: `${WEB}/episodes/${e.id}` });
    for (const b of brands.items) out.push({ url: `${WEB}/brands/${b.slug}` });
    for (const p of products.items) out.push({ url: `${WEB}/products/${p.id}` });
  } catch { /* API down: the static pages are still listed */ }
  return out;
}
