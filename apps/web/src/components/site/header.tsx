"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { viewTransitionDone } from "@/lib/site/vt";
import { Bookmark, Compass, Home, ScanLine, Search, User, X } from "lucide-react";
import type { Me } from "@sceneseen/api-client";
import { cx } from "@/components/ui";
import { Logo } from "@/components/brand/logo";
import { api } from "@/lib/api";
import { LANG_COOKIE, type Key } from "@/lib/site/i18n";
import { useT } from "@/lib/site/lang-context";
import { AccountMenu } from "./account-menu";

const LINKS: { href: string; k: Key }[] = [
  { href: "/discover", k: "nav.discover" }, { href: "/shows", k: "nav.shows" }, { href: "/brands", k: "nav.brands" }, { href: "/saved", k: "nav.saved" },
];

export function LangToggle() {
  const { lang, t } = useT();
  const router = useRouter();
  const next = lang === "en" ? "ar" : "en";
  return (
    <button type="button" className="inline-grid min-h-11 min-w-11 place-items-center rounded-full px-3 text-sm font-semibold text-muted transition-colors duration-150 hover:text-text" lang={next} aria-label={t("nav.language")}
      onClick={() => { document.cookie = `${LANG_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`; router.refresh(); }}>
      {t("nav.langShort")}
    </button>
  );
}

/** Signed-in state comes from the server when the access cookie is valid; if only the refresh cookie remains, ask the API (the proxy refreshes it). */
function useMe(initialMe: Me | null, maybe: boolean) {
  const [me, setMe] = useState<Me | null>(initialMe);
  useEffect(() => { if (!initialMe && maybe) api.me.get().then(setMe).catch(() => undefined); }, [initialMe, maybe]);
  return me;
}

export function SiteHeader({ initialMe, maybe }: { initialMe: Me | null; maybe: boolean }) {
  const { t } = useT();
  const path = usePathname();
  const me = useMe(initialMe, maybe);
  useEffect(() => { viewTransitionDone(); }, [path]);
  const on = (href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(href + "/"));

  if (path === "/scan") {
    return (
      <header className="absolute inset-x-0 top-0 z-30 flex items-center justify-between px-4 pt-[max(.75rem,env(safe-area-inset-top))] sm:px-8">
        <Link href="/" aria-label="SceneSeen" className="inline-flex min-h-11 items-center text-lg"><Logo animate="reveal" /></Link>
        <Link href="/" aria-label={t("lens.close")} className="grid size-11 place-items-center rounded-full bg-canvas/70 text-text lg:hidden"><X aria-hidden className="size-5" /></Link>
      </header>
    );
  }
  const wide = path.startsWith("/scenes/") || path.startsWith("/episodes/");
  const account = me ? { href: "/account", k: "nav.account" as Key } : { href: "/sign-in", k: "nav.signIn" as Key };
  const tabs = [
    { href: "/", k: "nav.home" as Key, I: Home }, { href: "/discover", k: "nav.discover" as Key, I: Compass }, { href: "/scan", k: "nav.scan" as Key, I: ScanLine },
    { href: "/saved", k: "nav.saved" as Key, I: Bookmark }, { href: account.href, k: "nav.account" as Key, I: User },
  ];
  return (
    <>
      <header className="z-40 border-b border-hair bg-canvas md:sticky md:top-0">
        <div className={cx(wide ? "wrap-wide" : "wrap", "flex h-14 items-center gap-2 md:h-[4.5rem]")}>
          <Link href="/" className="me-4 inline-flex min-h-11 items-center text-xl" aria-label="SceneSeen"><Logo animate="reveal" /></Link>
          <nav aria-label={t("nav.main")} className="hidden items-center gap-1 md:flex">
            {LINKS.map((l) => (
              <Link key={l.href} href={l.href} aria-current={on(l.href) ? "page" : undefined} className="inline-flex min-h-11 items-center rounded-full px-3 text-sm font-semibold text-muted transition-colors duration-150 hover:text-text aria-[current=page]:text-text">{t(l.k)}</Link>
            ))}
          </nav>
          <div className="ms-auto flex items-center gap-1">
            <Link href="/search" aria-label={t("nav.search")} className="grid size-11 place-items-center rounded-full text-muted transition-colors hover:text-text"><Search aria-hidden className="size-5" /></Link>
            <LangToggle />
            {me ? <AccountMenu me={me} /> : <>
              <Link href={`/sign-in${path !== "/" && path !== "/sign-in" ? `?next=${encodeURIComponent(path)}` : ""}`} className="inline-flex min-h-11 items-center whitespace-nowrap rounded-full px-3 text-sm font-semibold text-muted transition-colors hover:text-text">{t("nav.signIn")}</Link>
              <Link href="/register" className="hidden min-h-11 items-center whitespace-nowrap rounded-full border border-hair px-4 text-sm font-semibold transition-colors hover:border-text/40 md:inline-flex">{t("nav.join")}</Link>
            </>}
            <Link href="/scan" className="btn-gold ms-1 hidden md:inline-flex">{t("nav.scan")}</Link>
          </div>
        </div>
      </header>
      <nav data-tabbar aria-label={t("nav.tabs")} className="fixed inset-x-0 bottom-0 z-40 border-t border-hair bg-canvas pb-[env(safe-area-inset-bottom)] md:hidden">
        <ul className="mx-auto grid h-16 max-w-md grid-cols-5 items-center">
          {tabs.map(({ href, k, I }) => (
            <li key={k} className="grid place-items-center">
              {href === "/scan" ? (
                <Link href="/scan" className="-mt-4 grid justify-items-center gap-0.5 text-xs font-semibold text-text"><span className="grid size-12 place-items-center rounded-full bg-gold text-gold-ink transition-transform duration-150 active:scale-95"><I aria-hidden className="size-6" /></span>{t("nav.scan")}</Link>
              ) : (
                <Link href={href} aria-current={on(href) ? "page" : undefined} className={cx("grid min-h-11 min-w-11 place-items-center gap-0.5 px-1 text-xs font-semibold text-muted aria-[current=page]:text-text")}>
                  <I aria-hidden className="size-5" />{t(k)}
                </Link>
              )}
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
