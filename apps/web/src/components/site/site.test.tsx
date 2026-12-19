import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import type { Scan, Scene, SceneObject, Product } from "@sceneseen/api-client";
import { SceneObjects } from "./scene-objects";
import { ScanResult } from "./scan-result";

vi.mock("next/link", () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/" }));
const html = (el: React.ReactElement) => renderToStaticMarkup(el);

const product: Product = { id: "p1", title: "Round frames", price: 1500, compare_at_price: null, currency: "EGP", available: true, category: "eyeglasses", product_type: "eyewear", umbrella: "accessories", colors: [], image_url: null, brand: { id: "b", name: "Atelier", slug: "atelier", partner_verified: true } };
const obj = (o: Partial<SceneObject>): SceneObject => ({ instance_id: "i", label: "glasses", category: "accessories", crop_url: null, first_seen: 0, last_seen: 1, appearances: 1, exact: null, brand_known: null, similar: [], spots: [], ...o });
const exact = { label: "Exact" as const, brand: "Atelier", brand_id: "b", variant: null, verified_by: "stylist" as const, verified_at: null, product };

it("never shows Exact for an object without exact data", () => {
  const h = html(<SceneObjects lang="en" episodeId="e" sceneId="s" objects={[obj({ similar: [{ label: "Similar", similarity: 0.7, product }] }), obj({ instance_id: "j" })]} />);
  expect(h).not.toContain("Exact match"); expect(h).not.toContain("border-gold");
  expect(h).toContain("Similar alternatives"); expect(h).toContain("We don’t know this one yet");
  expect(h).not.toMatch(/\d%/);
});
it("shows the Exact stamp and who confirmed it when exact data exists, before Similar", () => {
  const h = html(<SceneObjects lang="en" episodeId="e" sceneId="s" objects={[obj({ instance_id: "a", similar: [{ label: "Similar", similarity: 0.7, product: { ...product, id: "p2", title: "Other" } }] }), obj({ instance_id: "b", exact })]} />);
  expect(h).toContain("Confirmed by the stylist"); expect(h).toContain("Exact match"); expect(h).toContain("Shop now");
  expect(h.indexOf("Exact match")).toBeLessThan(h.indexOf("Similar alternatives"));
});
it("renders Arabic with the Arabic stamp", () => {
  expect(html(<SceneObjects lang="ar" episodeId="e" sceneId="s" objects={[obj({ exact })]} />)).toContain("تطابق مؤكَّد");
});

const scene: Scene = { id: "s", number: 3, start: 10, end: 20, title: "t", thumb_url: null, objects: [obj({ exact })], exact_count: 1, similar_count: 0 };
const base: Scan = { id: "x", outcome: "unknown", reason: null, candidates: [], episode: null, scene: null, detected_items: [], detection_note: null, processing_ms: 1, created_at: "2026-01-01T00:00:00Z" };
const show = { id: "sh", title: "Demo", title_ar: null, slug: "demo", kind: "series" as const, synopsis: "", year: null, poster_url: null, credit: null };
it("scan outcome: recognised shows the scene's items", () => {
  const h = html(<ScanResult lang="en" scan={{ ...base, outcome: "recognised", episode: { id: "e", season: 1, number: 2, title: "Pilot", duration: null, show }, scene }} />);
  expect(h).toContain("Found it"); expect(h).toContain("Confirmed by the stylist");
});
it("scan outcome: ambiguous lets people choose and hides similarity", () => {
  const h = html(<ScanResult lang="en" scan={{ ...base, outcome: "ambiguous", candidates: [{ show_id: "sh", show_title: "Demo", episode_id: "e", season: 1, episode: 2, scene_id: "s", scene_number: 3, time: 75, visual_similarity: 0.71, matched_points: 40 }] }} />);
  expect(h).toContain("Which one is it?"); expect(h).toContain("This is the one"); expect(h).toContain("1:15");
  expect(h).not.toMatch(/0\.71|71/);
});
it("scan outcome: unknown is calm, shows the picker and detected items as Similar", () => {
  const h = html(<ScanResult lang="en" picker={<p>PICKER</p>} scan={{ ...base, detected_items: [{ label: "bag", category: "bags", detection_confidence: 0.9, box: [0, 0, 1, 1], message: null, similar: [{ label: "Similar", similarity: 0.5, product }] }] }} />);
  expect(h).toContain("We don’t know this scene yet"); expect(h).toContain("PICKER");
  expect(h).not.toContain(">Exact<"); expect(h).toContain(">Similar<");
});
it("scan outcome: manual with a chosen scene", () => {
  const h = html(<ScanResult lang="en" scan={{ ...base, outcome: "manual", episode: { id: "e", season: 1, number: 2, title: "Pilot", duration: null, show }, scene }} />);
  expect(h).toContain("Scene chosen by you");
});
