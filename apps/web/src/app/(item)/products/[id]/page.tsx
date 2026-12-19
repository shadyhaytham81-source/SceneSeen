import Link from "next/link";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ExternalLink } from "lucide-react";
import { colorName, money, storeLink, timecode, type Label } from "@sceneseen/api-client";
import { Gallery } from "@/components/site/gallery";
import { SaveButton } from "@/components/site/save-button";
import { ExactBadge } from "@/components/site/badges";
import { ProductRow, Section } from "@/components/site/sections";
import { PUBLIC_API, WEB } from "@/lib/config";
import { getEpisode, getProduct } from "@/lib/site/data";
import { Credits } from "@/components/site/credits";
import { VtLink } from "@/components/site/vt-link";
import { HotspotFrame } from "@/components/site/hotspot-frame";
import { getT } from "@/lib/site/lang";
import { epName, clean, showTitle } from "@/lib/site/format";
import { jsonLd } from "@/lib/site/json-ld";

type P = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };
const ctx = async ({ params, searchParams }: P) => {
  const sp = await searchParams; const l = clean(sp.l);
  return getProduct((await params).id, clean(sp.e) || undefined, l === "exact" || l === "similar" ? (l as Label) : undefined);
};
export async function generateMetadata(p: P): Promise<Metadata> {
  const pr = await ctx(p);
  if (!pr) return { title: "404" };
  const description = pr.description.slice(0, 200) || `${pr.title}, ${pr.brand.name}`;
  return { title: `${pr.title}, ${pr.brand.name}`, description, openGraph: { title: pr.title, description, type: "website", images: pr.image_url ? [pr.image_url] : undefined } };
}
export default async function ProductPage(p: P) {
  const { lang, t } = await getT();
  const pr = await ctx(p);
  if (!pr) notFound();
  const sp = await p.searchParams; const e = clean(sp.e) || undefined; const l = clean(sp.l);
  const label = l === "exact" || l === "similar" ? (l as Label) : undefined;
  const buy = storeLink(PUBLIC_API, pr.id, { episode: e, label, surface: "web" });
  const price = money(pr.price, pr.currency, lang);
  const images = pr.images.length ? pr.images : pr.image_url ? [pr.image_url] : [];
  // lead with the scene it was seen in: the real frame, with the real box
  const v0 = pr.verified_in.find((v) => v.episode.id === e) ?? pr.verified_in[0];
  const sceneEp = v0 ? await getEpisode(v0.episode.id) : null;
  let seen: { sceneId: string; n: number; frame: string; time: number; box: readonly [number, number, number, number]; label: string } | null = null;
  for (const sc of sceneEp?.scenes ?? []) for (const o of sc.objects) { const sp = o.spots[0]; if (!seen && o.exact?.product.id === pr.id && sp) seen = { sceneId: sc.id, n: sc.number, frame: sp.frame_url, time: sp.time, box: sp.box, label: pr.title }; }
  const ld = {
    "@context": "https://schema.org", "@type": "Product", name: pr.title, description: pr.description || undefined, image: images, sku: pr.sku ?? undefined, brand: { "@type": "Brand", name: pr.brand.name }, url: `${WEB}/products/${pr.id}`,
    ...(pr.price !== null ? { offers: { "@type": "Offer", price: pr.price, priceCurrency: pr.currency, availability: pr.available ? "https://schema.org/InStock" : "https://schema.org/OutOfStock", url: `${WEB}/products/${pr.id}` } } : {}),
  };
  return (
    <div className="wrap grid gap-20 pb-16 pt-6 sm:pt-10">
      {/* nosemgrep: raw-html -- jsonLd escapes "<" */}
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(ld) }} />
      <div className="grid gap-8 md:grid-cols-[minmax(0,58fr)_minmax(0,34fr)] md:items-start lg:gap-16">
        {seen && v0 ? (
          <div className="grid content-start gap-3">
            <HotspotFrame src={seen.frame} alt={`${showTitle(v0.show, lang)}, ${t("ep.scene", { n: seen.n })}`} hots={[{ id: "p", label: seen.label, box: seen.box }]} selectedId="p" hrefs={{ p: `/scenes/${seen.sceneId}` }} tc={timecode(seen.time)} priority className="vt-scene" />
            <p className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm"><span className="text-muted">{t("prod.sceneCtx", { show: showTitle(v0.show, lang), ep: epName(v0.episode, t), n: seen.n })}</span><VtLink href={`/scenes/${seen.sceneId}`} className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{t("prod.openScene")}</VtLink></p>
          </div>
        ) : <Gallery images={images} alt={pr.title} vt={`prod-${pr.id}`} />}
        {seen && <div className="order-3 min-w-0 md:order-none md:col-start-1 md:row-start-2"><Gallery images={images} alt={pr.title} vt={`prod-${pr.id}`} /></div>}
        <div className="grid content-start gap-5 md:sticky md:top-24 md:col-start-2 md:row-span-2 md:row-start-1">
          <div className="grid gap-2">
            <p><Link href={`/brands/${pr.brand.slug}`} className="text-sm font-semibold text-muted hover:text-text hover:underline">{pr.brand.name}</Link></p>
            <h1 className="display text-[clamp(1.75rem,3vw,2.75rem)]">{pr.title}</h1>
          </div>
          <p className="flex flex-wrap items-baseline gap-x-3 text-3xl font-bold">
            {price && <span className="num">{price}</span>}
            {pr.compare_at_price && <s className="num text-base font-normal text-muted" aria-label={t("prod.was", { p: money(pr.compare_at_price, pr.currency, lang) ?? "" })}>{money(pr.compare_at_price, pr.currency, lang)}</s>}
          </p>
          <p className="-mt-3 text-xs text-muted">{t("prod.priceNote")}</p>
          <p className={pr.available ? "text-sm text-muted" : "text-sm font-semibold text-stop"}>{pr.available ? t("prod.inStock") : t("prod.outOfStock")}</p>
          <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-start">
            <a href={buy} target="_blank" rel="noopener nofollow sponsored" className="btn-gold min-h-12 text-base">{t("label.shopNow")}<ExternalLink aria-hidden className="size-4" /></a>
            <SaveButton id={pr.id} label={label} />
          </div>
          <p className="text-xs text-muted">{t("prod.buyNote")}</p>
          {pr.description && <p className="max-w-prose whitespace-pre-line text-text/90"><bdi>{pr.description}</bdi></p>}
          {pr.colors.length > 0 && <p className="text-sm text-muted">{t("prod.color")}: {pr.colors.map((c) => colorName(c, lang)).join(", ")}</p>}
          {pr.variants.length > 0 && (
            <div className="grid gap-2"><h2 className="text-sm font-semibold text-muted">{t("prod.variants")}</h2>
              <ul className="flex flex-wrap gap-2">{pr.variants.map((v) => <li key={v.id} className="rounded-full border border-hair px-3 py-1.5 text-sm">{[v.name, v.color, v.size].filter(Boolean).join(" · ")}{v.price !== null && v.price !== pr.price ? <span dir="ltr"> · {money(v.price, pr.currency, lang)}</span> : null}</li>)}</ul>
            </div>
          )}
        </div>
      </div>
      <section aria-labelledby="seen" className="grid gap-5 md:grid-cols-[minmax(0,34fr)_minmax(0,58fr)] md:gap-16">
        <h2 id="seen" className="display text-[clamp(1.75rem,3.4vw,2.75rem)]">{t("prod.seenIn")}</h2>
        {pr.verified_in.length === 0 ? <p className="text-muted">{t("prod.notSeen")}</p> : (
          <ul className="grid">
            {pr.verified_in.map((v) => (
              <li key={v.episode.id} className="grid gap-1.5 border-t border-hair py-4">
                <ExactBadge lang={lang} small />
                <Link href={`/episodes/${v.episode.id}`} className="text-lg font-bold hover:underline">{showTitle(v.show, lang)} · {epName(v.episode, t)}</Link>
                <p className="flex flex-wrap gap-x-3 text-sm text-muted">{seen && v.episode.id === v0?.episode.id ? <VtLink href={`/scenes/${seen.sceneId}`} className="hover:underline">{t("ep.scene", { n: seen.n })} <span className="tc" dir="ltr">{timecode(seen.time)}</span></VtLink> : null}</p>
              </li>
            ))}
          </ul>
        )}
        {pr.verified_in[0]?.show.credit && <div className="md:col-start-2"><Credits text={pr.verified_in[0].show.credit} lang={lang} /></div>}
      </section>
      {pr.more.length > 0 && <Section id="more" title={t("prod.more")}><ProductRow items={pr.more} lang={lang} label={t("prod.more")} /></Section>}
    </div>
  );
}
