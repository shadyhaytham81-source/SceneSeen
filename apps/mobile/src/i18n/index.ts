import { useCallback } from "react";
import en, { type Key } from "./en";
import ar from "./ar";
import { prefs, usePrefs, type Locale } from "../lib/prefs";

export type { Key };
export const dictionaries: Record<Locale, Record<Key, string>> = { en, ar };

export function translate(locale: Locale, key: Key, vars?: Record<string, string | number>): string {
  const s = dictionaries[locale][key] ?? en[key] ?? key;
  return vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s;
}
/** For code outside React (alerts, errors). */
export const tr = (key: Key, vars?: Record<string, string | number>) => translate(prefs.get().locale, key, vars);

export function useT() {
  const { locale } = usePrefs();
  const t = useCallback((key: Key, vars?: Record<string, string | number>) => translate(locale, key, vars), [locale]);
  return { t, locale, isRTL: locale === "ar" };
}
