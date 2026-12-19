/** What may be drawn over the paused video. The analysed frame of a shot is its middle, so a box is only true there. */
export interface Appearance { id: string; shot_id: string; start: number; end: number; box: number[]; observed: boolean }
export interface PlayState { paused: boolean; seeking: boolean; t: number }
export type Overlay = { kind: "box"; box: [number, number, number, number]; occurrence: string } | { kind: "repeat"; occurrence: string } | null;

/** The shot is [start, end). A small tolerance keeps a seek to the exact edge inside. */
export const inShot = (a: Pick<Appearance, "start" | "end">, t: number) => t >= a.start - 0.04 && t < a.end + 0.04;
export const middleOf = (a: Pick<Appearance, "start" | "end">) => (a.start + a.end) / 2;

/** The appearance to show when an object is chosen: the first one a detector really saw, otherwise the first one. */
export function bestAppearance<T extends Pick<Appearance, "observed" | "start">>(list: T[]): T | null {
  const sorted = [...list].sort((a, b) => a.start - b.start);
  return sorted.find((o) => o.observed) ?? sorted[0] ?? null;
}
/** A box only while paused, after any seek has landed, inside the shot of an appearance. Unobserved appearances never get a box. */
export function overlayFor(list: Appearance[], s: PlayState): Overlay {
  if (!s.paused || s.seeking) return null;
  const hit = list.find((o) => inShot(o, s.t) && o.observed) ?? list.find((o) => inShot(o, s.t));
  if (!hit) return null;
  if (!hit.observed) return { kind: "repeat", occurrence: hit.id };
  const b = hit.box;
  return b.length === 4 ? { kind: "box", box: [b[0], b[1], b[2], b[3]], occurrence: hit.id } : null;
}
