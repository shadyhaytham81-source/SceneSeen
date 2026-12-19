import Link from "next/link";
import { money, type Label, type Product } from "@sceneseen/api-client";
import { makeT, type Lang } from "@/lib/site/i18n";
import { ProductFrame } from "./product-frame";
import { ExactBadge, SimilarBadge } from "./badges";
import { Impressions } from "./impressions";

/** One product, without chrome: the picture, then name and price. The whole card is one link (stretched from the title), so keyboard users tab once per product. */
export function ProductCard({ p, lang, label, episodeId, index = 0, eager }: { p: Product; lang: Lang; label?: Label; episodeId?: string; index?: number; eager?: boolean }) {
  const t = makeT(lang);
  const qs = new URLSearchParams(); if (episodeId) qs.set("e", episodeId); if (label) qs.set("l", label);
  const href = `/products/${p.id}${qs.size ? `?${qs}` : ""}`;
  const price = money(p.price, p.currency, lang);
  return (
    <Impressions ids={[p.id]} label={label} episodeId={episodeId}>
    <article className="reveal group relative grid content-start gap-2.5" style={{ "--i": Math.min(index, 5) } as React.CSSProperties}>
      <ProductFrame src={p.image_url} eager={eager} noImage={t("common.noImage")} className="transition-transform duration-200 group-hover:scale-[1.015]" />
      <div className="grid gap-0.5">
        {label && <span className="mb-1 justify-self-start">{label === "exact" ? <ExactBadge lang={lang} small /> : <SimilarBadge lang={lang} small />}</span>}
        <h3 className="font-semibold leading-snug"><Link href={href} className="after:absolute after:inset-0 after:content-[''] focus-visible:after:rounded-[14px]">{p.title}</Link></h3>
        <p className="text-xs text-muted">{p.brand.name}</p>
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          {price && <span className="num font-bold" dir="ltr">{price}</span>}
          {p.compare_at_price && <s className="num text-muted" dir="ltr">{money(p.compare_at_price, p.currency, lang)}</s>}
          {!p.available && <span className="text-muted">{t("prod.outOfStock")}</span>}
        </p>
      </div>
    </article>
    </Impressions>
  );
}
/** eager: how many pictures the first screen shows; they load before the rest. */
export function ProductGrid({ items, lang, label, episodeId, eager = 0 }: { items: Product[]; lang: Lang; label?: Label; episodeId?: string; eager?: number }) {
  return <div className="grid grid-cols-2 gap-x-4 gap-y-9 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{items.map((p, i) => <ProductCard key={p.id} p={p} lang={lang} label={label} episodeId={episodeId} index={i} eager={i < eager} />)}</div>;
}
