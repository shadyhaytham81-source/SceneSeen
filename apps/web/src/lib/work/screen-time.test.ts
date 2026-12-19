import { describe, expect, it } from "vitest";
import type { Instance, Timeline } from "@sceneseen/api-client";
import { clock, mergeIntervals, onScreen, screenTime, totalOf } from "./screen-time";

const shot = (id: string, start: number, end: number): Timeline["shots"][number] => ({ id, index: 0, scene_id: null, start, end, unique_group: null, is_representative: true, thumb_url: null });
const obj = (id: string, shot_ids: string[], review: Instance["review"] = "confirmed", placement: Instance["placement"] = null) =>
  ({ id, label: id, review, shot_ids, placement, crop_url: null }) as unknown as Instance;

describe("screen time", () => {
  it("merges overlaps and keeps gaps out", () => {
    expect(mergeIntervals([[10, 12], [0, 4], [3, 5], [5, 6]])).toEqual([[0, 6], [10, 12]]);
    expect(totalOf([[0, 4], [10, 12]])).toBe(6);              // not 12: the 4..10 gap is not screen time
    expect(totalOf([[0, 4], [0, 4]])).toBe(4);                // the same interval twice counts once
    expect(totalOf([[5, 5], [7, 3], [NaN, 2]])).toBe(0);      // empty, reversed and broken intervals are ignored
  });

  it("adds an object's shots, not the span from first to last appearance", () => {
    const shots = [shot("a", 0, 4), shot("b", 4, 9), shot("c", 20, 23), shot("d", 40, 50)];
    const r = screenTime([obj("Jacket", ["a", "b", "c"]), obj("Sofa", ["d"], "suggested")], shots, 60);
    const jacket = r.rows.find((x) => x.id === "Jacket")!;
    expect(jacket.seconds).toBe(12);                          // 0..9 joined + 20..23; first..last would be 23
    expect(jacket.spans).toEqual([[0, 9], [20, 23]]);
    expect(jacket.first).toBe(0);
    expect(jacket.appearances).toBe(3);
    expect(r.any).toBe(22);
    expect(r.share).toBeCloseTo(22 / 60);
  });

  it("leaves out removed and not-commercial objects and unknown shots", () => {
    const shots = [shot("a", 0, 4)];
    const r = screenTime([obj("Gone", ["a"], "removed"), obj("Bg", ["a"], "not_commercial"), obj("Lost", ["zz"])], shots, null);
    expect(r.rows).toEqual([]);
    expect(r.share).toBeNull();
  });

  it("time between two objects on screen at once counts once in the total", () => {
    const shots = [shot("a", 0, 10)];
    const r = screenTime([obj("Tee", ["a"]), obj("Jacket", ["a"])], shots, 20);
    expect(r.rows.map((x) => x.seconds)).toEqual([10, 10]);
    expect(r.any).toBe(10);
  });

  it("names an approved product only", () => {
    const p = (status: string) => ({ status, product: { id: "p", title: "Field Jacket" }, brand: "Kanaba" }) as unknown as Instance["placement"];
    const shots = [shot("a", 0, 1)];
    expect(screenTime([obj("x", ["a"], "confirmed", p("approved"))], shots, 1).rows[0].product).toBe("Field Jacket");
    expect(screenTime([obj("x", ["a"], "confirmed", p("pending"))], shots, 1).rows[0].product).toBeNull();
  });

  it("formats", () => {
    expect(clock(67.9)).toBe("1:07");
    expect(clock(3725)).toBe("1:02:05");
    expect(onScreen(4.24)).toBe("4.2 s");
    expect(onScreen(4)).toBe("4 s");
    expect(onScreen(65)).toBe("1 min 05 s");
  });
});
