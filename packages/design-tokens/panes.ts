/**
 * The two panes: one shape language for launch, viewfinder, shutter, recognition and loading. Pure geometry, shared by web (CSS/SVG) and
 * mobile (Reanimated), so both move identically. Every state is two rounded rectangles inside a stage of width W and height H:
 * the GOLD pane (what you found) and the LIGHT pane (the frame you saw). Only transform-friendly numbers; no layout during animation.
 */
export interface Rect { x: number; y: number; w: number; h: number; r: number; opacity: number; filled: boolean }
export interface Panes { gold: Rect; light: Rect }
export type PaneState = "mark" | "viewfinder" | "shutter" | "searching" | "found" | "unknown";

/** Film mark proportions: 34 : 8 : 58 wide, 74/118 tall, corner 14/118. */
export function markRects(cx: number, cy: number, width: number): Panes {
  const h = (width * 74) / 118, x = cx - width / 2, y = cy - h / 2, r = (width * 14) / 118;
  return { gold: { x, y, w: width * 0.34, h, r, opacity: 1, filled: true }, light: { x: x + width * 0.42, y, w: width * 0.58, h, r, opacity: 1, filled: true } };
}
/**
 * stage = the camera area; frame = the 16:9 target inside it.
 * mark        the logo, centred
 * viewfinder  the light pane has become the frame outline (drawn as four corners); the gold pane waits as the capture button's core
 * shutter     both panes close over the frame and meet at the 34:58 seam, then return: the only moment they fill the picture
 * searching   the gold pane is a narrow sweep inside the frame. Runs only while the server works; `t` 0..1 is the position, not progress
 * found       the gold pane has become the detection box around the object (box = fractions of the frame)
 * unknown     the gold pane is gone; the light outline relaxes. Nothing celebrates
 */
export function paneState(s: PaneState, o: { W: number; H: number; frame: { x: number; y: number; w: number; h: number }; capture: { x: number; y: number; d: number }; t?: number; box?: readonly [number, number, number, number] }): Panes {
  const f = o.frame, outline: Rect = { ...f, r: 18, opacity: 1, filled: false };
  switch (s) {
    case "mark": return markRects(o.W / 2, o.H / 2, Math.min(o.W * 0.3, 118));
    case "viewfinder": return { light: outline, gold: { x: o.capture.x, y: o.capture.y, w: o.capture.d, h: o.capture.d, r: o.capture.d / 2, opacity: 1, filled: true } };
    case "shutter": { const gap = f.w * 0.004, g = f.w * 0.34; return { gold: { x: f.x, y: f.y, w: g - gap, h: f.h, r: 18, opacity: 1, filled: true }, light: { x: f.x + g + gap, y: f.y, w: f.w - g - gap, h: f.h, r: 18, opacity: 1, filled: true } }; }
    case "searching": { const w = Math.max(2, f.w * 0.01), t = Math.min(1, Math.max(0, o.t ?? 0)); return { light: outline, gold: { x: f.x + (f.w - w) * t, y: f.y, w, h: f.h, r: w / 2, opacity: 1, filled: true } }; }
    case "found": { const b = o.box ?? [0, 0, 1, 1]; return { light: { ...outline, opacity: 0 }, gold: { x: f.x + b[0] * f.w, y: f.y + b[1] * f.h, w: (b[2] - b[0]) * f.w, h: (b[3] - b[1]) * f.h, r: 14, opacity: 1, filled: false } }; }
    case "unknown": return { light: { ...outline, opacity: 0.45 }, gold: { x: f.x + f.w / 2, y: f.y + f.h, w: 2, h: 2, r: 1, opacity: 0, filled: true } };
  }
}
/** The choreography, in order. `blocking` is always false: input is accepted during every step. */
export const choreography = [
  { from: "mark", to: "viewfinder", ms: 420, when: "scanner opens for the first time in a launch; 190 ms afterwards" },
  { from: "viewfinder", to: "shutter", ms: 70, when: "capture pressed (light haptic)" },
  { from: "shutter", to: "searching", ms: 60, when: "immediately; the request has already started" },
  { from: "searching", to: "found", ms: 280, when: "recognised; the sheet rises in the same 300 ms (success haptic)" },
  { from: "searching", to: "unknown", ms: 190, when: "unknown or ambiguous; the sheet rises with choices (soft haptic)" },
  { from: "found", to: "found", ms: 180, when: "another object is selected: the box travels to it" },
] as const;
export const lerpRect = (a: Rect, b: Rect, t: number): Rect => {
  const m = (p: number, q: number) => p + (q - p) * t;
  return { x: m(a.x, b.x), y: m(a.y, b.y), w: m(a.w, b.w), h: m(a.h, b.h), r: m(a.r, b.r), opacity: m(a.opacity, b.opacity), filled: t < 0.5 ? a.filled : b.filled };
};

/** A detection box is a fraction of the WHOLE film frame. When a frame of aspect `natural` is shown "cover" in a w x h area (centred), part of it is cut away:
 *  this is the same box as a fraction of the area. Parts outside the area are clipped; null when nothing of it is visible. */
export function coverBox(box: readonly [number, number, number, number], natural: number, w: number, h: number): [number, number, number, number] | null {
  if (!(natural > 0) || !(w > 0) || !(h > 0)) return [box[0], box[1], box[2], box[3]];
  const area = w / h, sx = natural > area ? natural / area : 1, sy = natural > area ? 1 : area / natural;
  const x = (v: number) => Math.min(1, Math.max(0, (v - 0.5) * sx + 0.5)), y = (v: number) => Math.min(1, Math.max(0, (v - 0.5) * sy + 0.5));
  const r: [number, number, number, number] = [x(box[0]), y(box[1]), x(box[2]), y(box[3])];
  return r[2] - r[0] < 0.01 || r[3] - r[1] < 0.01 ? null : r;
}
