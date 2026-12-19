import { Platform, type TextStyle } from "react-native";
import { color, ease, font, motion, radius, ratio, spring, space, type as typeTokens, mark } from "@sceneseen/design-tokens";

export { color, ease, font, motion, radius, ratio, spring, space, mark, typeTokens };
export type Weight = 400 | 500 | 600 | 700 | 800;
export type Locale = "en" | "ar";

/** Loaded in app/_layout.tsx. Inter (as in the film) for Latin, IBM Plex Sans Arabic for Arabic. Plex has no 800: it uses 700. */
export const families: Record<Locale, Record<Weight, string>> = {
  en: { 400: "Inter_400Regular", 500: "Inter_500Medium", 600: "Inter_600SemiBold", 700: "Inter_700Bold", 800: "Inter_800ExtraBold" },
  ar: { 400: "IBMPlexSansArabic_400Regular", 500: "IBMPlexSansArabic_500Medium", 600: "IBMPlexSansArabic_600SemiBold", 700: "IBMPlexSansArabic_700Bold", 800: "IBMPlexSansArabic_700Bold" },
};
export const fontFor = (locale: Locale, weight: Weight = 400) => families[locale][weight];

export type Variant = "display" | "title" | "heading" | "body" | "bodyStrong" | "caption" | "label" | "kicker" | "price" | "time";
interface Spec { size: number; line: number; weight: Weight; tone: string; tracking?: number; upper?: boolean }
const specs: Record<Variant, Spec> = {
  display: { size: 32, line: 36, weight: 800, tone: color.text, tracking: typeTokens.displayTracking },
  title: { size: 22, line: 28, weight: 700, tone: color.text, tracking: typeTokens.titleTracking },
  heading: { size: 17, line: 24, weight: 700, tone: color.text },
  body: { size: 16, line: 24, weight: 400, tone: color.text },
  bodyStrong: { size: 16, line: 22, weight: 600, tone: color.text },
  caption: { size: 14, line: 20, weight: 400, tone: color.muted },
  label: { size: 13, line: 18, weight: 600, tone: color.muted },
  kicker: { size: 12, line: 16, weight: 700, tone: color.gold, tracking: typeTokens.kickerTracking, upper: true },
  price: { size: 15, line: 20, weight: 800, tone: color.text },
  time: { size: 12, line: 16, weight: 500, tone: color.text },
};
/** Arabic never gets letter-spacing or uppercase, and needs a taller line. */
export function textStyle(v: Variant, locale: Locale): TextStyle {
  const s = specs[v], ar = locale === "ar";
  return {
    fontFamily: fontFor(locale, s.weight), fontSize: s.size, lineHeight: Math.round(s.line * (ar ? 1.14 : 1)), color: s.tone,
    ...(!ar && s.tracking ? { letterSpacing: s.tracking * s.size } : null),
    ...(!ar && s.upper ? { textTransform: "uppercase" as const } : null),
    ...(v === "price" || v === "time" ? { fontVariant: ["tabular-nums"] as TextStyle["fontVariant"] } : null),
  };
}
export const MIN_TARGET = Platform.OS === "android" ? 48 : 44;
/** Gold ring with a dark gap: the visible focus style everywhere. */
export const focusRing = { outlineColor: color.gold, outlineWidth: 2, outlineOffset: 2, outlineStyle: "solid" } as const;
