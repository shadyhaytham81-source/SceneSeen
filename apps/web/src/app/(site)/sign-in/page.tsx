import { previewEnabled } from "@/lib/preview";
import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHead } from "@/components/site/sections";
import { AuthForm } from "@/components/site/auth-form";
import { FeaturePicture } from "@/components/site/feature-picture";
import { getT } from "@/lib/site/lang";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };
export default async function Page() {
  const { t,lang } = await getT();
  return (<><PageHead title={t("auth.signInTitle")} /><div className="wrap panes items-start pb-12 pt-6"><div><Suspense><AuthForm mode="login" /></Suspense>{await previewEnabled() && <a href="/preview" className="btn-quiet mt-5">{lang==="ar"?"فتح مساحات العمل التجريبية":"Explore demo workspaces"} ↗</a>}</div><FeaturePicture className="max-lg:hidden" /></div></>);
}
