"use client";
import { useState } from "react";
import { cx } from "@/components/ui";
import { useT } from "@/lib/site/lang-context";

/** The product picture at its natural size, centred on a raised mat. It is never stretched past its own pixels. */
export function Gallery({ images, alt, vt }: { images: string[]; alt: string; vt?: string }) {
  const { t } = useT();
  const [i, setI] = useState(0);
  if (!images.length) return <div className="grid min-h-48 place-items-center rounded-[20px] bg-raised text-muted">{t("common.noImage")}</div>;
  return (
    <div className="grid gap-3" role="group" aria-label={t("prod.gallery")}>
      <div className="grid min-h-64 place-items-center rounded-[20px] bg-surface p-5 sm:p-8">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={images[i]} alt={alt} className="h-auto max-h-[28rem] w-auto max-w-full rounded-[12px] object-contain" style={i === 0 && vt ? { viewTransitionName: vt } : undefined} fetchPriority="high" />
      </div>
      {images.length > 1 && (
        <ul className="hscroll">
          {images.map((src, n) => (
            <li key={src} className="w-16">
              <button type="button" aria-pressed={n === i} aria-label={t("prod.image", { n: n + 1, total: images.length })} onClick={() => setI(n)} className={cx("block aspect-[4/5] w-full overflow-hidden rounded-[10px] border-2", n === i ? "border-text" : "border-transparent opacity-70")}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={src} alt="" width={64} height={80} loading="lazy" className="size-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
