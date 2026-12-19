"use client";
import { createContext, useContext, type ReactNode } from "react";
import { useT } from "@/lib/site/lang-context";

const Ctx = createContext(false);
/** True while the catalogue is the fictional demonstration data. */
export const DemoProvider = ({ demo, children }: { demo: boolean; children: ReactNode }) => <Ctx.Provider value={demo}>{children}</Ctx.Provider>;
export const useDemo = () => useContext(Ctx);
/** Small outlined "Demo" tag, shown beside "Exact match" only on demonstration data. */
export function DemoTag() {
  const demo = useDemo(); const { t } = useT();
  return demo ? <span className="rounded-full border border-white/30 px-2 py-0.5 text-[.68rem] font-semibold uppercase tracking-wide text-muted">{t("demo.tag")}</span> : null;
}
