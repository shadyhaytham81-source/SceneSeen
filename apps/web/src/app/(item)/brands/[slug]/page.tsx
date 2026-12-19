import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ArrowRight, ArrowUpRight, ChevronRight, Settings2 } from "lucide-react";
import type { Product } from "@sceneseen/api-client";
import { cx } from "@/components/ui";
import { CollectionCard, HeroCard, MomentCard, StatusLine } from "@/components/site/brands/parts";
import { getBrand } from "@/lib/site/data";
import { getMe, getMyBrandIds, publicApi } from "@/lib/server-api";
import { getT } from "@/lib/site/lang";
import { clean, epLabel, showTitle } from "@/lib/site/format";

type P = { params: Promise<{ slug: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
export async function generateMetadata({ params }: P): Promise<Metadata> {
  const b = await getBrand((await params).slug);
  return b ? { title: b.name, description: b.description.slice(0, 200) || undefined } : { title: "404" };
}

const host = (u: string) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return u; } };

export default async function BrandPage({ params, searchParams }: P) {
  const { lang, t } = await getT();
  const slug = (await params).slug;
  const data = await getBrand(slug);
  if (!data) notFound();
  const b = { ...data, appearances: data.appearances ?? [], similar_on_screen: data.similar_on_screen ?? [], focus: data.focus ?? [] };
  const seenOnly = clean((await searchParams).f) === "seen";
  const products = await publicApi.discover.products({ brand: b.slug, limit: 24 });
  const onScreen = new Map<string, Product>(b.appearances.map((a) => [a.product.id, a.product]));
  const grid = seenOnly ? [...onScreen.values()] : products.items;
  const canManage = (await getMe()) ? (await getMyBrandIds()).has(b.id) : false;

  // Hero: verified frames first; catalogue photos fill the rest until the brand has them.
  const hero = [
    ...b.appearances.filter((a, i, all) => all.findIndex((x) => x.frame_url === a.frame_url) === i).slice(0, 2).map((a) => ({ key: `a${a.product.id}${a.episode.id}`, src: a.frame_url, box: a.box, href: `/products/${a.product.id}?e=${a.episode.id}&l=exact`,
      kicker: `${t("brands.hero.onScreen")} · ${showTitle(a.show, lang)} ${epLabel(a.episode, t)}`, title: a.product.title })),
    ...products.items.filter((p) => p.image_url && !onScreen.has(p.id)).map((p) => ({ key: p.id, src: p.image_url, box: null, href: `/products/${p.id}`,
      kicker: t("brands.hero.catalogue"), title: p.title })),
  ].slice(0, 2);

  return (
    <div className="wrap grid gap-16 pb-20 pt-6 sm:gap-20">
      <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-xs text-muted">
        <Link href="/brands" className="hover:text-text">{t("brands.title")}</Link><ChevronRight aria-hidden className="size-3.5 rtl:rotate-180" /><span aria-current="page" className="text-text">{b.name}</span>
      </nav>

      <section className="-mt-6 grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:items-center lg:gap-14">
        <div className="grid content-center gap-6">
          <span className={cx("inline-flex justify-self-start rounded-full border px-3 py-1.5", b.status === "partner" ? "border-gold/50" : "border-hair")}>
            {b.status && <StatusLine status={b.status} lang={lang} />}
          </span>
          <div className="grid gap-4">
            <h1 className="display text-[clamp(2.5rem,6vw,4.75rem)] uppercase">{b.name}</h1>
            <p className="max-w-lg text-muted"><span dir="auto">{b.description || (b.status ? t(`brands.st.${b.status}Note`) : "")}</span>{b.focus.length > 0 && <><br /><span dir="auto" className="text-text/80">{b.focus.join(" · ")}</span></>}</p>
          </div>
          <dl className="grid grid-cols-3 gap-4 border-t border-hair pt-5 sm:max-w-lg">
            <div className="grid gap-1"><dt className="order-2 text-xs text-muted">{t("brands.stat.products")}</dt><dd className="num text-2xl font-semibold">{b.product_count}</dd></div>
            <div className="grid gap-1"><dt className="order-2 text-xs text-muted">{t("brands.stat.onScreen")}</dt>
              <dd className={cx("num text-2xl font-semibold", !b.on_screen?.products && "text-muted")}>{b.on_screen?.products || "—"}</dd></div>
            <div className="grid gap-1"><dt className="order-2 text-xs text-muted">{t("brands.stat.store")}</dt>
              <dd className="min-w-0 text-base font-semibold">{b.website
                ? <a href={b.website} target="_blank" rel="noopener nofollow" className="inline-flex max-w-full items-center gap-1 text-gold hover:underline"><span className="truncate">{host(b.website)}</span><ArrowUpRight aria-hidden className="size-4 shrink-0" /></a>
                : <span className="text-muted">—</span>}</dd></div>
          </dl>
          {canManage && <Link href={`/business/${b.id}`} className="inline-flex min-h-11 items-center gap-2 justify-self-start rounded-full border border-gold/50 px-4 text-sm text-gold hover:bg-gold-deep"><Settings2 aria-hidden className="size-4" />{t("brands.manage")}</Link>}
        </div>
        {hero.length > 0 && (
          <div className={cx("grid gap-4", hero.length === 2 ? "grid-cols-2" : "grid-cols-1")}>
            {hero.map(({ key, ...h }, i) => <HeroCard key={key} {...h} className={cx("aspect-[4/5]", i === 1 && "lg:mt-10")} />)}
          </div>
        )}
      </section>

      <section aria-labelledby="seen" className="grid gap-6">
        <div><h2 id="seen" className="title text-2xl sm:text-3xl">{t("brands.seen.title")}</h2><p className="mt-1 text-muted">{t("brands.seen.lead")}</p></div>
        {b.appearances.length > 0
          ? <ul className="hscroll !gap-6" tabIndex={0} aria-labelledby="seen">{b.appearances.map((a) => <li key={a.product.id + a.episode.id}><MomentCard m={a} kind="exact" seconds={a.seconds} lang={lang} /></li>)}</ul>
          : (
            <div className="grid gap-4 rounded-[20px] border border-dashed border-hair p-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-6 sm:p-8">
              <div aria-hidden className="relative hidden aspect-video w-48 overflow-hidden rounded-[12px] bg-surface sm:block">
                <span className="absolute inset-[22%_30%] rounded-[8px] border-2 border-dashed border-gold/50" />
              </div>
              <div className="grid gap-1.5"><p className="font-semibold">{t("brands.seen.emptyT")}</p><p className="max-w-xl text-sm text-muted">{t("brands.seen.empty", { brand: b.name })}</p></div>
            </div>
          )}
      </section>

      {b.similar_on_screen.length > 0 && (
        <section aria-labelledby="sim" className="grid gap-6">
          <div><h2 id="sim" className="title text-2xl sm:text-3xl">{t("brands.sim.title")}</h2><p className="mt-1 max-w-2xl text-muted">{t("brands.sim.lead")}</p></div>
          <ul className="hscroll !gap-6" tabIndex={0} aria-labelledby="sim">{b.similar_on_screen.map((a) => <li key={a.product.id}><MomentCard m={a} kind="similar" lang={lang} /></li>)}</ul>
        </section>
      )}

      <section aria-labelledby="coll" className="grid gap-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div><h2 id="coll" className="title text-2xl sm:text-3xl">{t("brands.coll.title")}</h2><p className="mt-1 text-muted">{t("brands.coll.lead")}</p></div>
          <nav aria-label={t("brands.filters")} className="flex gap-2">
            {([["all", t("brands.coll.all", { n: b.product_count })], ["seen", t("brands.coll.seen", { n: onScreen.size })]] as const).map(([k, label]) => (
              <Link key={k} href={k === "seen" ? `/brands/${b.slug}?f=seen#coll` : `/brands/${b.slug}#coll`} scroll={false} aria-current={(k === "seen") === seenOnly ? "page" : undefined}
                className={cx("inline-flex min-h-9 items-center rounded-full border px-3.5 text-xs font-semibold transition-colors",
                  (k === "seen") === seenOnly ? "border-gold bg-gold text-gold-ink" : "border-hair text-muted hover:border-white/30 hover:text-text")}>{label}</Link>
            ))}
          </nav>
        </div>
        {grid.length > 0
          ? <div className="grid grid-cols-2 gap-x-4 gap-y-10 sm:grid-cols-3 lg:grid-cols-4">{grid.map((p, i) => <CollectionCard key={p.id} p={p} lang={lang} onScreen={onScreen.has(p.id)} index={i} />)}</div>
          : <p className="rounded-[20px] border border-dashed border-hair p-6 text-muted">{seenOnly ? t("brands.coll.emptySeen") : t("brands.noProducts")}</p>}
        {!seenOnly && b.product_count > products.items.length && (
          <Link href={`/discover?brand=${b.slug}`} className="inline-flex min-h-11 items-center gap-1.5 justify-self-start font-semibold text-gold hover:underline">
            {t("brands.coll.more", { n: b.product_count })}<ArrowRight aria-hidden className="size-4 rtl:rotate-180" /></Link>
        )}
      </section>
    </div>
  );
}
