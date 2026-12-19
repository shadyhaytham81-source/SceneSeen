import { Suspense } from "react";
import type { Metadata } from "next";
import { PageHead } from "@/components/site/sections";
import { AuthForm } from "@/components/site/auth-form";
import { FeaturePicture } from "@/components/site/feature-picture";
import { getT } from "@/lib/site/lang";

export const metadata: Metadata = { title: "Create an account", robots: { index: false } };
export default async function Page() {
  const { t } = await getT();
  return (<><PageHead title={t("auth.registerTitle")} /><div className="wrap panes items-start pb-12 pt-6"><Suspense><AuthForm mode="register" /></Suspense><FeaturePicture className="max-lg:hidden" /></div></>);
}
