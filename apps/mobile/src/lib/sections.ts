import type { BrandKnown, Exact, Product, SceneObject } from "@sceneseen/api-client";

export interface ExactEntry { key: string; label: string; crop_url: string | null; exact: Exact }
export interface Sections { exact: ExactEntry[]; brands: { key: string; label: string; brand: BrandKnown }[]; similar: Product[] }

/** Exact and Similar never mix. Similar excludes anything already shown as Exact. */
export function sectionsFromObjects(objects: SceneObject[], extraSimilar: Product[] = []): Sections {
  const exact: ExactEntry[] = [];
  const brands: Sections["brands"] = [];
  const exactIds = new Set<string>();
  for (const o of objects) {
    if (!o.exact) { if (o.brand_known) brands.push({ key: o.instance_id, label: o.label, brand: o.brand_known }); continue; }
    exact.push({ key: o.instance_id, label: o.label, crop_url: o.crop_url, exact: o.exact });
    exactIds.add(o.exact.product.id);
  }
  const similar: Product[] = [];
  const seen = new Set<string>(exactIds);
  for (const p of [...objects.flatMap((o) => o.similar.map((s) => s.product)), ...extraSimilar]) {
    if (seen.has(p.id)) continue;
    seen.add(p.id); similar.push(p);
  }
  return { exact, brands, similar };
}

/** What one selected object shows: its Exact card (only from a real `exact` record), a neutral brand note, and its look-alikes (never the Exact product). */
export interface ObjectView { exact: Exact | null; brand: BrandKnown | null; similar: Product[] }
export function objectView(o: SceneObject, extraSimilar: Product[] = []): ObjectView {
  const exactId = o.exact?.product.id;
  const seen = new Set<string>(exactId ? [exactId] : []);
  const similar: Product[] = [];
  for (const p of [...o.similar.map((s) => s.product), ...extraSimilar]) { if (!seen.has(p.id)) { seen.add(p.id); similar.push(p); } }
  return { exact: o.exact, brand: o.exact ? null : o.brand_known, similar };
}
/** True when nobody confirmed the item and nothing similar is known: the card says so and offers the next step. */
export const isUnknownObject = (v: ObjectView) => !v.exact && !v.brand && v.similar.length === 0;
