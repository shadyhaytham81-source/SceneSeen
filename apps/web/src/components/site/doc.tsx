import type { ReactNode } from "react";
import { getT } from "@/lib/site/lang";
import { FeaturePicture } from "./feature-picture";
import { PageHead } from "./sections";

/** Long-form page (marketing or legal). Pages passed as `translated` carry Arabic text in Arabic mode; the rest (legal, until reviewed) stay English with a note. Marketing pages carry one real frame. */
export async function Doc({ title, lead, draft, picture, translated, children }: { title: string; lead?: string; draft?: boolean; picture?: boolean; translated?: boolean; children: ReactNode }) {
  const { lang, t } = await getT();
  return (
    <>
      <PageHead title={title} lead={lead}>
        {draft && <p className="w-fit rounded-full border border-teal/50 px-3 py-1 text-sm text-teal">{t("common.legalDraft")}</p>}
        {lang === "ar" && !translated && <p className="text-sm text-muted" lang="ar">{t("common.englishOnly")}</p>}
      </PageHead>
      <div className={picture ? "wrap panes pb-8 pt-6" : "wrap py-8"}>
        {translated && lang === "ar" ? <div className="legal" lang="ar" dir="rtl">{children}</div> : <div className="legal" lang="en" dir="ltr">{children}</div>}
        {picture && <FeaturePicture className="lg:sticky lg:top-24" />}
      </div>
    </>
  );
}
