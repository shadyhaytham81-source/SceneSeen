import { describe, expect, it } from "vitest";
import { nextUndecided } from "./review-flow";

const o = (id: string, review: "suggested" | "confirmed" | "not_commercial" = "suggested") => ({ id, review });

describe("where review goes after a decision", () => {
  it("takes the next undecided object and skips decided ones", () => {
    expect(nextUndecided([o("a"), o("b", "confirmed"), o("c")], "a", [], "s1")).toEqual({ object: "c" });
  });
  it("returns to an object that was skipped earlier", () => {
    expect(nextUndecided([o("a"), o("b")], "b", [], "s1")).toEqual({ object: "a" });
  });
  it("moves to the next scene with work left, wrapping round", () => {
    const scenes = [{ id: "s1", remaining: 2 }, { id: "s2", remaining: 1 }, { id: "s3", remaining: 0 }];
    expect(nextUndecided([o("a")], "a", scenes, "s2")).toEqual({ scene: "s1" });
  });
  it("stays put when everything is decided", () => {
    expect(nextUndecided([o("a")], "a", [{ id: "s1", remaining: 1 }, { id: "s2", remaining: 0 }], "s1")).toBeNull();
    expect(nextUndecided([o("a")], "a", [{ id: "s2", remaining: 3 }])).toBeNull();
  });
});
