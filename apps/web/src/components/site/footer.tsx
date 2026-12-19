import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { makeT, type Key, type Lang } from "@/lib/site/i18n";

const LINKS: { href: string; k: Key }[] = [
  { href: "/about", k: "foot.about" }, { href: "/how-it-works", k: "foot.how" }, { href: "/for-brands", k: "foot.brands" }, { href: "/for-productions", k: "foot.productions" },
  { href: "/shows", k: "nav.shows" }, { href: "/brands", k: "nav.brands" }, { href: "/contact", k: "foot.contact" }, { href: "/privacy", k: "foot.privacy" }, { href: "/terms", k: "foot.terms" },
];
export function SiteFooter({ lang, demo }: { lang: Lang; demo?: boolean }) {
  const t = makeT(lang);
  return (
    <footer className="mt-24 border-t border-hair">
      <div className="wrap grid gap-8 py-12 md:grid-cols-[1fr_2fr] md:items-start">
        <div className="grid gap-3"><span><Logo className="text-xl" /></span><p className="font-semibold tracking-tight">{t("foot.tagline")}</p></div>
        <nav aria-label="SceneSeen"><ul className="flex flex-wrap gap-x-1 gap-y-0 md:justify-end">
          {LINKS.map((l) => <li key={l.href}><Link href={l.href} className="inline-flex min-h-11 items-center px-3 text-sm text-muted transition-colors hover:text-text">{t(l.k)}</Link></li>)}
        </ul></nav>
      </div>
      {demo && <p className="wrap pb-8 text-xs text-muted">{t("demo.footer")}</p>}
    </footer>
  );
}
