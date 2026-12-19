import { render, screen } from "@testing-library/react-native";
import type { Scan } from "@sceneseen/api-client";
import { paneState } from "@sceneseen/design-tokens/panes";
import { isPending, paneFor, type Phase } from "../src/lib/scanPhase";
import { settle } from "../src/features/ResultsSheet";
import { ResultsSheet } from "../src/features/ResultsSheet";
import { lensGeometry, pictureRect } from "../src/features/lens/geometry";
import { markGeometry } from "../src/components/BrandMark";
import { Text } from "react-native";
import { scan } from "./fixtures";

const sc = (o: Partial<Scan>): Scan => scan(o);
describe("gold sweep only while the request runs", () => {
  const phases: Phase[] = [
    { kind: "live" }, { kind: "searching", uri: "u", source: "camera" },
    { kind: "result", uri: "u", scan: sc({}) }, { kind: "result", uri: "u", scan: sc({ outcome: "unknown" }) }, { kind: "failed", uri: "u", source: "camera", status: 0, message: "x" },
  ];
  it("`searching` is the pane state of exactly one phase", () => {
    expect(phases.filter((p) => paneFor(p) === "searching")).toEqual([phases[1]]);
    expect(phases.filter(isPending)).toEqual([phases[1]]);
  });
  it("found only with a real box; unknown and failed relax", () => {
    expect(paneFor(phases[2]!, { hasBox: true })).toBe("found");
    expect(paneFor(phases[2]!)).toBe("viewfinder");
    expect(paneFor(phases[3]!)).toBe("unknown");
    expect(paneFor(phases[4]!)).toBe("unknown");
  });
  it("the sweep pane is a narrow bar inside the frame", () => {
    const f = { x: 24, y: 100, w: 342, h: 192 };
    const p = paneState("searching", { W: 390, H: 844, frame: f, capture: { x: 0, y: 0, d: 56 }, t: 0.5 });
    expect(p.gold.w).toBeLessThan(f.w * 0.05);
    expect(p.gold.x).toBeGreaterThan(f.x); expect(p.gold.x + p.gold.w).toBeLessThan(f.x + f.w);
  });
});

describe("results sheet", () => {
  const d = { hidden: 844, half: 354, full: 103 };
  it("settles on the nearest detent, and a flick goes further than a drag", () => {
    expect(settle(360, 0, d)).toBe("half");
    expect(settle(300, -50, d)).toBe("half");
    expect(settle(300, -1500, d)).toBe("full");
    expect(settle(400, 3000, d)).toBe("hidden");
    expect(settle(110, 0, d)).toBe("full");
  });
  it("is closed to touches when hidden and has an accessible resize and close", async () => {
    const y = { value: 844 } as never;
    const { rerender } = await render(<ResultsSheet y={y} detents={d} open={false} onClose={() => {}} reduced label="Results"><Text>content</Text></ResultsSheet>);
    expect(screen.getByTestId("results-sheet").props.pointerEvents).toBe("none");
    await rerender(<ResultsSheet y={y} detents={d} open onClose={() => {}} reduced label="Results"><Text>content</Text></ResultsSheet>);
    expect(screen.getByTestId("results-sheet").props.pointerEvents).toBe("auto");
    expect(screen.getByRole("button", { name: "Close results" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Resize results" })).toBeTruthy();
  });
  it("the captured picture sits in the viewfinder frame while hidden and rises above the sheet", () => {
    const g = lensGeometry({ W: 390, H: 844, top: 47, bottom: 34 });
    const at = pictureRect(g.detents.hidden, g);
    expect(at).toMatchObject({ x: g.frame.x, y: g.frame.y, w: g.frame.w, h: g.frame.h });
    const half = pictureRect(g.detents.half, g);
    expect(half.y).toBe(g.resultFrame.y);
    expect(half.y + half.h).toBe(g.detents.half - 12);
    expect(pictureRect(g.detents.full, g).opacity).toBe(0);
    // while the request runs the still has grown to ~60% of the height, full width
    const grown = pictureRect(g.detents.hidden, g, 1);
    expect(grown).toMatchObject({ x: 0, w: 390 }); expect(grown.h).toBeCloseTo(844 * 0.6, -1);
  });
});

describe("brand mark geometry", () => {
  it("is the token geometry: panes 34 : 8 : 58, height 74/118, corner 14/118", () => {
    const g = markGeometry(118);
    expect(g.height).toBe(74); expect(g.r).toBe(14);
    expect(g.gold.width).toBeCloseTo(40.12); expect(g.pane.left).toBeCloseTo(49.56); expect(g.pane.width).toBeCloseTo(68.44);
    expect(g.pane.left - (g.gold.left + g.gold.width)).toBeCloseTo(9.44);
  });
});
