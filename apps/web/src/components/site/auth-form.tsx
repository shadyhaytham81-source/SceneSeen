"use client";
import { type Intent, rememberIntent, takeIntent } from "@/lib/signup-intent";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Button, ErrorNote, Field, Input } from "@/components/ui";
import { homeFor, signIn } from "@/lib/api";
import { safePath } from "@/lib/site/format";
import { useT } from "@/lib/site/lang-context";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const { t, lang } = useT();
  const ar = lang==="ar";
  const [sent,setSent]=useState(false);
  const [show,setShow]=useState(false);
  const next = useSearchParams().get("next");
  // Sign-up asks why the person is here, so a brand or a production lands on its application instead of the shop.
  const [intent, setIntent] = useState<Intent>(next?.startsWith("/for-brands") ? "brand" : next?.startsWith("/for-productions") ? "production" : "watch");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<(Error & { fields?: { field: string; message: string }[] }) | null>(null);
  const fe = (f: string) => err?.fields?.find((x) => x.field === f)?.message;
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const email=String(d.get("email")).trim();
    const password=String(d.get("password"));
    const name=String(d.get("name")??"").trim();
    const invalid=(field:string,message:string)=>{
      setErr(Object.assign(new Error(message),{fields:[{field,message}]}));
      (e.currentTarget.elements.namedItem(field) as HTMLInputElement)?.focus();
    };
    if(mode==="register" && (name.length<2 || name.length>120))return invalid("name",ar?"اكتب اسمًا من حرفين على الأقل":"Enter a name with 2 to 120 characters.");
    if(!/^[^@\s]+@[^@\s]+\.[^@\s.]{2,24}$/.test(email))return invalid("email",ar?"اكتب بريدًا إلكترونيًا كاملًا":"Enter a complete email address, like name@example.com.");
    if(!password || (mode==="register" && password.length<10))return invalid("password",mode==="register"?t("auth.passwordHint"):t("auth.password"));
    setBusy(true); setErr(null);
    try {
      const me = await signIn(mode, { email, password, ...(mode === "register" ? { name } : {}) });
      if (mode === "register") rememberIntent(intent, email);
      if(!me){setSent(true);return}
      const pending = takeIntent(me);
      const destination=new URL(safePath(next ?? pending,homeFor(me)),window.location.origin);
      window.location.replace(destination.origin===window.location.origin?destination.href:homeFor(me));
    } catch (x) { setErr(x as typeof err); setBusy(false); }
  }
  const other = mode === "login" ? "/register" : "/sign-in";
  if(sent)return <div role="status" className="grid gap-5"><h2 className="title text-2xl">{ar?"راجع بريدك الإلكتروني":"Check your email"}</h2><p>{ar?"افتح رابط التأكيد، ثم ارجع هنا لتسجيل الدخول.":"If your address is eligible, open the confirmation link and return here to sign in. Already registered? Sign in directly."}</p><Link href={next?"/sign-in?next="+encodeURIComponent(next):"/sign-in"} className="btn-gold">{t("nav.signIn")}</Link></div>;
  return (
    <form method="post" onSubmit={submit} className="grid max-w-md gap-4" noValidate>
      <p className="text-muted">{t("auth.why")}</p>
      {mode === "register" && <fieldset className="grid gap-2"><legend className="mb-2 text-sm font-medium">{t("auth.intent")}</legend>
        {(["watch", "brand", "production"] as const).map((k) => (
          <label key={k} className={`flex min-h-12 cursor-pointer items-start gap-3 rounded-[14px] border px-3 py-2.5 text-sm ${intent === k ? "border-gold/70 bg-gold-deep/50" : "border-hair hover:border-text/30"}`}>
            <input type="radio" name="intent" value={k} checked={intent === k} onChange={() => setIntent(k)} className="mt-1 accent-[#f2b544]" />
            <span className="grid"><span className="font-medium">{t(`auth.intent.${k}`)}</span><span className="text-muted">{t(`auth.intent.${k}Note`)}</span></span>
          </label>))}
      </fieldset>}
      {mode === "register" && <Field label={t("auth.name")} error={fe("name")}><Input name="name" autoComplete="name" required minLength={2} maxLength={120} /></Field>}
      <Field label={t("auth.email")} error={fe("email")}><Input name="email" type="email" autoComplete="email" required dir="ltr" /></Field>
      <Field label={t("auth.password")} hint={mode === "register" ? t("auth.passwordHint") : undefined} error={fe("password")}><Input name="password" type={show?"text":"password"} maxLength={200} autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={mode === "register" ? 10 : undefined} dir="ltr" /></Field>
      <label className="flex gap-2 items-center text-sm"><input type="checkbox" checked={show} onChange={e=>setShow(e.target.checked)}/>{ar?"إظهار كلمة المرور":"Show password"}</label>
      {!err?.fields?.length && <ErrorNote error={err} />}
      <Button type="submit" busy={busy}>{mode === "login" ? t("auth.signInBtn") : t("auth.registerBtn")}</Button>
      <p className="text-sm text-muted">{mode === "login" ? t("auth.noAccount") : t("auth.haveAccount")} <Link className="text-text underline underline-offset-4" href={next ? `${other}?next=${encodeURIComponent(next)}` : other}>{mode === "login" ? t("auth.registerTitle") : t("nav.signIn")}</Link></p>
    </form>
  );
}
