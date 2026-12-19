"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ApiError, type Me, type OrgKind } from "@sceneseen/api-client";
import { Button, ErrorNote, Field, Input, Skeleton, btn } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { useMaybeSignedIn } from "./session-hint";
import { useT } from "@/lib/site/lang-context";

/** Needs an account: the application is attached to the signed-in person. */
export function ApplyForm({ kind }: { kind: OrgKind }) {
  const { t } = useT();
  const path = usePathname();
  const maybe = useMaybeSignedIn();                                  // no session cookie: show the sign-in prompt without asking the API
  const me = useData<Me>(() => (maybe ? api.me.get() : Promise.reject(new ApiError(401, "unauthenticated", ""))), [maybe]);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<Error | null>(null); const [sent, setSent] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await api.me.applyOrganization({ kind, name: String(new FormData(e.currentTarget).get("name")) }); setSent(true); } catch (x) { setErr(x as Error); } finally { setBusy(false); }
  }
  if (me.loading && !me.data && !me.error) return <Skeleton className="h-24 max-w-md" />;
  if (me.error instanceof ApiError && me.error.status === 401) return (
    <div className="not-prose grid max-w-md gap-3 border-t border-hair pt-5"><p className="font-medium">{t("apply.signIn")}</p><p className="text-muted">{t("apply.signInBody")}</p>
      <div className="flex flex-wrap gap-3"><Link className={`${btn("primary")} no-underline`} href={`/sign-in?next=${encodeURIComponent(path)}`}>{t("nav.signIn")}</Link><Link className={`${btn("secondary")} no-underline`} href={`/register?next=${encodeURIComponent(path)}`}>{t("auth.registerTitle")}</Link></div></div>
  );
  if (me.error) return <ErrorNote error={me.error} retry={me.reload} />;
  if (sent) return <p role="status" className="max-w-md font-semibold text-go">{t("apply.sent")} <Link className="underline underline-offset-4" href="/account">{t("nav.account")}</Link></p>;
  return (
    <form onSubmit={submit} className="grid max-w-md gap-4 border-t border-hair pt-6">
      <h3 className="title text-xl">{t("apply.title")}</h3>
      <Field label={t("apply.name")}><Input name="name" required minLength={2} maxLength={160} autoComplete="organization" /></Field>
      <ErrorNote error={err} />
      <Button type="submit" busy={busy} className="justify-self-start">{t("apply.btn")}</Button>
    </form>
  );
}
