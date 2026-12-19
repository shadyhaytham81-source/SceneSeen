import type { Metadata } from "next";
import { ScanFlow } from "@/components/site/scan-flow";
import { PUBLIC_API } from "@/lib/config";
import { getT } from "@/lib/site/lang";

export const generateMetadata = async (): Promise<Metadata> => { const { t } = await getT(); return { title: t("scan.title"), description: t("scan.lead") }; };
export default async function ScanPage() {
  const { t } = await getT();
  return <><h1 className="sr-only">{t("scan.title")}</h1><ScanFlow api={PUBLIC_API} /></>;
}
