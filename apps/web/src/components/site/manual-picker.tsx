"use client";
import { useState } from "react";
import { ErrorNote, Field, Select, Button } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { epName, range, showTitle } from "@/lib/site/format";
import { useT } from "@/lib/site/lang-context";

/** Show, then episode, then scene. Each step loads only what it needs. */
export function ManualPicker({ onPick, busy }: { onPick: (episodeId: string, sceneId: string | null) => void; busy?: boolean }) {
  const { t, lang } = useT();
  const [slug, setSlug] = useState(""); const [ep, setEp] = useState(""); const [scene, setScene] = useState("");
  const shows = useData(() => api.discover.shows({ limit: 60 }), []);
  const detail = useData(() => (slug ? api.discover.show(slug) : Promise.resolve(null)), [slug]);
  const episode = useData(() => (ep ? api.discover.episode(ep) : Promise.resolve(null)), [ep]);
  const eps = detail.data?.seasons.flatMap((s) => s.episodes) ?? [];
  return (
    <section aria-labelledby="mp" className="grid gap-4 border-t border-hair pt-6">
      <div><h2 id="mp" className="title text-xl">{t("scan.manualTitle")}</h2><p className="text-sm text-muted">{t("scan.manualBody")}</p></div>
      <ErrorNote error={shows.error ?? detail.error ?? episode.error} retry={() => { void shows.reload(); }} />
      <div className="grid gap-4">
        <Field label={t("scan.show")}><Select value={slug} disabled={shows.loading} onChange={(e) => { setSlug(e.target.value); setEp(""); setScene(""); }}>
          <option value="">{shows.loading ? t("scan.loadShows") : t("scan.choose")}</option>{shows.data?.items.map((s) => <option key={s.id} value={s.slug}>{showTitle(s, lang)}</option>)}</Select></Field>
        <Field label={t("scan.episode")}><Select value={ep} disabled={!slug || detail.loading} onChange={(e) => { setEp(e.target.value); setScene(""); }}>
          <option value="">{t("scan.choose")}</option>{eps.map((e) => <option key={e.id} value={e.id}>{epName(e, t)}</option>)}</Select></Field>
        <Field label={t("scan.scene")}><Select value={scene} disabled={!ep || episode.loading} onChange={(e) => setScene(e.target.value)}>
          <option value="">{t("scan.choose")}</option>{episode.data?.scenes.map((s) => <option key={s.id} value={s.id}>{t("ep.scene", { n: s.number })} · {range(s.start, s.end)}</option>)}</Select></Field>
      </div>
      <Button variant="secondary" className="justify-self-start" disabled={!ep} busy={busy} onClick={() => onPick(ep, scene || null)}>{t("scan.go")}</Button>
    </section>
  );
}
