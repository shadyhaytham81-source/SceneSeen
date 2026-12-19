import { Premiere } from "@/components/site/premiere";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { objectLabel, timecode } from "@sceneseen/api-client";
import { HotspotFrame } from "@/components/site/hotspot-frame";
import { ObjectBlock } from "@/components/site/object-block";
import { EditorialProducts, ProductRow } from "@/components/site/sections";
import { VtLink } from "@/components/site/vt-link";
import { Frame } from "@/components/site/frame";
import { PUBLIC_API } from "@/lib/config";
import { getFeature } from "@/lib/site/feature";
import { getT } from "@/lib/site/lang";
import { epLabel, epName, showTitle } from "@/lib/site/format";

export const metadata = { title: { absolute: "SceneSeen: see it, scan it, shop it" } };

export default async function HomePage() {
  const { lang, t } = await getT();
  const { home, show, ep, scene, obj, spot, second } = await getFeature();
  const name = show ? showTitle(show, lang) : "SceneSeen";
  const lines = t("home.title").split(/(?<=\.)\s+/);
  const productHref = obj?.exact ? `/products/${obj.exact.product.id}?e=${ep?.id}&l=exact` : undefined;
  const hot = obj && spot ? [{ id: obj.instance_id, label: objectLabel(obj.label, lang), box: spot.box }] : [];
  return (
    <>
      {process.env.SCENESEEN_REEL === "1" && home.demo ? <Premiere ar={lang === "ar"} /> : <section className="relative isolate">
        <div className="relative lg:ms-auto lg:w-[min(80%,1160px)]">
          <HotspotFrame src={spot?.frame_url ?? scene?.thumb_url} alt={ep ? `${name}, ${epLabel(ep, t)}` : name} hots={hot} selectedId={hot[0]?.id} hrefs={productHref && hot[0] ? { [hot[0].id]: productHref } : undefined}
            priority className="vt-scene !rounded-none">
            <div aria-hidden className="scrim-edge pointer-events-none absolute inset-0 max-lg:hidden" />
          </HotspotFrame>
          {ep && <p className="tc mt-2 hidden text-end text-muted lg:block lg:pe-12">{epLabel(ep, t)} · {spot ? timecode(spot.time) : timecode(scene?.start ?? 0)}</p>}
        </div>
        <div className="wrap pb-6 pt-9 lg:absolute lg:inset-0 lg:flex lg:flex-col lg:justify-end lg:pb-10 lg:pt-0">
          <div className="grid max-w-[34rem] gap-6">
            {ep && <p className="kicker">{name} · {epLabel(ep, t)}</p>}
            <h1 className="display text-[clamp(3rem,9.5vw,7.25rem)]">{lines.map((l, i) => <span key={i} className="reveal block" style={{ "--i": i } as React.CSSProperties}>{l}</span>)}</h1>
            <p className="max-w-[26ch] text-lg text-muted">{t("home.lead")}</p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <Link href="/scan" className="btn-gold min-h-12 px-7 text-base">{t("home.scan")}</Link>
              {scene && <VtLink href={`/scenes/${scene.id}`} className="btn-quiet min-h-12">{t("home.explore")}</VtLink>}
            </div>
          </div>
        </div>
      </section>}

      {home.as_seen.length > 0 && (
        <section aria-labelledby="seen" className="wrap panes mt-14 !items-center lg:mt-20">
          <div className="grid gap-4 lg:order-2">
            <h2 id="seen" className="display text-[clamp(2rem,4.2vw,3.5rem)]">{t("home.asSeen")}</h2>
            <Link href="/discover" className="inline-flex min-h-11 items-center gap-2 justify-self-start font-semibold hover:underline">{t("common.viewAll")}<ArrowRight aria-hidden className="size-4 rtl:rotate-180" /></Link>
          </div>
          <div className="min-w-0 lg:order-1"><ProductRow items={home.as_seen} lang={lang} label={t("home.asSeen")} /></div>
        </section>
      )}

      {second && ep && show && (
        <section aria-labelledby="how" className="wrap mt-20 lg:mt-32">
          <h2 id="how" className="display mb-10 text-[clamp(2rem,4.2vw,3.5rem)] lg:mb-14">{t("home.how")}</h2>
          <div className="panes">
            <div className="grid content-start gap-5">
              <HotspotFrame src={second.spot.frame_url} alt={name} hots={[{ id: second.obj.instance_id, label: objectLabel(second.obj.label, lang), box: second.spot.box }]} selectedId={second.obj.instance_id} hrefs={{ [second.obj.instance_id]: `/scenes/${second.scene.id}` }} tc={timecode(second.spot.time)} />
              <ol className="grid gap-x-6 gap-y-3 sm:grid-cols-3">
                {(["home.how1", "home.how2", "home.how3"] as const).map((k, i) => (
                  <li key={k} className="flex items-baseline gap-3 font-semibold"><span className="num text-gold">{i + 1}</span>{t(k)}</li>
                ))}
              </ol>
            </div>
            <div className="sheet pb-5 lg:mt-8">
              <div className="grab" aria-hidden />
              <div className="p-4 pt-5"><ObjectBlock o={second.obj} lang={lang} api={PUBLIC_API} episodeId={ep.id} sceneId={second.scene.id} ctx={{ show: name, ep: epName(ep, t) }} /></div>
            </div>
          </div>
        </section>
      )}

      {home.shows.slice(0, 3).map((s, i) => (
        <section key={s.id} aria-label={showTitle(s, lang)} className="wrap mt-20 lg:mt-32">
          <div className={`grid items-center gap-8 lg:gap-16 ${i % 2 ? "lg:grid-cols-[34fr_58fr]" : "lg:grid-cols-[58fr_34fr]"}`}>
            <Link href={`/shows/${s.slug}`} tabIndex={-1} aria-hidden className={`group block overflow-hidden rounded-[14px] ${i % 2 ? "lg:order-2" : ""}`}><Frame src={s.poster_url} alt="" noImage={showTitle(s, lang)} className="transition-transform duration-200 group-hover:scale-[1.015]" /></Link>
            <div className="grid gap-5">
              <h2 className="display text-[clamp(2.25rem,4.6vw,4.25rem)]"><Link href={`/shows/${s.slug}`} className="hover:underline">{showTitle(s, lang)}</Link></h2>
              <p className="max-w-[40ch] text-muted"><bdi>{s.synopsis}</bdi></p>
            </div>
          </div>
        </section>
      ))}

      {home.new_products.length > 1 && (
        <section aria-labelledby="new" className="wrap mt-20 lg:mt-32">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-3"><h2 id="new" className="title text-3xl sm:text-4xl">{t("home.new")}</h2><Link href="/discover?sort=new" className="inline-flex min-h-11 items-center gap-2 font-semibold hover:underline">{t("common.viewAll")}<ArrowRight aria-hidden className="size-4 rtl:rotate-180" /></Link></div>
          <EditorialProducts items={home.new_products} lang={lang} />
        </section>
      )}

      <section className="wrap mt-28 lg:mt-48">
        <p className="display max-w-[22ch] text-[clamp(1.75rem,4vw,3.25rem)]">{t("home.partners")}</p>
        <p className="mt-6 flex flex-wrap gap-x-2"><Link href="/for-productions" className="inline-flex min-h-11 items-center font-semibold underline underline-offset-4">{t("foot.productions")}</Link><Link href="/for-brands" className="inline-flex min-h-11 items-center ps-4 font-semibold underline underline-offset-4">{t("foot.brands")}</Link></p>
      </section>
    </>
  );
}
