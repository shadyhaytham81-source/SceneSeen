import { bigEnough, boxFrom, boxToFrame, boxToRect, cropPx, fitRect, MIN_REGION, pointToImage, validBox } from "../src/lib/photoBox";
import { nudgeBox, regionAsObject, regionItem } from "../src/lib/region";
import { discoverItems, isUuid, pickDiscoverItem } from "../src/lib/discover";
import { product, scan } from "./fixtures";

describe("fitRect: where the photo sits in its container", () => {
  it("contain: a wide photo touches the sides, a tall one the top and bottom", () => {
    expect(fitRect(2, 400, 400, "contain")).toEqual({ x: 0, y: 100, w: 400, h: 200 });
    expect(fitRect(0.5, 400, 400, "contain")).toEqual({ x: 100, y: 0, w: 200, h: 400 });
  });
  it("cover: the photo overflows the container and is cropped", () => {
    expect(fitRect(2, 400, 400, "cover")).toEqual({ x: -200, y: 0, w: 800, h: 400 });
    expect(fitRect(0.5, 400, 400, "cover")).toEqual({ x: 0, y: -200, w: 400, h: 800 });
  });
  it("same aspect: identical for both", () => {
    expect(fitRect(1.5, 300, 200, "cover")).toEqual(fitRect(1.5, 300, 200, "contain"));
  });
  it("unknown aspect or size degrades to the container, never NaN", () => {
    expect(fitRect(0, 300, 200, "contain")).toEqual({ x: 0, y: 0, w: 300, h: 200 });
    expect(fitRect(1.5, 0, 0, "cover")).toEqual({ x: 0, y: 0, w: 0, h: 0 });
  });
});

describe("boxes from the API (fractions of the uploaded image) on the screen", () => {
  it("contain: a box in the middle of a 16:9 photo in a square container", () => {
    const img = fitRect(16 / 9, 360, 360, "contain");                       // 360 x 202.5 at y 78.75
    const r = boxToRect([0.25, 0.25, 0.75, 0.75], img, 360, 360)!;
    expect(r.x).toBeCloseTo(90); expect(r.w).toBeCloseTo(180);
    expect(r.y).toBeCloseTo(78.75 + 50.625); expect(r.h).toBeCloseTo(101.25);
  });
  it("cover: the part of the box outside the visible area is clipped, a box fully outside is dropped", () => {
    const img = fitRect(2, 400, 400, "cover");                              // 800 x 400, x from -200
    expect(boxToRect([0, 0, 0.5, 1], img, 400, 400)).toEqual({ x: 0, y: 0, w: 200, h: 400 });
    expect(boxToRect([0, 0, 0.2, 1], img, 400, 400)).toBeNull();            // x -200..-40: not visible
  });
  it("as fractions of the container for the gold pane", () => {
    const img = fitRect(2, 400, 400, "contain");                            // 400 x 200 at y 100
    expect(boxToFrame([0, 0, 1, 1], img, 400, 400)).toEqual([0, 0.25, 1, 0.75]);
  });
  it("a touch point maps back to the photo and is clamped to it", () => {
    const img = fitRect(2, 400, 400, "contain");
    expect(pointToImage(200, 200, img)).toEqual([0.5, 0.5]);
    expect(pointToImage(-50, 0, img)).toEqual([0, 0]);
    expect(pointToImage(500, 900, img)).toEqual([1, 1]);
  });
  it("round trip: a drawn box lands on the same pixels it was drawn on", () => {
    const img = fitRect(4 / 3, 390, 300, "contain");
    const a = pointToImage(120, 80, img), b = pointToImage(250, 210, img);
    const r = boxToRect(boxFrom(b, a), img, 390, 300)!;
    expect(r.x).toBeCloseTo(120); expect(r.y).toBeCloseTo(80); expect(r.x + r.w).toBeCloseTo(250); expect(r.y + r.h).toBeCloseTo(210);
  });
});

describe("selection rules and the crop", () => {
  it("a tap or a sliver is not a selection", () => {
    expect(bigEnough([0.1, 0.1, 0.1 + MIN_REGION, 0.1 + MIN_REGION])).toBe(true);
    expect(bigEnough([0.1, 0.1, 0.12, 0.5])).toBe(false);
  });
  it("crop pixels are integers, never empty and never outside the image", () => {
    expect(cropPx([0.1, 0.2, 0.5, 0.6], 1000, 500)).toEqual({ originX: 100, originY: 100, width: 400, height: 200 });
    expect(cropPx([0, 0, 1, 1], 1600, 900)).toEqual({ originX: 0, originY: 0, width: 1600, height: 900 });
    const tiny = cropPx([0.999, 0.999, 1, 1], 100, 100);
    expect(tiny.width).toBeGreaterThanOrEqual(1); expect(tiny.originX + tiny.width).toBeLessThanOrEqual(100);
  });
  it("validBox", () => {
    expect(validBox([0, 0, 1, 1])).toBe(true);
    expect(validBox([0.5, 0.5, 0.4, 0.9])).toBe(false);
    expect(validBox([0, 0, 1.2, 1])).toBe(false);
    expect(validBox([0, 0, 1])).toBe(false);
  });
  it("assistive nudges stay inside the photo and keep a minimum size", () => {
    expect(nudgeBox([0, 0, 0.3, 0.3], "left")).toEqual([0, 0, 0.3, 0.3]);
    const r = nudgeBox([0.7, 0.7, 1, 1], "right");
    expect(r[2]).toBe(1); expect(r[0]).toBeCloseTo(0.7);
    let b: [number, number, number, number] = [0.4, 0.4, 0.6, 0.6];
    for (let i = 0; i < 10; i++) b = nudgeBox(b, "smaller");
    expect(bigEnough(b)).toBe(true);
    expect(nudgeBox([0, 0, 1, 1], "larger")).toEqual([0, 0, 1, 1]);
  });
});

describe("discovery items", () => {
  const s = scan({
    outcome: "unknown", episode: null,
    detected_items: [
      { label: "bag", category: "bags", detection_confidence: 0.9, box: [0.1, 0.1, 0.4, 0.5], message: null, similar: [{ label: "Similar", similarity: 0.6, product: product("p1") }, { label: "Similar", similarity: 0.5, product: product("p1") }] },
      { label: "glasses", category: "eyewear", detection_confidence: 0.8, box: [0.5, 0.5, 0.2, 0.2], message: "Nothing close in the catalogue.", similar: [] },
    ],
  });
  it("one item per detected object, products de-duplicated, bad boxes dropped, never Exact", () => {
    const items = discoverItems(s);
    expect(items.map((i) => i.id)).toEqual(["detected-0", "detected-1"]);
    expect(items[0]!.similar.map((p) => p.id)).toEqual(["p1"]);
    expect(items[0]!.box).toEqual([0.1, 0.1, 0.4, 0.5]);
    expect(items[1]!.box).toBeNull();
    expect(items[1]!.message).toBe("Nothing close in the catalogue.");
  });
  it("the first item with products is shown first; a chosen one wins", () => {
    const items = discoverItems(s);
    expect(pickDiscoverItem(items)!.id).toBe("detected-0");
    expect(pickDiscoverItem(items, "detected-1")!.id).toBe("detected-1");
    expect(pickDiscoverItem([], "x")).toBeNull();
  });
  it("local ids are not UUIDs, so they are never sent as event ids", () => {
    expect(isUuid("detected-0")).toBe(false);
    expect(isUuid("region-3")).toBe(false);
    expect(isUuid("11111111-1111-4111-8111-111111111111")).toBe(true);
  });
  it("an area the viewer drew becomes a selectable object with Similar only", () => {
    const it = regionItem({ label: "shirt", category: "tops", message: null, similar: [{ label: "Similar", similarity: 0.7, product: product("p2") }] }, [0.1, 0.1, 0.5, 0.5], "file:///c.jpg", "Your selection", "region-9");
    expect(it).toMatchObject({ id: "region-9", label: "Your selection", mine: true, box: [0.1, 0.1, 0.5, 0.5] });
    const o = regionAsObject(it);
    expect(o).toMatchObject({ instance_id: "region-9", exact: null, brand_known: null, crop_url: "file:///c.jpg" });
    expect(o.similar.map((x) => x.product.id)).toEqual(["p2"]);
  });
});
