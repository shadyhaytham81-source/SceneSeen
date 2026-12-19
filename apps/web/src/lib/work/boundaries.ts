import type { Timeline } from "@sceneseen/api-client";

type SceneT = Pick<Timeline["scenes"][number], "start" | "end" | "number">;
type ShotT = Pick<Timeline["shots"][number], "start" | "end">;
const eq = (a: number, b: number) => Math.abs(a - b) < 0.05;

/** Scene boundaries are the starts of every scene except the first. */
export const boundariesOf = (scenes: Pick<SceneT, "start">[]): number[] => scenes.slice(1).map((s) => s.start);
/** Shot cuts a boundary may sit on: the start of every shot except the first. */
export const cutsOf = (shots: Pick<ShotT, "start">[]): number[] => shots.slice(1).map((s) => s.start);
export const hasBoundary = (b: number[], t: number) => b.some((x) => eq(x, t));
export const addBoundary = (b: number[], t: number): number[] => (hasBoundary(b, t) ? b : [...b, t].sort((x, y) => x - y));
export const removeBoundary = (b: number[], t: number): number[] => b.filter((x) => !eq(x, t));
export const toggleBoundary = (b: number[], t: number) => (hasBoundary(b, t) ? removeBoundary(b, t) : addBoundary(b, t));
export const nearestCut = (cuts: number[], t: number): number | null => (cuts.length ? cuts.reduce((best, c) => (Math.abs(c - t) < Math.abs(best - t) ? c : best)) : null);
export const sameBoundaries = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => eq(x, b[i]));
export function at<T extends { start: number; end: number }>(list: T[], t: number): T | null {
  return list.find((x) => t >= x.start && t < x.end) ?? (list.length && t >= list[list.length - 1].end ? list[list.length - 1] : null);
}
