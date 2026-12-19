import Link from "next/link";
import type { Metadata } from "next";
import { ArrowRight, Search } from "lucide-react";
import type { BrandSummary } from "@sceneseen/api-client";
import { cx } from "@/components/ui";
import { ProductFrame } from "@/components/site/product-frame";
import { StatusLine } from "@/components/site/brands/parts";
import { publicApi } from "@/lib/server-api";
import { getT } from "@/lib/site/lang";
import { clean } from "@/lib/site/format";

export const generateMetadata = async (): Promise<Metadata> => { const { t } = await getT(); return { title: t("brands.title"), description: t("brands.lead") }; };

const FILTERS = ["all", "seen", "partner", "catalogue"] as const;
type F = (typeof FILTERS)[number];
const keep: Record<F, (b: BrandSummary) => boolean> = {
  all: () => true, seen: (b) => (b.on_screen?.products ?? 0) > 0, partner: (b) => b.status === "partner", catalogue: (b) => b.status !== "partner",
};

type P = { searchParams: Promise<Record<string, string | string[] | undefined>> };
export default async function Brands({ searchParams }: P) {
  const { t, lang } = await getT();
  const sp = await searchParams;
  const q = clean(sp.q).slice(0, 80);
  const f: F = (FILTERS as readonly string[]).includes(clean(sp.show)) ? (clean(sp.show) as F) : "all";
  const all: BrandSummary[] = [];
  // Apply the same filters to every page, including the last partial page.
  const ids = new Set<string>();
  for (let offset = 0; ; ) {
    const page = await publicApi.discover.brands({ q: q || undefined, limit: 100, offset });
    const fresh = page.items.filter(b => !ids.has(b.id));
    if (!fresh.length) break;
    fresh.forEach(b => ids.add(b.id));
    all.push(...fresh);
    offset += page.items.length;
    if (offset >= page.total) break;
  }
  const items = all.filter(keep[f]);
  const count = (k: F) => all.filter(keep[k]).length;
  const href = (k: F) => { const s = new URLSearchParams(); if (q) s.set("q", q); if (k !== "all") s.set("show", k); return `/brands${s.size ? `?${s}` : ""}`; };
  const products = all.reduce((n, b) => n + b.product_count, 0);

  return (
    <div className="wrap pb-20 pt-10 sm:pt-14">
      <header className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-end">
        <div className="grid gap-3">
          <p className="text-[.68rem] font-semibold uppercase tracking-[.22em] text-muted">{t("brands.eyebrow")} · <span className="num">{all.length}</span></p>
          <h1 className="display text-[clamp(2.25rem,5vw,3.75rem)]">{t("brands.h1")}</h1>
          <p className="max-w-xl text-muted">{t(count("partner") ? "brands.summaryP" : all.length === 1 ? "brands.summary1" : "brands.summary", { products: products.toLocaleString(lang), brands: all.length, partners: count("partner") })}</p>
        </div>
        <div className="grid gap-3 lg:justify-items-end">
          <form role="search" action="/brands" className="relative w-full lg:w-80">
            {f !== "all" && <input type="hidden" name="show" value={f} />}
            <Search aria-hidden className="pointer-events-none absolute start-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" />
            <input name="q" defaultValue={q} placeholder={t("brands.search")} aria-label={t("brands.search")} maxLength={80}
              className="min-h-11 w-full rounded-full border border-hair bg-surface ps-10 pe-4 text-sm placeholder:text-muted focus:border-gold/60 focus:outline-none" />
          </form>
          <nav aria-label={t("brands.filters")} className="flex flex-wrap gap-2">
            {FILTERS.map((k) => (
              <Link key={k} href={href(k)} aria-current={f === k ? "page" : undefined}
                className={cx("inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 text-xs font-semibold transition-colors",
                  f === k ? "border-gold bg-gold text-gold-ink" : "border-hair text-muted hover:border-white/30 hover:text-text")}>
                {t(`brands.f.${k}`)}<span className="num opacity-70">{count(k)}</span>
              </Link>
            ))}
          </nav>
        </div>
      </header>

      {items.length === 0 ? (
        <div className="mt-12 grid justify-items-start gap-3 border-t border-hair pt-10">
          <p className="display text-[clamp(1.5rem,3vw,2.25rem)]">{t("brands.noMatch")}</p>
          <Link href="/brands" className="inline-flex min-h-11 items-center gap-1.5 font-semibold text-gold hover:underline">{t("brands.clear")}<ArrowRight aria-hidden className="size-4 rtl:rotate-180" /></Link>
        </div>
      ) : (
        <ul className="mt-12 grid border-b border-hair">
          {items.map((b) => (
            <li key={b.id} className="group relative grid gap-4 border-t border-hair py-7 transition-colors hover:bg-white/[.015] md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] md:gap-x-10 xl:grid-cols-[minmax(0,15rem)_auto_minmax(0,1fr)_auto] xl:items-center">
              <div className="grid content-start gap-2">
                <h2 className="title text-2xl"><Link href={`/brands/${b.slug}`} className="after:absolute after:inset-0 after:content-['']">{b.name}</Link></h2>
                {b.status && <StatusLine status={b.status} focus={b.focus} lang={lang} />}
              </div>
              {b.photos?.length > 0
                ? <ul aria-hidden className="flex gap-2.5 md:row-span-2 xl:row-span-1">{b.photos.map((src, i) => <li key={i} className="w-[22%] max-w-24 sm:w-24"><ProductFrame src={src} className="!rounded-[10px]" /></li>)}</ul>
                : <p className="text-sm text-muted md:row-span-2 xl:row-span-1">{t("brands.noProducts")}</p>}
              <div className="grid content-start gap-1.5 text-sm md:col-start-2 xl:col-start-auto">
                {b.description && <p dir="auto" className="line-clamp-2 text-start text-muted">{b.description}</p>}
                <p className="num text-muted">{t("brands.count", { n: b.product_count })}{" · "}
                  {!b.on_screen ? "—" : b.on_screen.products > 0 ? <span className="text-gold">{t("brands.seenN", { n: b.on_screen.products })}</span> : t("brands.notSeen")}</p>
              </div>
              <span aria-hidden className="hidden items-center gap-1.5 text-sm font-semibold text-muted transition-colors group-hover:text-gold xl:inline-flex">{t("brands.view")}<ArrowRight className="size-4 rtl:rotate-180" /></span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
