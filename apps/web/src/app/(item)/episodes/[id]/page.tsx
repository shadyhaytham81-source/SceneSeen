import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Credits } from "@/components/site/credits";
import { ExplorerPage } from "@/components/site/explorer-page";
import { getEpisode } from "@/lib/site/data";
import { getT } from "@/lib/site/lang";
import { epName, showTitle } from "@/lib/site/format";

type P = { params: Promise<{ id: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { lang, t } = await getT();
  const e = await getEpisode((await params).id);
  if (!e) return { title: "404" };
  const title = `${showTitle(e.show, lang)}, ${epName(e, t)}`;
  const description = t("shows.counts", { scenes: e.scenes.length, exact: e.scenes.reduce((n, s) => n + s.exact_count, 0) });
  const img = e.scenes[0]?.thumb_url ?? e.show.poster_url;
  return { title, description, openGraph: { title, description, images: img ? [img] : undefined } };
}
export default async function EpisodePage({ params }: P) {
  const { lang, t } = await getT();
  const ep = await getEpisode((await params).id);
  if (!ep) notFound();
  return <ExplorerPage ep={ep} lang={lang} title={ep.title || showTitle(ep.show, lang)} sub={<Credits text={ep.show.credit} lang={lang} />} />;
}
