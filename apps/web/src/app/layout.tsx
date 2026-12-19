import { previewEnabled } from "@/lib/preview";
import type { Metadata, Viewport } from "next";
import "./globals.css";
import { WEB } from "@/lib/config";
import { getLang } from "@/lib/site/lang";
import { dirOf } from "@/lib/site/i18n";
import { LangProvider } from "@/lib/site/lang-context";

export const metadata: Metadata = {
  metadataBase: new URL(WEB),
  title: { default: "SceneSeen: find what you saw on screen", template: "%s | SceneSeen" },
  description: "See it. Scan it. Shop it. Point your phone at the screen and find the clothes and things from the show you are watching.",
  openGraph: { siteName: "SceneSeen", type: "website" },
  icons: { icon: "/icon.svg" },
  manifest: "/manifest.webmanifest",
};
export const viewport: Viewport = { themeColor: "#090909", width: "device-width", initialScale: 1 };
/** The language comes from the `lang` cookie. The (work) tools render English LTR inside their own wrapper. */
export default async function Root({ children }: { children: React.ReactNode }) {
  const lang = await getLang();
  return (
    <html lang={lang} dir={dirOf(lang)} suppressHydrationWarning>
      <body>
        {/* The logo reveals once per session: this runs before first paint, so a returning page never flashes the animation. */}
        {/* nosemgrep: raw-html -- a fixed string */}
        <script dangerouslySetInnerHTML={{ __html: "try{if(sessionStorage.getItem('ss.logo'))document.documentElement.dataset.logo='seen';else sessionStorage.setItem('ss.logo','1')}catch(e){}" }} />
        <LangProvider lang={lang}>{children}{await previewEnabled() && <a href="/preview" className="fixed bottom-4 end-4 z-30 hidden rounded-full md:block border border-hair bg-surface px-4 py-2 text-xs font-medium text-gold shadow-xl">{lang==="ar"?"مساحات العمل ↗":"Workspaces ↗"}</a>}</LangProvider>
      </body>
    </html>
  );
}
