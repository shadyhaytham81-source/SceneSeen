"use client";
import { useState, type FormEvent } from "react";
import { Button, ErrorNote, Field, Input } from "@/components/ui";

/** One-time form for the owner's personal all-access account on the local QA copy. */
export function OwnerSetup({ existing }: { existing: string | null }) {
  const [done, setDone] = useState(existing);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<Error | null>(null);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const password = String(d.get("password")), again = String(d.get("again"));
    if (password.length < 10) return setErr(new Error("Use a password of at least 10 characters."));
    if (password !== again) return setErr(new Error("The two passwords are different."));
    setBusy(true); setErr(null);
    try {
      const r = await fetch("/api/preview/owner", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email: d.get("email"), name: d.get("name"), password }) });
      const j = await r.json().catch(() => ({})) as { ok?: boolean; email?: string; message?: string };
      if (!r.ok || !j.ok) throw new Error(j.message ?? "The account could not be created.");
      setDone(j.email ?? "");
    } catch (x) { setErr(x as Error); } finally { setBusy(false); }
  }
  if (done !== null) return (
    <section className="mt-10 grid gap-2 rounded-2xl border border-gold/50 bg-gold-deep/40 p-5">
      <p className="kicker text-gold">Your all-access account</p>
      <p><span className="font-medium">{done}</span> is an administrator on this local QA copy, and owns a test brand and a test production.</p>
      <p className="text-sm text-muted">It does not exist on the live site. Change its password on the Account page after you sign in.</p>
      <a href="/sign-in" className="mt-1 justify-self-start text-gold underline underline-offset-4">Sign in</a>
    </section>
  );
  return (
    <section aria-labelledby="owner-h" className="mt-10 grid gap-4 rounded-2xl border border-hair p-5">
      <div className="grid gap-1">
        <p className="kicker text-gold">Once only</p>
        <h2 id="owner-h" className="title text-2xl">Create your personal all-access account</h2>
        <p className="text-sm text-muted">Local QA copy only: it never reaches the live site or the team&apos;s database. You become an administrator and the owner of a test brand and a test production. Use an e-mail that has no account here yet.</p>
      </div>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2 sm:items-start" noValidate>
        <Field label="E-mail"><Input name="email" type="email" autoComplete="email" required dir="ltr" /></Field>
        <Field label="Your name"><Input name="name" autoComplete="name" maxLength={120} /></Field>
        <Field label="Password" hint="At least 10 characters."><Input name="password" type="password" autoComplete="new-password" required minLength={10} maxLength={200} /></Field>
        <Field label="Repeat password"><Input name="again" type="password" autoComplete="new-password" required maxLength={200} /></Field>
        <div className="sm:col-span-2 grid gap-3"><ErrorNote error={err} /><Button type="submit" busy={busy} className="justify-self-start">Create my account</Button></div>
      </form>
    </section>
  );
}
