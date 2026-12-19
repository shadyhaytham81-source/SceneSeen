import type { Metadata } from "next";
import { WorkShell } from "@/components/work/shell";
import { previewEnabled } from "@/lib/preview";

export const metadata: Metadata = { title: { default: "Workspace", template: "%s | SceneSeen workspace" }, robots: { index: false, follow: false } };
export default async function WorkLayout({ children }: { children: React.ReactNode }) {
  return <div className="work" dir="ltr" lang="en"><WorkShell preview={await previewEnabled()}>{children}</WorkShell></div>;
}
