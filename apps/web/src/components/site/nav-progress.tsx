"use client";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/**
 * A thin gold bar while the next page is on its way. Item pages (brand, product, episode…) have no loading.tsx, so they
 * can answer a real 404; this keeps navigation to them responsive. It starts on a click on an internal link and ends by
 * itself when the address changes (or after 15 s, if the navigation never completes).
 */
export function NavProgress() {
  const here = `${usePathname()}?${useSearchParams()}`;
  const [from, setFrom] = useState<string | null>(null);     // the address the navigation started from
  const on = from !== null && from === here;
  useEffect(() => {
    const click = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
      const u = new URL(a.href, location.href);
      if (u.origin !== location.origin || (u.pathname === location.pathname && u.search === location.search)) return;
      setFrom(`${location.pathname}?${location.search.slice(1)}`);
    };
    document.addEventListener("click", click);
    return () => document.removeEventListener("click", click);
  }, []);
  useEffect(() => { if (!on) return; const t = setTimeout(() => setFrom(null), 15000); return () => clearTimeout(t); }, [on]);
  return <div aria-hidden className={on ? "nav-progress is-on" : "nav-progress"} />;
}
