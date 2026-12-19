import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { money, storeLink } from "@sceneseen/api-client";
import { EmbedScenes, type EmbedLink } from "@/components/site/embed-scenes";
import { PUBLIC_API, WEB } from "@/lib/config";
import { getEpisode } from "@/lib/site/data";
import { getLang } from "@/lib/site/lang";
import { isLang, makeT } from "@/lib/site/i18n";
import { clean, epName, showTitle } from "@/lib/site/format";

export const metadata: Metadata = { robots: { index: false } };
export default async function Embed({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const l = clean(sp.lang);
  const lang = isLang(l) ? l : await getLang();
  const t = makeT(lang);
  const ep = await getEpisode((await params).id);
  if (!ep) notFound();
  const t0 = Number(clean(sp.t));
  const links: Record<string, EmbedLink[]> = {};
  for (const s of ep.scenes) links[s.id] = s.objects.flatMap((o) => (o.exact?.product ? [{ id: o.instance_id, title: o.exact.product.title, brand: o.exact.product.brand.name, price: money(o.exact.product.price, o.exact.product.currency, lang), page: `${WEB}/products/${o.exact.product.id}?e=${ep.id}&l=exact`, shop: storeLink(PUBLIC_API, o.exact.product.id, { episode: ep.id, label: "exact", surface: "widget" }) }] : []));
  return (
    <div dir={lang === "ar" ? "rtl" : "ltr"} lang={lang} className="min-h-dvh bg-canvas text-text">
      <header className="flex items-center justify-between gap-3 border-b border-hair px-3 py-2"><p className="truncate text-sm"><span className="title">SceneSeen</span> · {showTitle(ep.show, lang)}, {epName(ep, t)}</p><a className="shrink-0 text-xs text-text underline" href={`${WEB}/episodes/${ep.id}`} target="_blank" rel="noopener">{t("scan.viewEpisode")}</a></header>
      <EmbedScenes scenes={ep.scenes} links={links} lang={lang} initial={clean(sp.t) !== "" && Number.isFinite(t0) ? t0 : null} />
    </div>
  );
}
