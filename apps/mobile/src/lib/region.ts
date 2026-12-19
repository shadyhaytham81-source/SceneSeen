import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import type { Product, RegionItem, SceneObject } from "@sceneseen/api-client";
import { cropPx, MIN_REGION, type Box4 } from "./photoBox";
import { scanTrace } from "./scanTrace";

/** Longest side of the crop that is uploaded. A crop of a 1600 px photo is already small; this only guards against a huge original. */
const MAX_CROP = 1024;

/** Crops `box` (fractions of the image) out of the photo into a new JPEG file, locally. Rejects when the module fails; the caller reports it as a file error. */
export async function cropRegion(uri: string, box: Box4): Promise<{ uri: string; width: number; height: number }> {
  const t0 = Date.now();
  const base = await ImageManipulator.manipulate(uri).renderAsync();
  const px = cropPx(box, base.width, base.height);
  let ctx = ImageManipulator.manipulate(base).crop(px);
  const long = Math.max(px.width, px.height);
  if (long > MAX_CROP) ctx = ctx.resize(px.width >= px.height ? { width: MAX_CROP } : { height: MAX_CROP });
  const out = await (await ctx.renderAsync()).saveAsync({ format: SaveFormat.JPEG, compress: 0.85 });
  scanTrace.log("region:cropped", { from: `${base.width}x${base.height}`, crop: `${px.width}x${px.height}`, to: `${out.width}x${out.height}`, ms: Date.now() - t0 });
  return { uri: out.uri, width: out.width, height: out.height };
}

export type Nudge = "larger" | "smaller" | "left" | "right" | "up" | "down";
const STEP = 0.06;
/** Moves or resizes a box by 6 % of the photo, staying inside it and never below the minimum size. For assistive technology, which cannot drag. */
export function nudgeBox(b: Box4, a: Nudge): Box4 {
  const c = (v: number) => Math.min(1, Math.max(0, v));
  const shift = (dx: number, dy: number): Box4 => {
    const w = b[2] - b[0], h = b[3] - b[1];
    const x = Math.min(1 - w, Math.max(0, b[0] + dx)), y = Math.min(1 - h, Math.max(0, b[1] + dy));
    return [x, y, x + w, y + h];
  };
  switch (a) {
    case "left": return shift(-STEP, 0);
    case "right": return shift(STEP, 0);
    case "up": return shift(0, -STEP);
    case "down": return shift(0, STEP);
    case "larger": return [c(b[0] - STEP / 2), c(b[1] - STEP / 2), c(b[2] + STEP / 2), c(b[3] + STEP / 2)];
    case "smaller": {
      const w = b[2] - b[0], h = b[3] - b[1];
      const dx = w - STEP > MIN_REGION ? STEP / 2 : 0, dy = h - STEP > MIN_REGION ? STEP / 2 : 0;
      return [b[0] + dx, b[1] + dy, b[2] - dx, b[3] - dy];
    }
  }
}
/** The starting selection when a screen reader opens "Select an area": the middle third of the photo. */
export const CENTRE_BOX: Box4 = [0.33, 0.33, 0.67, 0.67];

/** One thing the viewer can select on the results: an object the detector found, or an area they drew. Never Exact. */
export interface DiscoverItem {
  id: string; label: string; category: string; box: Box4 | null; similar: Product[]; message: string | null;
  /** Drawn by the viewer ("Your selection"). */
  mine?: boolean; thumb?: string | null;
}
let n = 0;
export const regionId = () => `region-${++n}`;
/** `name` is what the viewer sees ("Your selection"); the server's own label stays out of the way because it is a guess. */
export function regionItem(item: RegionItem, box: Box4, thumb: string | null, name: string, id = regionId()): DiscoverItem {
  return { id, label: name, category: item.category ?? "", box, similar: item.similar.map((s) => s.product), message: item.message, mine: true, thumb };
}
/** A selection as a SceneObject, so a recognised scene's object selector and results view can show it next to the scene's own objects. Exact stays null. */
export function regionAsObject(d: DiscoverItem): SceneObject {
  return {
    instance_id: d.id, label: d.label, category: d.category, crop_url: d.thumb ?? null, first_seen: 0, last_seen: 0, appearances: 0, exact: null, brand_known: null, spots: [],
    similar: d.similar.map((product) => ({ label: "Similar" as const, similarity: 0, product })),
  };
}
