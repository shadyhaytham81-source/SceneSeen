import { timecode, type EpisodeLine, type Show } from "@sceneseen/api-client";
import type { Lang, T } from "./i18n";

export const showTitle = (s: Pick<Show, "title" | "title_ar">, lang: Lang) => (lang === "ar" && s.title_ar) || s.title;
export const epLabel = (e: Pick<EpisodeLine, "season" | "number">, t: T) => t("shows.sxe", { s: e.season, e: e.number });
export const epName = (e: Pick<EpisodeLine, "season" | "number" | "title">, t: T) => `${epLabel(e, t)}${e.title ? `: ${e.title}` : ""}`;
export const range = (a: number, b: number) => `${timecode(a)}–${timecode(b)}`;
/** Only same-site relative paths: never follow an absolute or protocol-relative URL taken from a query string or the API. */
export const safePath = (p: string | null | undefined, fallback = "/"): string => (p && /^\/(?![\/\\])/.test(p) ? p : fallback);
export const clean = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v) ?? "";
export const num = (v: string): number | undefined => { const n = Number(v); return v !== "" && Number.isFinite(n) && n >= 0 ? n : undefined; };
