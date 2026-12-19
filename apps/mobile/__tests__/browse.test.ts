import { filterByKind, hotspotRect, kindsOf, mergeGroups, productsOf, sceneFrame, timelineSegments } from "../src/lib/browse";
import { kindOf } from "../src/lib/kinds";
import { exact, obj, product } from "./fixtures";

const spot = (frame: string, box: [number, number, number, number]) => ({ frame_url: frame, time: 1, box });

describe("hotspot geometry", () => {
  it("maps fractions to pixels", () => {
    expect(hotspotRect([0.25, 0.25, 0.75, 0.75], 400, 200)).toEqual({ left: 100, top: 50, width: 200, height: 100 });
  });
  it("grows tiny boxes to a 44pt target around the same centre and keeps them inside the frame", () => {
    const r = hotspotRect([0.5, 0.5, 0.52, 0.53], 400, 200);
    expect(r.width).toBe(44); expect(r.height).toBe(44);
    expect(r.left + r.width / 2).toBeCloseTo(204, 0);
    const edge = hotspotRect([0.98, 0.98, 1, 1], 400, 200);
    expect(edge.left + edge.width).toBeLessThanOrEqual(400); expect(edge.top + edge.height).toBeLessThanOrEqual(200);
  });
});

describe("scene frame", () => {
  it("uses real spots only, from the frame that carries the most objects, ignoring bad boxes", () => {
    const objs = [obj("a", { spots: [spot("f1", [0.1, 0.1, 0.4, 0.5])] }), obj("b", { spots: [spot("f1", [0.5, 0.2, 0.9, 0.9])] }), obj("c", { spots: [spot("f2", [0.1, 0.1, 0.3, 0.3])] }), obj("d", { spots: [spot("f2", [0.5, 0.5, 0.4, 0.4])] })];
    const f = sceneFrame(objs)!;
    expect(f.frameUrl).toBe("f1"); expect(f.hotspots.map((h) => h.id)).toEqual(["a", "b"]);
    expect(sceneFrame(objs, "c")!.frameUrl).toBe("f2");
    expect(sceneFrame(objs, "c")!.hotspots.map((h) => h.id)).toEqual(["c"]);
  });
  it("draws nothing when no coordinates exist", () => expect(sceneFrame([obj("a")])).toBeNull());
});

describe("kind filter and scopes", () => {
  const objs = [obj("a", { label: "Grey shirt", similar: [{ label: "Similar", similarity: 1, product: product("1") }] }), obj("b", { label: "White t-shirt", similar: [{ label: "Similar", similarity: 1, product: product("2") }] }), obj("c", { label: "Black jacket", similar: [{ label: "Similar", similarity: 1, product: product("3") }] })];
  it("groups by what the object is, only kinds that are present, most common first", () => {
    expect(kindsOf(productsOf(objs))).toEqual([{ id: "top", count: 2 }, { id: "jacket", count: 1 }]);
  });
  it("hides the filter when there are fewer than two kinds", () => expect(kindsOf(productsOf(objs.slice(0, 2)))).toEqual([]));
  it("filters, and null means all", () => {
    const g = productsOf(objs);
    expect(filterByKind(g, "jacket").map((p) => p.id)).toEqual(["3"]);
    expect(filterByKind(g, null)).toHaveLength(3);
  });
  it("kindOf ignores colours and knows the common nouns", () => {
    expect(kindOf("Black sunglasses")).toBe("sunglasses"); expect(kindOf("White T-shirt")).toBe("top"); expect(kindOf("Sofa")).toBe("home"); expect(kindOf("Lucky umbrella")).toBe("umbrella");
  });
  it("Exact products come first and a product never appears as both", () => {
    const p1 = product("p1"), p2 = product("p2");
    const g = productsOf([obj("o", { exact: exact(p1), similar: [{ label: "Similar", similarity: 0.5, product: p1 }, { label: "Similar", similarity: 0.4, product: p2 }] })]);
    expect(g.products.map((p) => p.id)).toEqual(["p1", "p2"]);
    expect(g.labels).toEqual({ p1: "exact", p2: "similar" });
    const m = mergeGroups([productsOf([obj("x", { similar: [{ label: "Similar", similarity: 1, product: p1 }] })]), g]);
    expect(m.labels.p1).toBe("exact"); expect(m.products.map((p) => p.id)).toEqual(["p1", "p2"]);
  });
  it("timeline segments are proportional to the episode", () => {
    const t = timelineSegments([{ id: "a", start: 0, end: 50 }, { id: "b", start: 50, end: 200 }], 200);
    expect(t).toEqual([{ id: "a", left: 0, width: 0.25 }, { id: "b", left: 0.25, width: 0.75 }]);
  });
});
