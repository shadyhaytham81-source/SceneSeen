"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { BrandMark } from "@/components/brand/logo";
import { api } from "@/lib/api";
import { useT } from "@/lib/site/lang-context";

/** Reports the scan once from the browser (so link previews and bots are not counted), then moves on to the real content. */
export function QrRedirect({ code, path, episodeId }: { code: string; path: string; episodeId?: string }) {
  const { t } = useT();
  const router = useRouter();
  const done = useRef(false);
  const to = `${path}${path.includes("?") ? "&" : "?"}src=qr`;
  useEffect(() => {
    if (done.current) return; done.current = true;
    const k = `sceneseen.qr.${code}`;
    let seen = false; try { seen = sessionStorage.getItem(k) === "1"; sessionStorage.setItem(k, "1"); } catch { /* ignore */ }
    (seen ? Promise.resolve() : api.discover.qrScanned(code)).catch(() => undefined).finally(() => router.replace(to));
  }, [code, router, to]);
  return (
    <div role="status" className="grid justify-items-center gap-5">
      <BrandMark animate="load" className="w-14" /><h1 className="title text-2xl">{t("qr.lead")}</h1>
      <Link href={to} className="btn-quiet">{t("qr.continue")}</Link>
      {episodeId && <a href={`sceneseen://episodes/${encodeURIComponent(episodeId)}`} className="hidden min-h-11 items-center text-sm text-muted underline underline-offset-4 [@media(pointer:coarse)]:inline-flex">{t("qr.app")}</a>}
    </div>
  );
}
