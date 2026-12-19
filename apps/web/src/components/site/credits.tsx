import { makeT, type Lang } from "@/lib/site/i18n";

/** The credit line is shown once per page, small, and folded away: licence strings can be long. */
export function Credits({ text, lang }: { text: string | null | undefined; lang: Lang }) {
  if (!text) return null;
  return <details className="group text-xs text-muted"><summary className="inline-flex min-h-11 cursor-pointer list-none items-center gap-1 underline underline-offset-4 [&::-webkit-details-marker]:hidden">{makeT(lang)("credits")}</summary><p className="max-w-prose pb-2" lang="en" dir="ltr">{text}</p></details>;
}
