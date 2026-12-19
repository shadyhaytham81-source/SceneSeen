"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { btn } from "@/components/ui";
import { EmptyState as Empty } from "@/components/site/sections";
import { useT } from "@/lib/site/lang-context";
import type { Key } from "@/lib/site/i18n";

export function SignInPrompt({ title, body }: { title: Key; body: Key }) {
  const { t } = useT();
  const path = usePathname();
  return <Empty title={t(title)} action={<div className="flex gap-3"><Link className={btn("primary")} href={`/sign-in?next=${encodeURIComponent(path)}`}>{t("nav.signIn")}</Link><Link className={btn("secondary")} href="/register">{t("auth.registerTitle")}</Link></div>}>{t(body)}</Empty>;
}
