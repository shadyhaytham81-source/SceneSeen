/** Round a maximum up to a "nice" axis value so gridlines fall on readable numbers. */
export function niceMax(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 1;
  const p = 10 ** Math.floor(Math.log10(v)), f = v / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * p;
}
/** Whole-number gridlines only: these charts count events. */
export function ticks(max: number, n = 4): number[] {
  const k = [n, 5, 2, 1].find((c) => Number.isInteger(max / c)) ?? n;
  return Array.from({ length: k + 1 }, (_, i) => (max / k) * i);
}
export interface Box { w: number; h: number; l: number; r: number; t: number; b: number }
/** x for index i of count points; a single point sits in the middle. */
export const xAt = (i: number, count: number, c: Box) => (count <= 1 ? c.l + (c.w - c.l - c.r) / 2 : c.l + ((c.w - c.l - c.r) * i) / (count - 1));
/** y for a value in [0, max]; 0 is the bottom of the plot. */
export const yAt = (v: number, max: number, c: Box) => c.t + (c.h - c.t - c.b) * (1 - (max > 0 ? Math.min(Math.max(v, 0), max) / max : 0));
export function linePath(values: number[], max: number, c: Box): string {
  return values.map((v, i) => `${i ? "L" : "M"}${xAt(i, values.length, c).toFixed(1)} ${yAt(v, max, c).toFixed(1)}`).join(" ");
}
/** Index of the point closest to an x position. */
export function nearestIndex(x: number, count: number, c: Box): number {
  if (count <= 1) return 0;
  const f = (x - c.l) / (c.w - c.l - c.r);
  return Math.min(count - 1, Math.max(0, Math.round(f * (count - 1))));
}

/** A maximum that hugs the data (1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10 times a power of ten), so the line is not squashed at the bottom. */
export function fitMax(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 1;
  if (v <= 4) return Math.ceil(v);
  const p = 10 ** Math.floor(Math.log10(v)), f = v / p;
  return (([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((c) => f <= c + 1e-9) ?? 10)) * p;
}
