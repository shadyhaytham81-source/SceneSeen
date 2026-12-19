import { describe, expect, it } from "vitest";
import { coverBox, lerpRect, markRects, paneState } from "../../design-tokens/panes";

const o = { W: 390, H: 844, frame: { x: 20, y: 200, w: 350, h: 197 }, capture: { x: 159, y: 700, d: 72 } };
describe("two panes", () => {
  it("keeps the logo's exact proportions", () => {
    const { gold, light } = markRects(100, 100, 118);
    expect([gold.w, light.w, light.x - gold.x - gold.w].map((n) => +n.toFixed(2))).toEqual([40.12, 68.44, 9.44]);
    expect(gold.h).toBeCloseTo(74); expect(gold.r).toBeCloseTo(14);
  });
  it("shutter covers the frame at the 34:66 seam", () => {
    const { gold, light } = paneState("shutter", o);
    expect(gold.x).toBe(20); expect(light.x + light.w).toBeCloseTo(370); expect(gold.w / 350).toBeCloseTo(0.336, 2);
  });
  it("found puts the gold pane exactly on the object", () => {
    const { gold } = paneState("found", { ...o, box: [0.1, 0.2, 0.5, 0.9] });
    expect([gold.x, gold.y, gold.w, gold.h]).toEqual([20 + 35, 200 + 0.2 * 197, 0.4 * 350, (0.9 - 0.2) * 197]);
  });
  it("sweep stays inside the frame; unknown never shows a found box", () => {
    for (const t of [-1, 0, 0.5, 1, 2]) { const { gold } = paneState("searching", { ...o, t }); expect(gold.x).toBeGreaterThanOrEqual(20); expect(gold.x + gold.w).toBeLessThanOrEqual(370.01); }
    expect(paneState("unknown", o).gold.opacity).toBe(0);
  });
  it("interpolates", () => { const a = markRects(0, 0, 10).gold, b = markRects(10, 0, 10).gold; expect(lerpRect(a, b, 0.5).x).toBeCloseTo((a.x + b.x) / 2); });
});

it("a box follows a cropped picture", () => {
  expect(coverBox([.2, .2, .4, .6], 16 / 9, 320, 180)!.map((v) => +v.toFixed(6))).toEqual([.2, .2, .4, .6]);   // same shape: unchanged
  // 16:9 shown in a square: only the middle 56.25 % of the width is visible
  expect(coverBox([.25, 0, .75, 1], 16 / 9, 100, 100)!.map((v) => +v.toFixed(3))).toEqual([.056, 0, .944, 1]);
  expect(coverBox([0, 0, .1, 1], 16 / 9, 100, 100)).toBeNull();                          // cut away completely
  expect(coverBox([.1, .25, .2, .75], 1, 200, 100)!.map((v) => +v.toFixed(3))).toEqual([.1, 0, .2, 1]);       // tall picture in a wide area
});
