"use client";
import Link from "next/link";
import { ApiError } from "@sceneseen/api-client";
import { ErrorNote, Skeleton, btn } from "@/components/ui";
import { EmptyState as Empty } from "@/components/site/sections";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { useT } from "@/lib/site/lang-context";
import { ProductGrid } from "./product-card";
import { SignInPrompt } from "./signin-prompt";
import { useMaybeSignedIn } from "./session-hint";

export function SavedList() {
  const { t, lang } = useT();
  const maybe = useMaybeSignedIn();
  const { data, error, loading, reload } = useData(() => (maybe ? api.me.saved({ limit: 60 }) : Promise.reject(new ApiError(401, "unauthenticated", ""))), [maybe]);
  if (error instanceof ApiError && error.status === 401) return <SignInPrompt title="saved.signIn" body="saved.signInBody" />;
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (loading && !data) return <div role="status" aria-label={t("common.loading")} className="grid grid-cols-2 gap-4 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="aspect-[4/5]" />)}</div>;
  if (!data?.items.length) return <Empty title={t("saved.empty")} action={<Link href="/discover" className={btn("primary")}>{t("home.browse")}</Link>}>{t("saved.emptyBody")}</Empty>;
  return <ProductGrid items={data.items} lang={lang} />;
}
