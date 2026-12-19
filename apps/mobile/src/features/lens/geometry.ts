/** Layout of the scanner stage. Pure, so it can be tested and shared by Panes, the captured picture and the sheet. */
export interface Stage { W: number; H: number; top: number; bottom: number }
export const RING = 76, CORE = 56;
export function lensGeometry({ W, H, top, bottom }: Stage) {
  const fw = W - 48, fh = Math.round((fw * 9) / 16);
  const fy = Math.round(Math.max(top + 96, (H - fh) / 2 - 40));
  const ringTop = H - bottom - 24 - RING;
  const capture = { x: Math.round(W / 2 - CORE / 2), y: ringTop + (RING - CORE) / 2, d: CORE };
  const detents = { hidden: H, half: Math.round(H * 0.42), full: top + 56 };
  const resultTop = top + 56;
  const resultFrame = { x: 16, y: resultTop, w: W - 32, h: Math.max(80, detents.half - 12 - resultTop) };
  // "Finding the scene": the still grows to about 60% of the height, full width, so you can see what is being matched.
  const search = { x: 0, y: top + 56, w: W, h: Math.round(H * 0.6) };
  return { frame: { x: 24, y: fy, w: fw, h: fh }, search, capture, ringTop, detents, resultFrame };
}
export interface Rect { x: number; y: number; w: number; h: number }
/** Rect of the captured picture for a sheet top edge `y`: the viewfinder frame while hidden, then it rises into the header above the sheet. */
export function pictureRect(y: number, g: ReturnType<typeof lensGeometry>, grow = 0): Rect & { opacity: number } {
  "worklet";
  const a = g.frame, b = g.search, r = g.resultFrame, d = g.detents;
  const f = { x: a.x + (b.x - a.x) * grow, y: a.y + (b.y - a.y) * grow, w: a.w + (b.w - a.w) * grow, h: a.h + (b.h - a.h) * grow };
  const p = Math.min(1, Math.max(0, (d.hidden - y) / (d.hidden - d.half)));
  const bottom = f.y + f.h + (y - 12 - (f.y + f.h)) * p;
  const top = f.y + (r.y - f.y) * p;
  const h = Math.max(0, bottom - top);
  return { x: f.x + (r.x - f.x) * p, y: top, w: f.w + (r.w - f.w) * p, h, opacity: h < 56 ? Math.max(0, h / 56) : 1 };
}
