import Link from "next/link";
import type { Metadata } from "next";
import { Input } from "@/components/ui";
import { EmptyState as Empty } from "@/components/site/sections";
import { Frame } from "@/components/site/frame";
import { epName, showTitle } from "@/lib/site/format";
import { PageHead, Section, ShowGrid } from "@/components/site/sections";
import { ProductGrid } from "@/components/site/product-card";
import { publicApi } from "@/lib/server-api";
import { getT } from "@/lib/site/lang";
import { clean } from "@/lib/site/format";

export const metadata: Metadata = { title: "Search", robots: { index: false } };
export default async function SearchPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { lang, t } = await getT();
  const q = clean((await searchParams).q).trim().slice(0, 80);
  const raw = q ? await publicApi.discover.search(q) : null;
  const r = raw ? { ...raw, episodes: raw.episodes ?? [], shows: raw.shows ?? [], products: raw.products ?? [], brands: raw.brands ?? [] } : null;
  const none = r && !r.episodes.length && !r.shows.length && !r.products.length && !r.brands.length;
  return (
    <>
      <PageHead title={t("search.title")}>
        <form action="/search" role="search" className="flex max-w-xl gap-2">
          <label className="sr-only" htmlFor="q">{t("search.placeholder")}</label>
          <Input id="q" type="search" name="q" defaultValue={q} placeholder={t("search.placeholder")} maxLength={80} />
          <button className="btn-gold px-6">{t("search.go")}</button>
        </form>
      </PageHead>
      <div className="wrap grid gap-12 py-10">
        {!r && <p className="text-muted">{t("search.prompt")}</p>}
        {none && <Empty title={t("search.none", { q })}>{t("search.noneBody")}</Empty>}
        {r && r.episodes.length > 0 && <Section id="e" title={t("search.episodes")}><ul className="grid gap-x-6 gap-y-8 sm:grid-cols-2 lg:grid-cols-3">{r.episodes.map((e) => (
          <li key={e.id} className="relative grid gap-2"><Frame src={e.show.poster_url} alt="" noImage={showTitle(e.show, lang)} /><h3 className="font-bold"><Link href={`/episodes/${e.id}`} className="after:absolute after:inset-0 after:content-['']">{showTitle(e.show, lang)} · {epName(e, t)}</Link></h3></li>))}</ul></Section>}
        {r && r.shows.length > 0 && <Section id="s" title={t("nav.shows")}><ShowGrid items={r.shows} lang={lang} /></Section>}
        {r && r.brands.length > 0 && <Section id="b" title={t("nav.brands")}><ul className="flex flex-wrap gap-2">{r.brands.map((b) => <li key={b.id}><Link className="chip" href={`/brands/${b.slug}`}>{b.name}</Link></li>)}</ul></Section>}
        {r && r.products.length > 0 && <Section id="p" title={t("brands.products")} href={r.product_total > r.products.length ? `/discover?q=${encodeURIComponent(q)}` : undefined} hrefLabel={t("search.moreProducts", { n: r.product_total })}><ProductGrid items={r.products} lang={lang} /></Section>}
      </div>
    </>
  );
}
