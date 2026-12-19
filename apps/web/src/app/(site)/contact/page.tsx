import type { Metadata } from "next";
import { PageHead } from "@/components/site/sections";
import { ContactForm } from "@/components/site/contact-form";
import { getT } from "@/lib/site/lang";

export const metadata: Metadata = { title: "Contact" };
export default async function Contact({ searchParams }: { searchParams: Promise<{ topic?: string }> }) {
  const { t } = await getT();
  const topic = (await searchParams).topic;
  return (<><PageHead title={t("ctc.title")} /><div className="wrap py-10"><ContactForm initialTopic={topic} /></div></>);
}
