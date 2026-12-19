"use client";
import { useState, type FormEvent } from "react";
import type { ApiError } from "@sceneseen/api-client";
import { Button, ErrorNote, Field, Input, Select, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useT } from "@/lib/site/lang-context";

const TOPICS = ["viewer", "brand", "production", "press", "privacy"] as const;
type Topic = (typeof TOPICS)[number];
export function ContactForm({ initialTopic }: { initialTopic?: string }) {
  const { t } = useT();
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<ApiError | null>(null); const [sent, setSent] = useState(false);
  const fe = (f: string) => err?.fields?.find((x) => x.field === f)?.message;
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); const d = new FormData(e.currentTarget); setBusy(true); setErr(null);
    try { await api.discover.contact({ topic: d.get("topic") as Topic, name: String(d.get("name")), email: String(d.get("email")), message: String(d.get("message")) }); setSent(true); }
    catch (x) { setErr(x as ApiError); } finally { setBusy(false); }
  }
  if (sent) return <p role="status" className="max-w-md font-semibold text-go">{t("ctc.sent")}</p>;
  return (
    <form onSubmit={submit} className="grid max-w-xl gap-4">
      <Field label={t("ctc.topic")}><Select name="topic" defaultValue={(TOPICS as readonly string[]).includes(initialTopic ?? "") ? initialTopic : "viewer"}>{TOPICS.map((x) => <option key={x} value={x}>{t(`ctc.t.${x}`)}</option>)}</Select></Field>
      <Field label={t("ctc.name")} error={fe("name")}><Input name="name" required maxLength={120} autoComplete="name" /></Field>
      <Field label={t("ctc.email")} error={fe("email")}><Input name="email" type="email" required maxLength={254} autoComplete="email" dir="ltr" /></Field>
      <Field label={t("ctc.message")} error={fe("message")}><Textarea name="message" required minLength={5} maxLength={4000} rows={6} /></Field>
      <ErrorNote error={err && !err.fields?.length ? err : null} />
      <Button type="submit" busy={busy} className="justify-self-start">{t("ctc.send")}</Button>
    </form>
  );
}
