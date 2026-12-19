import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { makeT, type Lang } from "@/lib/site/i18n";

/** Pagination as plain links: the page number lives in the URL. */
export function Pager({ page, pages, href, lang }: { page: number; pages: number; href: (p: number) => string; lang: Lang }) {
  const t = makeT(lang);
  if (pages <= 1) return null;
  const cls = "inline-flex min-h-11 items-center gap-1 rounded-full border border-hair px-4 hover:border-muted";
  return (
    <nav aria-label={t("common.page", { n: page, total: pages })} className="flex flex-wrap items-center justify-between gap-3">
      {page > 1 ? <Link href={href(page - 1)} rel="prev" className={cls}><ChevronLeft aria-hidden className="size-4 rtl:rotate-180" />{t("common.previous")}</Link> : <span />}
      <span className="text-sm text-muted" aria-current="page">{t("common.page", { n: page, total: pages })}</span>
      {page < pages ? <Link href={href(page + 1)} rel="next" className={cls}>{t("common.next")}<ChevronRight aria-hidden className="size-4 rtl:rotate-180" /></Link> : <span />}
    </nav>
  );
}
