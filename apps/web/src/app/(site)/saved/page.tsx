import type { Metadata } from "next";
import { PageHead } from "@/components/site/sections";
import { SavedList } from "@/components/site/saved-list";
import { getT } from "@/lib/site/lang";

export const metadata: Metadata = { title: "Saved", robots: { index: false } };
export default async function Saved() {
  const { t } = await getT();
  return (<><PageHead title={t("saved.title")} /><div className="wrap py-10"><SavedList /></div></>);
}
