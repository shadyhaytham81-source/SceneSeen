import type { ID, Scene, SceneObject } from "@sceneseen/api-client";
import { makeT, type Lang } from "@/lib/site/i18n";
import { ObjectBlock, type ObjCtx } from "./object-block";

/** A plain list of the objects in a scene (used where there is no picture to point at, e.g. scan results). Exact objects first, then the rest. */
export function SceneObjects({ objects, lang, episodeId, sceneId, ctx, api = "", selected, onSelect }: { objects: SceneObject[]; lang: Lang; episodeId: ID; sceneId: ID; ctx?: ObjCtx; api?: string; selected?: string | null; onSelect?: (id: string) => void }) {
  const t = makeT(lang);
  if (!objects.length) return <p className="text-muted">{t("ep.nothing")}</p>;
  const rank = (o: SceneObject) => (o.exact ? 0 : o.brand_known ? 1 : o.similar.length ? 2 : 3);
  const sorted = [...objects].sort((a, b) => rank(a) - rank(b));
  return <div className="grid gap-8">{sorted.map((o) => <ObjectBlock key={o.instance_id} o={o} lang={lang} episodeId={episodeId} sceneId={sceneId} ctx={ctx ?? { show: "", ep: "" }} api={api} selected={selected === o.instance_id} onSelect={onSelect} />)}</div>;
}
export const sceneCounts = (s: Pick<Scene, "exact_count" | "similar_count">, t: ReturnType<typeof makeT>) => t("ep.itemsCount", { exact: s.exact_count, similar: s.similar_count });
