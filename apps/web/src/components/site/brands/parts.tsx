import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { money, storeLink, timecode, type BrandMoment, type BrandStatus, type Product } from "@sceneseen/api-client";
import { cx } from "@/components/ui";
import { makeT, type Lang } from "@/lib/site/i18n";
import { epLabel, showTitle } from "@/lib/site/format";
import { PUBLIC_API } from "@/lib/config";
import { ProductFrame } from "../product-frame";
import { SaveIcon } from "../save-button";
import { SimilarBadge } from "../badges";

/** Status the data proves, never more: gold dot = verified partner, hollow ring = listed catalogue, dashed = demo. */
export function StatusLine({ status, focus = [], lang, className }: { status: BrandStatus; focus?: string[]; lang: Lang; className?: string }) {
  const t = makeT(lang);
  return (
    <p className={cx("flex flex-wrap items-center gap-x-2 gap-y-1 text-[.68rem] font-semibold uppercase tracking-[.18em]", status === "partner" ? "text-gold" : "text-muted", className)}
      title={t(`brands.st.${status}Note`)}>
      <span aria-hidden className={cx("size-1.5 rounded-full", status === "partner" ? "bg-gold" : status === "demo" ? "border border-dashed border-muted" : "border border-muted")} />
      <span>{t(`brands.st.${status}`)}</span>
      {focus.slice(0, 1).map((f) => <span key={f} className="text-muted normal-case tracking-normal font-medium">· <bdi>{f}</bdi></span>)}
    </p>
  );
}

/** A box is fractions of the frame: centre the crop on the object so a portrait card still shows it. */
const centre = (b: BrandMoment["box"]) => (b ? `${((b[0] + b[2]) / 2) * 100}% ${((b[1] + b[3]) / 2) * 100}%` : "50% 50%");
const productHref = (m: BrandMoment, label: "exact" | "similar") => `/products/${m.product.id}?e=${m.episode.id}&l=${label}`;

/** One verified (or AI-similar) moment: the real frame with the object outlined in gold, where and when, and the product. */
export function MomentCard({ m, lang, kind, seconds }: { m: BrandMoment; lang: Lang; kind: "exact" | "similar"; seconds?: number | null }) {
  const t = makeT(lang);
  const b = m.box;
  return (
    <article className="group relative grid w-72 content-start gap-3 sm:w-80">
      <div className="frame aspect-video">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {m.frame_url && <img src={m.frame_url} alt="" loading="lazy" decoding="async" className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.02]" />}
        {b && <span aria-hidden className={cx("absolute rounded-[10px] border-2 shadow-[0_0_0_1px_rgb(0_0_0/.55)]", kind === "exact" ? "border-gold" : "border-dashed border-text/70")}
          style={{ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${(b[2] - b[0]) * 100}%`, height: `${(b[3] - b[1]) * 100}%` }} />}
        <span className="tc absolute bottom-2 start-2 rounded-[4px] bg-canvas/85 px-1.5 py-0.5">{timecode(m.time)}</span>
      </div>
      <div className="grid gap-1">
        <p className="text-[.68rem] font-semibold uppercase tracking-[.16em] text-muted">{showTitle(m.show, lang)} · {epLabel(m.episode, t)}{m.scene.title ? ` · ${m.scene.title}` : ""}</p>
        {kind === "similar" && <span className="justify-self-start"><SimilarBadge lang={lang} small /></span>}
        <h3 className="font-semibold leading-snug"><Link href={productHref(m, kind)} className="after:absolute after:inset-0 after:content-[''] hover:underline">{m.product.title}</Link></h3>
        {kind === "exact" && seconds ? <p className="num text-sm text-gold">{t("brands.seen.secs", { s: Math.round(seconds) })}</p> : null}
      </div>
    </article>
  );
}

/** Tall hero card: an on-screen frame cropped around the object, or a catalogue photo until there is one. */
export function HeroCard({ src, kicker, title, href, box, className }: { src: string | null; kicker: string; title: string; href: string; box?: BrandMoment["box"]; className?: string }) {
  return (
    <Link href={href} className={cx("group relative block overflow-hidden rounded-[18px] bg-surface", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {src && <img src={src} alt="" decoding="async" className="absolute inset-0 size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" style={{ objectPosition: centre(box ?? null) }} />}
      <span aria-hidden className="absolute inset-0 bg-[linear-gradient(to_top,rgb(9_9_9/.88),transparent_55%)]" />
      <span className="absolute inset-x-3 bottom-3 grid gap-0.5 rounded-[12px] border border-white/10 bg-canvas/70 px-3 py-2 backdrop-blur-md">
        <span className="line-clamp-1 text-[.6rem] font-semibold uppercase tracking-[.16em] text-gold">{kicker}</span>
        <span className="line-clamp-2 text-sm font-semibold leading-snug">{title}</span>
      </span>
    </Link>
  );
}

/** Collection card: picture, name, price, a direct store link (counted as a click, never a purchase) and Save. */
export function CollectionCard({ p, lang, onScreen, index = 0 }: { p: Product; lang: Lang; onScreen: boolean; index?: number }) {
  const t = makeT(lang);
  const price = money(p.price, p.currency, lang);
  return (
    <article className="reveal flex flex-col gap-3" style={{ "--i": Math.min(index, 5) } as React.CSSProperties}>
      <Link href={`/products/${p.id}`} className="group relative block" aria-label={p.title}>
        <ProductFrame src={p.image_url} noImage={t("common.noImage")} className="!rounded-[16px] transition-transform duration-200 group-hover:scale-[1.012]" />
        {onScreen && <span className="absolute end-2 top-2 rounded-full border border-gold/60 bg-canvas/80 px-2 py-0.5 text-[.62rem] font-semibold uppercase tracking-[.14em] text-gold backdrop-blur">{t("brands.hero.onScreen")}</span>}
      </Link>
      <div className="flex flex-1 flex-col gap-1">
        <h3 className="line-clamp-2 font-semibold leading-snug"><Link href={`/products/${p.id}`} className="hover:underline">{p.title}</Link></h3>
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm text-muted">
          {price && <span className="num" dir="ltr">{price}</span>}
          {p.compare_at_price && <s className="num" dir="ltr">{money(p.compare_at_price, p.currency, lang)}</s>}
          {!p.available && <span>{t("prod.outOfStock")}</span>}
        </p>
        <div className="-ms-1 mt-auto flex items-center justify-between gap-2">
          <a href={storeLink(PUBLIC_API, p.id, { surface: "web" })} target="_blank" rel="noopener nofollow sponsored"
            className="inline-flex min-h-11 items-center gap-1 px-1 text-sm font-semibold text-gold hover:underline">{t("brands.coll.visit")}<ArrowUpRight aria-hidden className="size-4 rtl:-scale-x-100" /></a>
          <SaveIcon id={p.id} className="!size-10" />
        </div>
      </div>
    </article>
  );
}
