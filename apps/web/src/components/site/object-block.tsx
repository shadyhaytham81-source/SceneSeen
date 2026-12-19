import { VtLink as Link } from "./vt-link";
import { Check, ChevronDown } from "lucide-react";
import { objectLabel, money, storeLink, type ID, type SceneObject } from "@sceneseen/api-client";
import { cx } from "@/components/ui";
import { makeT, type Lang } from "@/lib/site/i18n";
import { DemoTag } from "./demo-context";
import { ProductFrame } from "./product-frame";
import { Impressions } from "./impressions";
import { SaveIcon } from "./save-button";

export interface ObjCtx { show: string; ep: string; scene?: number | null }

/** One object, laid out like film frame 28: who it is, the Exact card (gold outline), then the Similar row (teal) with its own note. */
export function ObjectBlock({ o, lang, episodeId, sceneId, ctx, api, selected, onSelect, id, from }: {
  o: SceneObject; lang: Lang; episodeId: ID; sceneId?: ID; ctx: ObjCtx; api: string; selected?: boolean; onSelect?: (id: string) => void; id?: string; from?: string;
}) {
  const t = makeT(lang);
  const ex = o.exact;
  const similar = o.similar;
  const brand = !ex ? o.brand_known : null;
  const sub = ctx.show || ctx.ep ? `${ctx.show} · ${ctx.ep}` : "";
  const name = from ? t("obj.inPhoto", { o: from }) : ctx.scene ? t("obj.fromSceneN", { o: objectLabel(o.label, lang), n: ctx.scene }) : t("obj.fromScene", { o: objectLabel(o.label, lang) });
  const open = !onSelect || !!selected;
  const productName = ex?.product.title ?? null;
  const head = (
    <>
      <span className="size-10 shrink-0 overflow-hidden rounded-[10px] bg-raised">
        {o.crop_url && /* eslint-disable-next-line @next/next/no-img-element */ <img src={o.crop_url} alt="" width={40} height={40} loading="lazy" className="size-full object-cover" />}
      </span>
      <span className="grid min-w-0 text-start"><span className="truncate text-sm font-bold">{name}</span><span className="truncate text-xs text-muted">{open ? sub : productName ?? sub}</span></span>
      {onSelect && (
        <span className="ms-auto flex shrink-0 items-center gap-2">
          {ex ? <span className="grid size-5 place-items-center rounded-full bg-gold text-gold-ink"><Check aria-hidden className="size-3" strokeWidth={3.5} /><span className="sr-only">{t("label.exactMatch")}</span></span>
            : similar.length > 0 ? <span className="size-2.5 rounded-full bg-teal"><span className="sr-only">{t("label.similar")}</span></span> : null}
          <ChevronDown aria-hidden className={cx("size-4 text-muted transition-transform duration-200", open && "rotate-180")} />
        </span>
      )}
    </>
  );
  return (
    <article id={id} data-object={o.instance_id} className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3 scroll-mt-[calc(56.25vw+1rem)] lg:scroll-mt-24">
      {onSelect
        ? <button type="button" onClick={() => onSelect(o.instance_id)} aria-pressed={!!selected} aria-expanded={open} className="flex min-h-12 w-full items-center gap-3 rounded-[14px] px-2 py-1 transition-colors duration-150 hover:bg-raised aria-pressed:bg-raised">{head}</button>
        : <div className="flex min-h-12 items-center gap-3 px-2">{head}</div>}
      {open && <div className="reveal grid grid-cols-[minmax(0,1fr)] gap-3">
      {ex && <ExactCard o={o} lang={lang} episodeId={episodeId} sceneId={sceneId} api={api} />}
      {brand && (
        <div className="grid gap-1 rounded-[20px] border border-hair bg-raised/60 p-4"><p className="font-bold">{t("ep.brandTitle")}: {brand.brand}</p><p className="text-sm text-muted">{t("ep.brandNote")}</p></div>
      )}
      {!ex && !brand && similar.length === 0 && (
        <div className="grid gap-1 rounded-[20px] border border-hair p-4"><p className="font-bold">{t("label.unknown")}</p><p className="text-sm text-muted">{t("label.next")}</p></div>
      )}
      {similar.length > 0 && (
        <section aria-label={t("label.alts")} className="grid grid-cols-[minmax(0,1fr)] gap-3 rounded-[20px] bg-raised/40 p-3">
          <div className="flex items-center justify-between gap-3"><h3 className="text-sm font-bold">{t("label.alts")}</h3><span className="pill-similar">{t("label.similar")}</span></div>

            <ul className="hscroll !gap-2.5 !pb-1" aria-label={t("label.alts")} tabIndex={0}>
              {similar.map((s) => {
                const p = s.product; const price = money(p.price, p.currency, lang);
                return (
                  <li key={p.id} className="relative w-[7.25rem]"><Impressions ids={[p.id]} label="similar" episodeId={episodeId} sceneId={sceneId}>
                    <ProductFrame src={p.image_url} noImage={t("common.noImage")} />
                    <p className="mt-1.5 line-clamp-2 text-xs font-semibold leading-snug"><Link href={`/products/${p.id}?${episodeId ? `e=${episodeId}&` : ""}l=similar`} className="after:absolute after:inset-0 after:content-['']">{p.title}</Link></p>
                    {price && <p className="num text-xs font-bold" dir="ltr">{price}</p>}
                  </Impressions></li>
                );
              })}
            </ul>
          <p className="text-xs text-muted">{t("label.notSame")}</p>
        </section>
      )}
      </div>}
    </article>
  );
}

/** Rendered only for objects that have `exact` data, so the Exact pill can never appear on an unverified item. */
export function ExactCard({ o, lang, episodeId, sceneId, api }: { o: SceneObject; lang: Lang; episodeId: ID; sceneId?: ID; api: string }) {
  const t = makeT(lang);
  const ex = o.exact;
  if (!ex) return null;
  const p = ex.product;
  const price = money(p.price, p.currency, lang);
  return (
    <Impressions ids={[p.id]} label="exact" episodeId={episodeId} sceneId={sceneId} className="excard">
      <div className="grid gap-3 rounded-[20px] border-2 border-gold bg-raised p-3 @[19rem]:grid-cols-[7rem_minmax(0,1fr)] @[19rem]:gap-4">
        <ProductFrame src={p.image_url ?? o.crop_url} noImage={t("common.noImage")} style={{ viewTransitionName: `prod-${p.id}` }} className="!aspect-[4/3] @[19rem]:!aspect-[4/5]" />
        <div className="grid min-w-0 content-start gap-1.5">
          <div className="flex items-start justify-between gap-2">
            <div className="grid gap-1">
              <span className="flex flex-wrap items-center gap-1.5"><span className="pill-exact justify-self-start"><Check aria-hidden className="size-3.5" strokeWidth={3} />{t("label.exactMatch")}</span><DemoTag /></span>
              <span className="text-[.72rem] font-semibold leading-tight text-gold">{t(`ev.${ex.verified_by}`)}</span>
            </div>
            <SaveIcon id={p.id} label="exact" className="-me-2 -mt-2" />
          </div>
          <h3 className="text-lg font-bold leading-tight tracking-tight"><Link href={`/products/${p.id}?e=${episodeId}&l=exact`} className="hover:underline">{p.title}</Link></h3>
          <p className="text-xs text-muted">{p.brand.name}{ex.variant ? ` · ${ex.variant}` : ""}</p>
          {price && <p className="num text-lg font-bold"><bdi>{price}</bdi></p>}
          <p className="text-[.7rem] leading-tight text-muted">{t("prod.priceNote")}</p>
          <a href={storeLink(api, p.id, { episode: episodeId, label: "exact", surface: "web" })} target="_blank" rel="noopener nofollow sponsored" className="btn-gold mt-1 w-full">{t("label.shopNow")}</a>
        </div>
      </div>
    </Impressions>
  );
}
