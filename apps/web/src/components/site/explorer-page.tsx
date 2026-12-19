import Link from "next/link";
import type { ReactNode } from "react";
import { type EpisodeDetail, type ID } from "@sceneseen/api-client";
import { EmptyState as Empty } from "@/components/site/sections";
import { PUBLIC_API } from "@/lib/config";
import { getShow } from "@/lib/site/data";
import { epLabel, epName, showTitle } from "@/lib/site/format";
import { makeT, type Lang } from "@/lib/site/i18n";
import { SceneExplorer } from "./scene-explorer";

/** Shared by the episode page and the scene page: a cinematic header, then the picture beside its products. */
export async function ExplorerPage({ ep, lang, sceneId, title, sub }: { ep: EpisodeDetail; lang: Lang; sceneId?: ID; title: string; sub?: ReactNode }) {
  const t = makeT(lang);
  const showName = showTitle(ep.show, lang);
  const detail = await getShow(ep.show.slug);
  const series = (detail?.seasons.flatMap((s) => s.episodes) ?? []).map((e) => ({ id: e.id, label: epName(e, t), thumb: e.thumb_url, line: t("shows.counts", { scenes: e.counts.scenes, exact: e.counts.exact }) }));
  const first = ep.scenes.find((s) => s.exact_count > 0) ?? ep.scenes[0];
  return (
    <>
      <header className="wrap-wide grid gap-0.5 pb-3 pt-3 sm:gap-1 sm:pb-4 sm:pt-6">
        <p className="text-sm text-muted"><Link href={`/shows/${ep.show.slug}`} className="font-semibold text-text hover:underline">{showName}</Link>{" · "}<Link href={`/episodes/${ep.id}`} className="hover:underline">{epLabel(ep, t)}</Link></p>
        <h1 className="title text-xl sm:text-3xl">{title}</h1>
      </header>
      {ep.scenes.length === 0 || !first ? <div className="wrap pb-16"><Empty title={t("ep.noScenes")} /></div> : (
        <SceneExplorer lang={lang} api={PUBLIC_API} show={showName} ep={{ id: ep.id, label: epName(ep, t) }} scenes={ep.scenes} duration={ep.duration} initialSceneId={sceneId ?? first.id} series={series} seriesHref={`/shows/${ep.show.slug}`} seriesName={showName} />
      )}
      {sub && <div className="wrap pb-6">{sub}</div>}
    </>
  );
}
