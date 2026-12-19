import Link from "next/link";
import { BrandMark } from "@/components/brand/logo";
import { getT } from "@/lib/site/lang";

export default async function NotFound() {
  const { t } = await getT();
  return (
    <main className="grid min-h-[70vh] place-items-center p-6">
      <div className="grid max-w-md justify-items-start gap-5">
        <BrandMark className="w-14" />
        <p className="tc text-muted">404</p>
        <h1 className="display text-4xl sm:text-5xl">{t("nf.title")}</h1><p className="text-muted">{t("nf.body")}</p>
        <div className="flex flex-wrap gap-3"><Link href="/" className="btn-gold">{t("common.home")}</Link><Link href="/discover" className="btn-quiet">{t("nav.discover")}</Link></div>
      </div>
    </main>
  );
}
