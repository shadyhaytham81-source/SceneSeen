"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { ApiError, type Me, type OrgRef } from "@sceneseen/api-client";
import { Button, ErrorNote, Field, Input, Select, Skeleton, btn } from "@/components/ui";
import { EmptyState as Empty } from "@/components/site/sections";
import { api, homeFor, signOut } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { LANG_COOKIE, type Lang, type Key } from "@/lib/site/i18n";
import { useT } from "@/lib/site/lang-context";
import { epName, showTitle } from "@/lib/site/format";
import { Frame } from "./frame";
import { SignInPrompt } from "./signin-prompt";
import { Avatar } from "./account-menu";

const card = "grid content-start gap-4 border-t border-hair pt-6";
const workspace = (o: OrgRef) => (o.kind === "production" ? "/studio" : "/business");

function Profile({ me, onSaved }: { me: Me; onSaved: (m: Me) => void }) {
  const { t } = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<Error | null>(null); const [ok, setOk] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const d = new FormData(e.currentTarget); setBusy(true); setErr(null); setOk(false);
    try {
      const locale = d.get("locale") as Lang;
      const m = await api.me.update({ name: String(d.get("name")), locale });
      document.cookie = `${LANG_COOKIE}=${locale}; path=/; max-age=31536000; samesite=lax`;
      onSaved(m); setOk(true); router.refresh();
    } catch (x) { setErr(x as Error); } finally { setBusy(false); }
  }
  return (
    <form method="post" onSubmit={submit} className={card}>
      <h2 className="title text-xl">{t("acct.profile")}</h2>
      <Photo me={me} onSaved={onSaved} />
      <Field label={t("auth.name")}><Input name="name" defaultValue={me.name} required minLength={2} maxLength={160} /></Field>
      <Field label={t("auth.email")}><Input value={me.email} readOnly dir="ltr" /></Field>
      <Field label={t("acct.language")}><Select name="locale" defaultValue={me.locale}><option value="en">English</option><option value="ar">العربية</option></Select></Field>
      <ErrorNote error={err} /><p role="status" className="text-sm text-go">{ok ? t("acct.saved") : ""}</p>
      <Button type="submit" busy={busy} className="justify-self-start">{t("common.save")}</Button>
    </form>
  );
}
function Photo({ me, onSaved }: { me: Me; onSaved: (m: Me) => void }) {
  const { t } = useT();
  const router = useRouter();
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<Error | null>(null);
  async function run(p: Promise<Me>) {
    setBusy(true); setErr(null);
    try { onSaved(await p); router.refresh(); } catch (x) { setErr(x as Error); } finally { setBusy(false); }
  }
  return (
    <div className="flex flex-wrap items-center gap-4">
      <Avatar me={me} size={72} />
      <div className="grid gap-2">
        <div className="flex flex-wrap gap-2">
          <label className={btn("secondary", "sm") + " cursor-pointer" + (busy ? " pointer-events-none opacity-60" : "")}>
            {me.avatar_url ? t("acct.photoChange") : t("acct.photoUpload")}
            <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy}
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void run(api.me.setAvatar(f)); }} />
          </label>
          {me.avatar_url && <Button size="sm" variant="ghost" busy={busy} onClick={() => run(api.me.removeAvatar())}>{t("acct.photoRemove")}</Button>}
        </div>
        <p className="text-xs text-muted">{t("acct.photoHint")}</p>
        <ErrorNote error={err} />
      </div>
    </div>
  );
}
function Password() {
  const { t } = useT();
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<Error | null>(null); const [ok, setOk] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const f = e.currentTarget; const d = new FormData(f); setBusy(true); setErr(null); setOk(false);
    try { await api.me.changePassword(String(d.get("current")), String(d.get("next"))); setOk(true); f.reset(); } catch (x) { setErr(x as Error); } finally { setBusy(false); }
  }
  return (
    <form method="post" onSubmit={submit} className={card}>
      <h2 className="title text-xl">{t("acct.password")}</h2>
      <Field label={t("acct.current")}><Input name="current" type="password" autoComplete="current-password" required dir="ltr" /></Field>
      <Field label={t("acct.new")} hint={t("auth.passwordHint")}><Input name="next" type="password" autoComplete="new-password" required minLength={10} dir="ltr" /></Field>
      <ErrorNote error={err} /><p role="status" className="text-sm text-go">{ok ? t("acct.changed") : ""}</p>
      <Button type="submit" busy={busy} className="justify-self-start">{t("acct.password")}</Button>
    </form>
  );
}
function Scans() {
  const { t, lang } = useT();
  const { data, error, loading, reload } = useData(() => api.me.scans({ limit: 20 }), []);
  return (
    <section className={card} aria-labelledby="scans-h">
      <h2 id="scans-h" className="title text-xl">{t("acct.scans")}</h2>
      <ErrorNote error={error} retry={reload} />
      {loading && !data ? <Skeleton className="h-16" /> : data && !data.items.length ? <p className="text-muted">{t("acct.scansEmpty")}</p> : (
        <ul className="grid gap-3">
          {data?.items.map((s) => (
            <li key={s.id} className="grid grid-cols-[96px_1fr_auto] items-center gap-3">
              <Frame src={s.scene?.thumb_url} alt="" noImage={t("scan.unknown")} />
              <div className="min-w-0 text-sm">
                {s.episode ? <Link className="underline underline-offset-4" href={s.scene ? `/scenes/${s.scene.id}` : `/episodes/${s.episode.id}`}>{showTitle(s.episode.show, lang)}, {epName(s.episode, t)}</Link> : <span>{t(`scan.${s.outcome === "recognised" ? "recognised" : "unknown"}` as Key)}</span>}
                <p className="text-muted"><time dateTime={s.created_at}>{new Date(s.created_at).toLocaleDateString(lang === "ar" ? "ar-EG" : "en-GB")}</time></p>
              </div>
              <Button size="sm" variant="ghost" aria-label={t("acct.deleteScan")} onClick={async () => { await api.me.deleteScan(s.id).catch(() => undefined); void reload(); }}>{t("common.close")}</Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
function Danger() {
  const { t } = useT();
  const router = useRouter();
  const [sure, setSure] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState<Error | null>(null);
  async function del() {
    setBusy(true); setErr(null);
    try { await api.me.remove(); await signOut(); router.push("/"); router.refresh(); } catch (x) { setErr(x as Error); setBusy(false); }
  }
  return (
    <section className={`${card} border-stop/50`} aria-labelledby="del-h">
      <h2 id="del-h" className="title text-xl">{t("acct.danger")}</h2>
      <p className="text-muted">{t("acct.dangerBody")}</p>
      <ErrorNote error={err} />
      {sure ? <div className="flex flex-wrap gap-3"><Button variant="danger" busy={busy} onClick={del}>{t("acct.confirmDelete")}</Button><Button variant="ghost" onClick={() => setSure(false)}>{t("common.cancel")}</Button></div>
        : <Button variant="secondary" className="justify-self-start" onClick={() => setSure(true)}>{t("acct.deleteBtn")}</Button>}
    </section>
  );
}

export function AccountView() {
  const { t } = useT();
  const router = useRouter();
  const { data: me, error, loading, reload, setData } = useData(() => api.me.get(), []);
  if (error instanceof ApiError && error.status === 401) return <SignInPrompt title="nav.signIn" body="acct.signInBody" />;
  if (error) return <ErrorNote error={error} retry={reload} />;
  if (loading && !me) return <div role="status" aria-label={t("common.loading")} className="grid gap-4 md:grid-cols-2"><Skeleton className="h-64" /><Skeleton className="h-64" /></div>;
  if (!me) return null;
  return (
    <div className="grid gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-muted">{me.email}</p>
        <Button variant="secondary" onClick={async () => { await signOut(); router.push("/"); router.refresh(); }}>{t("auth.signOut")}</Button>
      </div>
      <div className="grid gap-6 md:grid-cols-2"><Profile me={me} onSaved={setData} />{!me.external && <Password />}</div>
      <section id="spaces" className={card + " scroll-mt-24"} aria-labelledby="orgs-h">
        <h2 id="orgs-h" className="title text-xl">{t("acct.orgs")}</h2>
        {me.organizations.length === 0 ? <Empty title={t("acct.orgsEmpty")} action={<div className="flex flex-wrap gap-3"><Link className={btn("secondary")} href="/for-brands">{t("foot.brands")}</Link><Link className={btn("secondary")} href="/for-productions">{t("foot.productions")}</Link></div>} /> : (
          <ul className="grid gap-3">{me.organizations.map((o) => (
            <li key={o.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-hair py-3">
              <div><p className="font-medium">{o.name}</p><p className="text-sm text-muted">{t(`kind.${o.kind}`)} · {t(`st.${o.status}`)}</p></div>
              {o.status === "approved" && <Link className={btn("primary", "sm")} href={workspace(o)}>{t("acct.open")}</Link>}
            </li>))}
          </ul>
        )}
        {homeFor(me) !== "/" && <Link className="text-sm text-text underline underline-offset-4" href={homeFor(me)}>{t("acct.open")}</Link>}
      </section>
      <Scans />
      <Danger />
    </div>
  );
}
