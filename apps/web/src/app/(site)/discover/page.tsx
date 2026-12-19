import { categoryName, typeName } from "@sceneseen/api-client";
import Link from "next/link";
import { SlidersHorizontal } from "lucide-react";
import type { Metadata } from "next";
import { Field, Input, Select, btn } from "@/components/ui";
import { EmptyState as Empty } from "@/components/site/sections";
import { ProductGrid } from "@/components/site/product-card";
import { Pager } from "@/components/site/pager";
import { publicApi } from "@/lib/server-api";
import { getT } from "@/lib/site/lang";
import { clean, num } from "@/lib/site/format";

const SIZE = 24;
const SORTS = ["new", "price", "-price", "title"] as const;
type Sort = (typeof SORTS)[number];
export const generateMetadata = async (): Promise<Metadata> => { const { t } = await getT(); return { title: t("disc.title"), description: t("disc.lead") }; };

export default async function Discover({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { lang, t } = await getT();
  const sp = await searchParams;
  const q = clean(sp.q).slice(0, 80), umbrella = clean(sp.umbrella), type = clean(sp.type), brand = clean(sp.brand), color = clean(sp.color);
  const min = clean(sp.min_price), max = clean(sp.max_price);
  const sortRaw = clean(sp.sort);
  const sort: Sort = (SORTS as readonly string[]).includes(sortRaw) ? (sortRaw as Sort) : "new";
  const page = Math.max(1, Math.floor(Number(clean(sp.page))) || 1);
  const [facets, res] = await Promise.all([
    publicApi.discover.facets(),
    publicApi.discover.products({ q, umbrella, type, brand, color, min_price: num(min), max_price: num(max), sort, limit: SIZE, offset: (page - 1) * SIZE }),
  ]);
  const pages = Math.max(1, Math.ceil(res.total / SIZE));
  const cur = { q, umbrella, type, brand, color, min_price: min, max_price: max, sort: sort === "new" ? "" : sort };
  const href = (o: Partial<Record<string, string | number>> = {}) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...cur, ...o })) if (v !== "" && v !== undefined) u.set(k, String(v));
    return `/discover${u.size ? `?${u}` : ""}`;
  };
  const types = facets.umbrellas.find((u) => u.id === umbrella)?.types ?? [];
  const filtered = !!(q || umbrella || type || brand || color || min || max);
  const ranked = [...facets.umbrellas].sort((a, b) => b.count - a.count);
  const top = ranked.slice(0, 6); if (umbrella && !top.some((u) => u.id === umbrella)) { const u = ranked.find((x) => x.id === umbrella); if (u) top[5] = u; }
  const more = ranked.filter((u) => !top.includes(u));
  const pill = (u: (typeof ranked)[number]) => <li key={u.id}><Link className="chip" href={href({ umbrella: u.id, type: "", page: "" })} aria-current={umbrella === u.id}>{categoryName(u.id, u.name, lang)}</Link></li>;
  return (
    <>
      <div className="wrap grid gap-5 pb-6 pt-8 sm:pt-12">
        <h1 className="display text-[clamp(2rem,5vw,3.5rem)]">{t("disc.title")}</h1>
        <form action="/discover" method="get" role="search" aria-label={t("disc.filters")} className="flex flex-wrap items-center gap-2">
          {umbrella && <input type="hidden" name="umbrella" value={umbrella} />}{type && <input type="hidden" name="type" value={type} />}{brand && <input type="hidden" name="brand" value={brand} />}
          <label className="sr-only" htmlFor="dq">{t("disc.search")}</label>
          <Input id="dq" type="search" name="q" defaultValue={q} maxLength={80} placeholder={t("disc.search")} className="min-w-0 flex-1 basis-48 !rounded-full" />
          <details className="group relative">
            <summary className="chip cursor-pointer list-none gap-2 [&::-webkit-details-marker]:hidden"><SlidersHorizontal aria-hidden className="size-4" />{t("disc.filter")}{(color || min || max || sort !== "new") && <span aria-hidden className="size-1.5 rounded-full bg-gold" />}</summary>
            <div className="absolute end-0 top-full z-30 mt-2 grid w-[min(20rem,calc(100vw-2.5rem))] gap-3 rounded-[20px] border border-hair bg-surface p-4 shadow-[0_20px_60px_rgb(0_0_0/.6)]">
              <Field label={t("disc.color")}><Input name="color" defaultValue={color} maxLength={30} /></Field>
              <div className="grid grid-cols-2 gap-3">
                <Field label={t("disc.minPrice")}><Input type="number" inputMode="decimal" min={0} name="min_price" defaultValue={min} dir="ltr" /></Field>
                <Field label={t("disc.maxPrice")}><Input type="number" inputMode="decimal" min={0} name="max_price" defaultValue={max} dir="ltr" /></Field>
              </div>
              <Field label={t("disc.sortBy")}>
                <Select name="sort" defaultValue={sort}>
                  <option value="new">{t("disc.sortNew")}</option><option value="price">{t("disc.sortPrice")}</option><option value="-price">{t("disc.sortPriceDesc")}</option><option value="title">{t("disc.sortTitle")}</option>
                </Select>
              </Field>
              <button className="btn-gold">{t("disc.apply")}</button>
            </div>
          </details>
          <button className="btn-quiet">{t("disc.searchBtn")}</button>
        </form>
        <nav aria-label={t("disc.categories")} className="grid gap-2">
          <ul className="flex flex-wrap items-center gap-2">
            <li><Link className="chip" href={href({ umbrella: "", type: "", page: "" })} aria-current={!umbrella}>{t("disc.all")}</Link></li>
            {top.map(pill)}
            {more.length > 0 && (
              <li><details className="group relative"><summary className="chip cursor-pointer list-none [&::-webkit-details-marker]:hidden">{t("disc.more")}</summary>
                <ul className="absolute start-0 top-full z-30 mt-2 grid min-w-48 gap-1 rounded-[20px] border border-hair bg-surface p-2 shadow-[0_20px_60px_rgb(0_0_0/.6)]">{more.map((u) => <li key={u.id}><Link className="flex min-h-11 items-center rounded-full px-4 text-sm hover:bg-raised" href={href({ umbrella: u.id, type: "", page: "" })}>{categoryName(u.id, u.name, lang)}</Link></li>)}</ul></details></li>
            )}
          </ul>
          {types.length > 0 && (
            <ul className="flex flex-wrap gap-2" aria-label={t("disc.types")}>
              {types.slice(0, 8).map((ty) => <li key={ty.id}><Link className="chip" href={href({ type: type === ty.id ? "" : ty.id, page: "" })} aria-current={type === ty.id}>{typeName(ty.id, ty.name, lang)}</Link></li>)}
            </ul>
          )}
        </nav>
      </div>
      <div className="wrap grid gap-6 pb-10">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-normal text-muted"><span role="status">{t("disc.results", { n: res.total })}</span></h2>
          {filtered && <Link href="/discover" className="text-sm font-semibold underline underline-offset-4">{t("disc.clear")}</Link>}
        </div>
        {res.items.length ? <ProductGrid items={res.items} lang={lang} eager={4} /> : <Empty title={t("disc.none")} action={filtered ? <Link href="/discover" className={btn("secondary")}>{t("disc.clear")}</Link> : undefined}>{t("disc.noneBody")}</Empty>}
        <Pager page={page} pages={pages} lang={lang} href={(p) => href({ page: p === 1 ? "" : p })} />
      </div>
    </>
  );
}
