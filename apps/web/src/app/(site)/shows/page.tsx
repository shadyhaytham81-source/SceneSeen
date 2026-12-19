import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight } from "lucide-react";
import { EmptyState, PageHead, ShowGrid } from "@/components/site/sections";
import { Frame } from "@/components/site/frame";
import { publicApi } from "@/lib/server-api";
import { getT } from "@/lib/site/lang";
import { showTitle } from "@/lib/site/format";

export const generateMetadata = async (): Promise<Metadata> => { const { t } = await getT(); return { title: t("shows.title"), description: t("shows.lead") }; };
export default async function Shows() {
  const { lang, t } = await getT();
  const { items } = await publicApi.discover.shows({ limit: 60 });
  return (
    <>
      <PageHead title={t("shows.title")} />
      <div className="wrap pb-10 pt-6">
        {items.length === 0 ? <EmptyState title={t("shows.empty")}>{t("shows.emptyBody")}</EmptyState>
          : items.length > 4 ? <ShowGrid items={items} lang={lang} />
          : <ul className="grid gap-16">{items.map((s, i) => (
            <li key={s.id} className={`panes !items-center`}>
              <div className={`grid gap-4 ${i % 2 ? "lg:order-2" : ""}`}>
                <p className="kicker">{s.kind === "movie" ? t("shows.movie") : t("shows.series")}{s.year ? ` · ${s.year}` : ""}</p>
                <h2 className="display text-[clamp(2rem,5vw,4rem)]"><Link href={`/shows/${s.slug}`} className="hover:underline">{showTitle(s, lang)}</Link></h2>
                <p className="max-w-[44ch] text-muted"><bdi>{s.synopsis}</bdi></p>
                <Link href={`/shows/${s.slug}`} className="btn-quiet justify-self-start">{t("scope.allEps")}<ArrowRight aria-hidden className="size-4 rtl:rotate-180" /></Link>
              </div>
              <Frame src={s.poster_url} alt="" ratio="poster" noImage={showTitle(s, lang)} className={`max-w-[17rem] ${i % 2 ? "lg:order-1 lg:justify-self-end" : ""}`} />
            </li>))}</ul>}
      </div>
    </>
  );
}
