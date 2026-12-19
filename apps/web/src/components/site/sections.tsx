import Link from "next/link";
import type { ReactNode } from "react";
import { ArrowRight } from "lucide-react";
import type { Product, Show } from "@sceneseen/api-client";
import { cx } from "@/components/ui";
import { showTitle } from "@/lib/site/format";
import { makeT, type Lang } from "@/lib/site/i18n";
import { Frame } from "./frame";
import { ProductCard } from "./product-card";

export function Section({ title, lead, href, hrefLabel, children, id, className }: { title: string; lead?: string; href?: string; hrefLabel?: string; children: ReactNode; id?: string; className?: string }) {
  return (
    <section aria-labelledby={id} className={cx("grid gap-6", className)}>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-1">
        <div><h2 id={id} className="title text-2xl sm:text-3xl">{title}</h2>{lead && <p className="mt-1 text-muted">{lead}</p>}</div>
        {href && <Link href={href} className="inline-flex min-h-11 items-center gap-1.5 text-sm font-semibold text-text hover:underline">{hrefLabel}<ArrowRight aria-hidden className="size-4 rtl:rotate-180" /></Link>}
      </div>
      {children}
    </section>
  );
}
/** Page title: large, tight, nothing else. */
export function PageHead({ title, lead, children }: { title: string; lead?: string; children?: ReactNode }) {
  return (
    <div className="wrap grid gap-3 pb-6 pt-10 sm:pt-16">
      <h1 className="display text-[clamp(2.25rem,6vw,4.5rem)]">{title}</h1>
      {lead && <p className="max-w-xl text-lg text-muted">{lead}</p>}
      {children}
    </div>
  );
}
export function ProductRow({ items, lang, label }: { items: Product[]; lang: Lang; label: string }) {
  return <ul className="hscroll !gap-5" tabIndex={0} role="list" aria-label={label}>{items.map((p, i) => <li key={p.id} className="w-44 sm:w-56"><ProductCard p={p} lang={lang} index={i} /></li>)}</ul>;
}
export function ShowCard({ s, lang, index = 0 }: { s: Show; lang: Lang; index?: number }) {
  const t = makeT(lang);
  const title = showTitle(s, lang);
  return (
    <article className="reveal group relative grid content-start gap-2.5" style={{ "--i": Math.min(index, 5) } as React.CSSProperties}>
      <Frame src={s.poster_url} alt="" ratio="poster" noImage={title} className="transition-transform duration-200 group-hover:scale-[1.015]" />
      <div>
        <h3 className="font-semibold leading-snug"><Link href={`/shows/${s.slug}`} className="after:absolute after:inset-0 after:content-['']">{title}</Link></h3>
        <p className="text-sm text-muted">{s.kind === "movie" ? t("shows.movie") : t("shows.series")}{s.year ? ` · ${s.year}` : ""}</p>
      </div>
    </article>
  );
}
export const ShowGrid = ({ items, lang }: { items: Show[]; lang: Lang }) => (
  <div className="grid grid-cols-2 gap-x-5 gap-y-9 sm:grid-cols-3 lg:grid-cols-5">{items.map((s, i) => <ShowCard key={s.id} s={s} lang={lang} index={i} />)}</div>
);
/** One large product beside four small ones: rhythm instead of a uniform grid. */
export function EditorialProducts({ items, lang }: { items: Product[]; lang: Lang }) {
  const [big, ...rest] = items;
  if (!big) return null;
  return (
    <div className="grid grid-cols-2 gap-x-5 gap-y-9 lg:grid-cols-4">
      <div className="col-span-2 lg:row-span-2"><ProductCard p={big} lang={lang} /></div>
      {rest.slice(0, 4).map((p, i) => <ProductCard key={p.id} p={p} lang={lang} index={i + 1} />)}
    </div>
  );
}
/** Nothing here yet: a plain sentence and the next step, no box. */
export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="grid max-w-xl justify-items-start gap-3 py-6"><p className="display text-[clamp(1.5rem,3vw,2.25rem)]">{title}</p>{children && <div className="text-muted">{children}</div>}{action}</div>;
}
