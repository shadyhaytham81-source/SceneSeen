import type { Label, Product, Scene, SceneObject } from "@sceneseen/api-client";
import { sectionsFromObjects } from "./sections";
import { kindOf } from "./kinds";

export type Scope = "scene" | "episode" | "series";
export interface Hotspot { id: string; label: string; box: [number, number, number, number] }
export interface SceneFrameData { frameUrl: string; hotspots: Hotspot[] }

const validBox = (b: number[]): b is [number, number, number, number] => b.length === 4 && b.every((v) => v >= 0 && v <= 1) && b[2]! > b[0]! && b[3]! > b[1]!;

/**
 * The real frame to show for a scene and the objects that were really observed in it (SceneObject.spots: frame_url + box fractions).
 * The frame carrying the most objects wins; a preferred object pulls its own frame in. Null when no coordinates exist: then nothing is drawn.
 */
export function sceneFrame(objects: SceneObject[], prefer?: string | null): SceneFrameData | null {
  const byFrame = new Map<string, Hotspot[]>();
  for (const o of objects) {
    for (const sp of o.spots) {
      if (!validBox(sp.box)) continue;
      const list = byFrame.get(sp.frame_url) ?? [];
      if (!list.some((h) => h.id === o.instance_id)) list.push({ id: o.instance_id, label: o.label, box: sp.box });
      byFrame.set(sp.frame_url, list);
    }
  }
  if (!byFrame.size) return null;
  const entries = [...byFrame.entries()];
  const withPreferred = prefer ? entries.find(([, hs]) => hs.some((h) => h.id === prefer)) : undefined;
  const [frameUrl, hotspots] = withPreferred ?? entries.reduce((a, b) => (b[1].length > a[1].length ? b : a));
  return { frameUrl, hotspots };
}

/** Pixel rect of a hotspot on a frame of w x h, grown to at least `min` points on each side (touch target) and kept inside the frame. */
export function hotspotRect(box: [number, number, number, number], w: number, h: number, min = 44) {
  const x1 = box[0] * w, y1 = box[1] * h, x2 = box[2] * w, y2 = box[3] * h;
  const bw = Math.max(min, x2 - x1), bh = Math.max(min, y2 - y1);
  const cx = (x1 + x2) / 2, cy = (y1 + y2) / 2;
  const left = Math.min(Math.max(0, cx - bw / 2), Math.max(0, w - bw)), top = Math.min(Math.max(0, cy - bh / 2), Math.max(0, h - bh));
  return { left, top, width: Math.min(bw, w), height: Math.min(bh, h) };
}

export interface Group { products: Product[]; labels: Record<string, Label>; kinds: Record<string, string> }
/** Products of a set of objects: Exact ones first (they come from an `exact` record), then look-alikes, never the same product twice. `kinds` says what each product is for (the object it was found for). */
export function productsOf(objects: SceneObject[]): Group {
  const labels: Record<string, Label> = {}, kinds: Record<string, string> = {};
  const products: Product[] = [];
  const add = (p: Product, l: Label, kind: string) => { if (p.id in labels) return; labels[p.id] = l; kinds[p.id] = kind; products.push(p); };
  for (const o of objects) if (o.exact) add(o.exact.product, "exact", kindOf(o.label));
  for (const o of objects) for (const x of o.similar) add(x.product, "similar", kindOf(o.label));
  return { products, labels, kinds };
}
export const mergeGroups = (groups: Group[]): Group => {
  const products: Product[] = [], labels: Record<string, Label> = {}, kinds: Record<string, string> = {};
  for (const g of groups) for (const p of g.products) {
    if (!(p.id in labels)) { products.push(p); kinds[p.id] = g.kinds[p.id] ?? "other"; }
    if (g.labels[p.id] === "exact") { labels[p.id] = "exact"; kinds[p.id] = g.kinds[p.id] ?? kinds[p.id]!; } else labels[p.id] ??= "similar";
  }
  products.sort((a, b) => (labels[a.id] === "exact" ? 0 : 1) - (labels[b.id] === "exact" ? 0 : 1));
  return { products, labels, kinds };
};

/** Only the kinds that are really in this set, with counts, most common first. Fewer than two kinds: nothing to filter, so empty. */
export function kindsOf(g: Group): { id: string; count: number }[] {
  const m = new Map<string, number>();
  for (const p of g.products) { const k = g.kinds[p.id]; if (k) m.set(k, (m.get(k) ?? 0) + 1); }
  const list = [...m.entries()].map(([id, count]) => ({ id, count })).sort((a, b) => b.count - a.count || a.id.localeCompare(b.id));
  return list.length < 2 ? [] : list;
}
export const filterByKind = (g: Group, kind: string | null) => (kind ? g.products.filter((p) => g.kinds[p.id] === kind) : g.products);

/** Scenes as proportional pieces of the episode: left/width as fractions of the episode duration. */
export function timelineSegments(scenes: Pick<Scene, "id" | "start" | "end">[], duration: number | null) {
  const total = duration && duration > 0 ? duration : Math.max(0, ...scenes.map((s) => s.end));
  if (!total) return [];
  return scenes.map((s) => ({ id: s.id, left: Math.min(1, s.start / total), width: Math.max(0, Math.min(1, (s.end - s.start) / total)) }));
}
