import type { Metadata } from "next";
import { PageHead } from "@/components/site/sections";
import { AccountView } from "@/components/site/account-view";
import { getT } from "@/lib/site/lang";
import { previewEnabled } from "@/lib/preview";

export const metadata: Metadata = { title: "Account", robots: { index: false } };
export default async function Account() {
  const { t, lang } = await getT();
  return (<><PageHead title={t("acct.title")} /><div className="wrap py-10"><AccountView />
    {await previewEnabled() && <a href="/preview" className="btn-quiet mt-8 md:hidden">{lang==="ar"?"فتح مساحات العمل التجريبية":"Explore demo workspaces"} ↗</a>}</div></>);
}
