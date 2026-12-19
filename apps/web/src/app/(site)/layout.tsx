import { Suspense } from "react";
import { cookies } from "next/headers";
import { SiteHeader } from "@/components/site/header";
import { SiteFooter } from "@/components/site/footer";
import { AT, RT } from "@/lib/session";
import { getMe } from "@/lib/server-api";
import { getT } from "@/lib/site/lang";
import { getHome } from "@/lib/site/data";
import { DemoProvider } from "@/components/site/demo-context";
import { SessionHintProvider } from "@/components/site/session-hint";
import { NavProgress } from "@/components/site/nav-progress";

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const { lang, t } = await getT();
  const [me, jar, home] = [await getMe(), await cookies(), await getHome().catch(() => null)];
  const demo = !!home?.demo, maybe = !!(jar.get(AT) || jar.get(RT));
  return (
    <div className="site-wrap relative min-h-dvh overflow-x-clip pb-[calc(6rem+env(safe-area-inset-bottom))] md:pb-0">
      <Suspense><NavProgress /></Suspense>
      <a href="#main" className="skip-link">{t("nav.skip")}</a>
      <SiteHeader initialMe={me} maybe={maybe} />
      <SessionHintProvider maybe={maybe}><DemoProvider demo={demo}>
        <main id="main" tabIndex={-1} className="min-h-[60vh] outline-none">{children}</main>
      </DemoProvider></SessionHintProvider>
      <SiteFooter lang={lang} demo={demo} />
    </div>
  );
}
