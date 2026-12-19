import Link from "next/link";
import type { Metadata } from "next";
import { ApiError, type QRTarget } from "@sceneseen/api-client";
import { Logo } from "@/components/brand/logo";
import { QrRedirect } from "@/components/site/qr-redirect";
import { freshApi } from "@/lib/server-api";
import { getT } from "@/lib/site/lang";
import { safePath } from "@/lib/site/format";

export const metadata: Metadata = { title: "SceneSeen", robots: { index: false, follow: false } };
/** A scanned code lands here: no install wall, no sign-in. It reports the scan once and moves straight on to the scene. */
export default async function QR({ params }: { params: Promise<{ code: string }> }) {
  const { t } = await getT();
  const code = (await params).code;
  let target: QRTarget | null = null; let state: "inactive" | "unpublished" | "failed" | null = null;
  try { target = await freshApi.discover.qr(code); }
  catch (e) { state = e instanceof ApiError ? (e.code === "qr_unpublished" ? "unpublished" : e.status === 404 ? "inactive" : "failed") : "failed"; }
  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <div className="grid max-w-md justify-items-center gap-8 text-center">
        <Logo className="text-2xl" animate="reveal" />
        {target ? <QrRedirect code={code} path={safePath(target.path, "/shows")} episodeId={target.episode_id} /> : (
          <div className="grid justify-items-center gap-4">
            <h1 className="display text-3xl">{t(`qr.${state ?? "failed"}`)}</h1>
            {state !== "failed" && <p className="text-muted">{t(state === "unpublished" ? "qr.unpublishedBody" : "qr.inactiveBody")}</p>}
            <Link href="/shows" className="btn-gold">{t("qr.browse")}</Link><Link href="/scan" className="btn-quiet">{t("nav.scan")}</Link>
          </div>
        )}
      </div>
    </main>
  );
}
