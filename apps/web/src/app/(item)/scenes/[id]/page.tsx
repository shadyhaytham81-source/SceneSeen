import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ExplorerPage } from "@/components/site/explorer-page";
import { getEpisode, getScene } from "@/lib/site/data";
import { getT } from "@/lib/site/lang";
import { epName, showTitle } from "@/lib/site/format";

type P = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { lang, t } = await getT();
  const s = await getScene((await params).id);
  if (!s) return { title: "404" };
  const title = `${s.title || t("ep.scene", { n: s.number })} · ${showTitle(s.show, lang)}`;
  return { title, description: t("ep.fromEpisode", { show: showTitle(s.show, lang), ep: epName(s.episode, t) }), openGraph: { title, images: s.thumb_url ? [s.thumb_url] : undefined } };
}
export default async function ScenePage({ params }: P) {
  const { lang, t } = await getT();
  const s = await getScene((await params).id);
  if (!s) notFound();
  const ep = await getEpisode(s.episode.id);
  if (!ep) notFound();
  return <ExplorerPage ep={ep} lang={lang} sceneId={s.id} title={s.title || t("ep.scene", { n: s.number })} />;
}
