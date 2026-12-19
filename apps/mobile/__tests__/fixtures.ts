import type { Exact, Product, Scan, SceneObject, Show } from "@sceneseen/api-client";

export const brand = { id: "b1", name: "Demo Atelier", slug: "demo-atelier", partner_verified: false };
export const product = (id: string, title = `Product ${id}`, o: Partial<Product> = {}): Product => ({
  id, title, price: 1500, compare_at_price: null, currency: "EGP", available: true, category: "eyeglasses", product_type: null, umbrella: null, colors: [], image_url: null, brand, ...o,
});
export const show: Show = { id: "s1", title: "Tears of Steel", title_ar: "دموع الفولاذ", slug: "tears", kind: "movie", synopsis: "", year: 2012, poster_url: null, credit: null };
export const exact = (p: Product): Exact => ({ label: "Exact", brand: "Demo Atelier", brand_id: "b1", variant: null, verified_by: "stylist", verified_at: null, product: p });
export const obj = (id: string, o: Partial<SceneObject> = {}): SceneObject => ({ instance_id: id, label: "glasses", category: "eyewear", crop_url: null, first_seen: 0, last_seen: 5, appearances: 1, exact: null, brand_known: null, similar: [], spots: [], ...o });
export const scan = (o: Partial<Scan> = {}): Scan => ({
  id: "scan1", outcome: "recognised", reason: null, candidates: [], episode: { id: "e1", season: 1, number: 2, title: "Ep", duration: 60, show }, scene: null, detected_items: [],
  detection_note: null, processing_ms: 10, created_at: "2026-01-01T00:00:00Z", ...o,
});
export const sceneWith = (objects: SceneObject[]) => ({ id: "sc1", number: 3, start: 12, end: 20, title: "Cafe", thumb_url: null, objects, exact_count: 0, similar_count: 0 });
