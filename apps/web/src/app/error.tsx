"use client";
import Link from "next/link";
import { useEffect } from "react";
import { BrandMark } from "@/components/brand/logo";
import { useT } from "@/lib/site/lang-context";

export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const { t } = useT();
  useEffect(() => { console.error(error); }, [error]);
  return (
    <main className="grid min-h-[70vh] place-items-center p-6">
      <div role="alert" className="grid max-w-md justify-items-start gap-5">
        <BrandMark className="w-14" />
        <h1 className="display text-4xl sm:text-5xl">{t("err.title")}</h1><p className="text-muted">{t("err.body")}</p>
        <div className="flex flex-wrap gap-3"><button type="button" className="btn-gold" onClick={reset}>{t("common.retry")}</button><Link href="/" className="btn-quiet">{t("common.home")}</Link></div>
      </div>
    </main>
  );
}
