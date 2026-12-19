import "server-only";
import { cookies } from "next/headers";
import { cache } from "react";
import { LANG_COOKIE, isLang, makeT, type Lang } from "./i18n";

export const getLang = cache(async (): Promise<Lang> => {
  const v = (await cookies()).get(LANG_COOKIE)?.value;
  return isLang(v) ? v : "en";
});
export async function getT() { const lang = await getLang(); return { lang, t: makeT(lang) }; }
