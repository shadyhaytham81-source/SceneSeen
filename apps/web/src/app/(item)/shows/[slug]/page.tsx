import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { timecode } from "@sceneseen/api-client";
import { EmptyState as Empty } from "@/components/site/sections";
import { Credits } from "@/components/site/credits";
import { Frame } from "@/components/site/frame";
import { getShow } from "@/lib/site/data";
import { getT } from "@/lib/site/lang";
import { epName, showTitle } from "@/lib/site/format";

type P = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const { lang } = await getT();
  const s = await getShow((await params).slug);
  if (!s) return { title: "404" };
  const title = showTitle(s, lang);
  return { title, description: s.synopsis.slice(0, 200), openGraph: { title, description: s.synopsis.slice(0, 200), images: s.poster_url ? [s.poster_url] : undefined } };
}
export default async function ShowPage({ params }: P) {
  const { lang, t } = await getT();
  const show = await getShow((await params).slug);
  if (!show) notFound();
  const title = showTitle(show, lang);
  const eps = show.seasons.flatMap((s) => s.episodes);
  const lead = eps.find((e) => e.thumb_url)?.thumb_url ?? null;
  return (
    <>
      <header className="wrap panes !items-end pb-4 pt-8 sm:pt-12">
        <div className="grid content-end gap-5">
          <p className="kicker">{show.kind === "movie" ? t("shows.movie") : t("shows.series")}{show.year ? ` · ${show.year}` : ""}</p>
          <h1 className="display text-[clamp(2.5rem,7vw,5.5rem)]">{title}</h1>
          <p className="max-w-prose text-lg text-muted"><bdi>{show.synopsis}</bdi></p>
          <Credits text={show.credit} lang={lang} />
        </div>
        <Frame src={lead ?? show.poster_url} alt={title} priority noImage={title} className="max-w-[40rem] lg:justify-self-end" />
      </header>
      <div className="wrap grid gap-16 pb-16 pt-12">
        {eps.length === 0 ? <Empty title={t("shows.noEpisodes")} /> : show.seasons.map((s) => (
          <section key={s.number} aria-labelledby={`s${s.number}`} className="grid gap-6">
            <h2 id={`s${s.number}`} className="title text-2xl">{t("shows.season", { n: s.number })}</h2>
            <ul className="grid gap-x-6 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
              {s.episodes.map((e, i) => (
                <li key={e.id} className="reveal relative grid gap-2.5" style={{ "--i": i } as React.CSSProperties}>
                  <Frame src={e.thumb_url} alt="" tc={e.duration ? timecode(e.duration) : undefined} noImage={title} />
                  <h3 className="font-bold"><Link href={`/episodes/${e.id}`} className="after:absolute after:inset-0 after:content-['']">{epName(e, t)}</Link></h3>
                  <p className="text-sm text-muted">{t("shows.counts", { scenes: e.counts.scenes, exact: e.counts.exact })}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
        <p className="text-sm text-muted">{t("shows.watchNote")}</p>
      </div>
    </>
  );
}
