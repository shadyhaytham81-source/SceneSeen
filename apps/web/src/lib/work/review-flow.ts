import type { Instance } from "@sceneseen/api-client";

type Obj = Pick<Instance, "id" | "review">;
type Scene = { id: string; remaining?: number | null };

/** After a decision on `current`: the next undecided object in this list (wrapping to ones skipped earlier), else the next scene with work left. */
export function nextUndecided(shown: Obj[], current: string, scenes: Scene[], sceneId?: string): { object?: string; scene?: string } | null {
  const at = shown.findIndex((o) => o.id === current);
  const object = [...shown.slice(at + 1), ...shown.slice(0, Math.max(0, at))].find((o) => o.review === "suggested" && o.id !== current);
  if (object) return { object: object.id };
  if (!sceneId) return null;
  const here = scenes.findIndex((s) => s.id === sceneId);
  const scene = [...scenes.slice(here + 1), ...scenes.slice(0, Math.max(0, here))].find((s) => (s.remaining ?? 0) > 0);
  return scene ? { scene: scene.id } : null;
}
