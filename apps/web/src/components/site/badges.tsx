import { BadgeCheck, HelpCircle } from "lucide-react";
import type { EvidenceKind } from "@sceneseen/api-client";
import { cx } from "@/components/ui";
import { makeT, type Lang } from "@/lib/site/i18n";

/** Solid gold with a check: only ever rendered for a verified placement. `by` adds who confirmed it, in gold, under the pill (film frame 28). */
export function ExactBadge({ lang, by, small }: { lang: Lang; by?: EvidenceKind; small?: boolean }) {
  const t = makeT(lang);
  return (
    <span className="inline-grid justify-items-start gap-1">
      <span className={cx("pill-exact", small && "!px-2 !py-0.5 !text-xs")}><BadgeCheck aria-hidden className="size-3.5" />{small ? t("label.exact") : t("label.exactMatch")}</span>
      {by && !small && <span className="text-xs font-semibold text-gold">{t(`ev.${by}`)}</span>}
    </span>
  );
}
export function SimilarBadge({ lang, small }: { lang: Lang; small?: boolean }) {
  const t = makeT(lang);
  return <span className={cx("pill-similar", small && "!px-2 !py-0.5 !text-xs")}>{t("label.similar")}</span>;
}
/** Plain sentence and the next thing to do. Never a card of its own colour. */
export function UnknownNote({ lang, label }: { lang: Lang; label?: string }) {
  const t = makeT(lang);
  return (
    <div className="grid gap-1 rounded-[20px] border border-hair p-4">
      <p className="flex items-center gap-2 font-semibold"><HelpCircle aria-hidden className="size-4 text-muted" />{t("label.unknown")}</p>
      <p className="text-sm text-muted">{label ? `${label}. ` : ""}{t("label.unknownBody")} {t("label.next")}</p>
    </div>
  );
}
