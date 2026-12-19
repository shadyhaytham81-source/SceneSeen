"use client";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { makeT, type Lang, type T } from "./i18n";

const Ctx = createContext<{ lang: Lang; t: T }>({ lang: "en", t: makeT("en") });
export function LangProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  const v = useMemo(() => ({ lang, t: makeT(lang) }), [lang]);
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}
export const useT = () => useContext(Ctx);
