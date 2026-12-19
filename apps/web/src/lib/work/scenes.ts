export interface SceneLike { id: string; number: number; title: string; start: number; end: number }
export interface ObjectLike { label: string; first_seen: number | null }
/** A scene's own title, else "Scene 2 · Black jacket" from the first object that appears in it, else "Scene 2". */
export function sceneLabel(s: SceneLike, objs: ObjectLike[]): string {
  if (s.title.trim()) return `Scene ${s.number} · ${s.title.trim()}`;
  const first = objs.filter((o) => o.first_seen !== null && o.first_seen >= s.start - 0.05 && o.first_seen < s.end).sort((a, b) => (a.first_seen ?? 0) - (b.first_seen ?? 0))[0];
  return first ? `Scene ${s.number} · ${first.label}` : `Scene ${s.number}`;
}
export const sceneNames = (scenes: SceneLike[], objs: ObjectLike[]) => new Map(scenes.map((s) => [s.id, sceneLabel(s, objs)]));
