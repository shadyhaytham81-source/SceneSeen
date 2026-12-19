/**
 * Geometry for boxes drawn on a photo. Boxes from the API are fractions [x1, y1, x2, y2] of the uploaded image; the photo is shown with
 * `contentFit` cover or contain inside a container, so a fraction of the image is not a fraction of the container. Pure, so it is tested.
 */
export type Box4 = [number, number, number, number];
export interface PxRect { x: number; y: number; w: number; h: number }
export type Fit = "cover" | "contain";

/** Where the image itself sits in a cw x ch container. For `cover` the rect is larger than the container (negative offsets): the overflow is cropped. */
export function fitRect(aspect: number, cw: number, ch: number, fit: Fit): PxRect {
  if (!(aspect > 0) || !(cw > 0) || !(ch > 0)) return { x: 0, y: 0, w: Math.max(0, cw), h: Math.max(0, ch) };
  const wide = aspect > cw / ch;                                  // the image is wider than the container
  const byWidth = fit === "contain" ? wide : !wide;               // contain: wide images touch the sides; cover: the opposite
  const w = byWidth ? cw : ch * aspect, h = byWidth ? cw / aspect : ch;
  return { x: (cw - w) / 2, y: (ch - h) / 2, w, h };
}

/** A fraction box of the image as pixels in the container, clipped to the container. Null when nothing of it is visible. */
export function boxToRect(box: readonly number[], image: PxRect, cw: number, ch: number): PxRect | null {
  if (box.length !== 4) return null;
  const x1 = Math.max(0, image.x + box[0]! * image.w), y1 = Math.max(0, image.y + box[1]! * image.h);
  const x2 = Math.min(cw, image.x + box[2]! * image.w), y2 = Math.min(ch, image.y + box[3]! * image.h);
  return x2 - x1 >= 2 && y2 - y1 >= 2 ? { x: x1, y: y1, w: x2 - x1, h: y2 - y1 } : null;
}

/** The same box as fractions of the container (what the gold pane takes). */
export function boxToFrame(box: readonly number[], image: PxRect, cw: number, ch: number): Box4 | null {
  const r = boxToRect(box, image, cw, ch);
  return r ? [r.x / cw, r.y / ch, (r.x + r.w) / cw, (r.y + r.h) / ch] : null;
}

/** A touch point in the container as fractions of the image, clamped to the image. */
export function pointToImage(px: number, py: number, image: PxRect): [number, number] {
  const c = (v: number) => Math.min(1, Math.max(0, v));
  return [c(image.w ? (px - image.x) / image.w : 0), c(image.h ? (py - image.y) / image.h : 0)];
}

/** Two corners (any order) as an ordered box. */
export const boxFrom = (a: readonly [number, number], b: readonly [number, number]): Box4 => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];

/** Smallest selectable area: 6 % of the image on each side. Anything smaller is a tap, not a selection. */
export const MIN_REGION = 0.06;
export const bigEnough = (b: Box4) => b[2] - b[0] >= MIN_REGION && b[3] - b[1] >= MIN_REGION;

/** Integer pixel crop of a fraction box on an image of w x h, never empty and never outside the image. */
export function cropPx(box: Box4, w: number, h: number): { originX: number; originY: number; width: number; height: number } {
  const x1 = Math.min(w - 1, Math.max(0, Math.floor(box[0] * w))), y1 = Math.min(h - 1, Math.max(0, Math.floor(box[1] * h)));
  const x2 = Math.min(w, Math.max(x1 + 1, Math.ceil(box[2] * w))), y2 = Math.min(h, Math.max(y1 + 1, Math.ceil(box[3] * h)));
  return { originX: x1, originY: y1, width: x2 - x1, height: y2 - y1 };
}

/** Keeps a box valid: four numbers in 0..1 with positive size. */
export const validBox = (b: readonly number[] | null | undefined): b is Box4 => !!b && b.length === 4 && b.every((v) => v >= 0 && v <= 1) && b[2]! > b[0]! && b[3]! > b[1]!;
