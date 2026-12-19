import type { Product } from "@sceneseen/api-client";

export interface SimilarFilter { brand: string | null; maxPrice: number | null }
export const NO_FILTER: SimilarFilter = { brand: null, maxPrice: null };

/** Brands present in the list, most products first. */
export function brandsOf(items: Product[]): { id: string; name: string; n: number }[] {
  const m = new Map<string, { id: string; name: string; n: number }>();
  for (const p of items) { const b = m.get(p.brand.id) ?? { id: p.brand.id, name: p.brand.name, n: 0 }; b.n++; m.set(p.brand.id, b); }
  return [...m.values()].sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
}
const nice = (v: number) => { const mag = 10 ** Math.max(0, Math.floor(Math.log10(v)) - 1); return Math.ceil(v / mag) * mag; };
/** Up to two "up to X" ceilings taken from the real prices (a third and two thirds of the way up), rounded to a readable number. Empty when prices do not vary. */
export function priceCaps(items: Product[]): number[] {
  const ps = items.map((p) => p.price).filter((v): v is number => typeof v === "number" && v > 0).sort((a, b) => a - b);
  if (ps.length < 3 || ps[0] === ps[ps.length - 1]) return [];
  const caps = [ps[Math.floor((ps.length - 1) / 3)]!, ps[Math.floor(((ps.length - 1) * 2) / 3)]!].map(nice);
  return [...new Set(caps)].filter((c) => c < nice(ps[ps.length - 1]!));
}
/** A product with no known price never passes a price ceiling: it cannot be said to be under it. */
export function applyFilter(items: Product[], f: SimilarFilter): Product[] {
  return items.filter((p) => (!f.brand || p.brand.id === f.brand) && (f.maxPrice == null || (p.price != null && p.price <= f.maxPrice)));
}
