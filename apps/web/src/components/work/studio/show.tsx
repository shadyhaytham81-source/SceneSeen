"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { EpisodeStatus, StudioShowDetail } from "@sceneseen/api-client";
import { Button, Field, Input, Textarea } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { useRun } from "@/lib/work/context";
import { humanize } from "@/lib/work/format";
import { imageError } from "@/lib/work/io";
import { BackLink, Badge, Gate, NoItems, PageHead, Panel, Pic } from "../kit";
import { QRPanel } from "./qr";

export const statusTone = (s: EpisodeStatus) => (s === "published" ? "good" : s === "processing" ? "info" : s === "review" ? "warn" : "idle") as "good" | "info" | "warn" | "idle";

export function ShowPage({ showId }: { showId: string }) {
  const d = useData(() => api.studio.show(showId), [showId]);
  return (
    <Gate {...d} retry={d.reload}>
      {(s) => (
        <>
          <PageHead back={<BackLink href="/studio/shows">All shows</BackLink>} title={s.title} sub={s.can_edit ? undefined : "You can view this show but not change it."} />
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_22rem]">
            <div className="grid content-start gap-14">
              <Seasons show={s} onChange={d.reload} />
              <QRPanel show={s} />
            </div>
            <div className="grid content-start gap-5"><Details show={s} onChange={d.reload} /><Poster show={s} onChange={d.reload} /></div>
          </div>
        </>
      )}
    </Gate>
  );
}

function Seasons({ show, onChange }: { show: StudioShowDetail; onChange: () => void }) {
  const { busy, run } = useRun();
  const lastS = show.seasons.at(-1);
  const [season, setSeason] = useState(String(lastS?.number ?? 1));
  const [number, setNumber] = useState(String((lastS?.episodes.at(-1)?.number ?? 0) + 1));
  const [title, setTitle] = useState("");
  useEffect(() => { setNumber(String((show.seasons.find((x) => x.number === Number(season))?.episodes.at(-1)?.number ?? 0) + 1)); }, [season, show.seasons]);
  return (
    <Panel bare title="Seasons and episodes">
      {show.seasons.length === 0 ? <NoItems title="No episodes yet">{show.can_edit ? "Create the first episode below, then upload its video." : "Nothing has been added yet."}</NoItems> : (
        <div className="grid gap-4">
          {show.seasons.map((se) => (
            <div key={se.id}>
              <h3 className="mb-1 text-sm font-semibold text-muted">Season {se.number}</h3>
              <ul className="divide-y divide-hair rounded-card border border-hair">
                {se.episodes.map((e) => (
                  <li key={e.id}><Link href={`/studio/episodes/${e.id}`} className="flex min-h-12 flex-wrap items-center justify-between gap-2 px-3 py-2 hover:bg-text/5"><span className="[overflow-wrap:anywhere]"><span className="tc mr-2">E{e.number}</span>{e.title || `Episode ${e.number}`}</span><span className="flex gap-1.5">{!e.has_video && <Badge>No video</Badge>}<Badge tone={statusTone(e.status)}>{humanize(e.status)}</Badge></span></Link></li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      {show.can_edit && (
        <form className="mt-5 grid gap-3 border-t border-hair pt-4 sm:grid-cols-[6rem_6rem_1fr_auto] sm:items-end" onSubmit={async (e) => {
          e.preventDefault();
          if (await run(() => api.studio.createEpisode(show.id, { season: Number(season), number: Number(number), title: title.trim() || undefined }), "Episode created.")) { setTitle(""); onChange(); }
        }}>
          <Field label="Season"><Input type="number" min={1} required value={season} onChange={(e) => setSeason(e.target.value)} /></Field>
          <Field label="Episode"><Input type="number" min={1} required value={number} onChange={(e) => setNumber(e.target.value)} /></Field>
          <Field label="Title (optional)"><Input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
          <Button type="submit" variant="secondary" busy={busy}>Create episode</Button>
        </form>
      )}
    </Panel>
  );
}

function Details({ show, onChange }: { show: StudioShowDetail; onChange: () => void }) {
  const { busy, run } = useRun();
  const [f, setF] = useState({ title: show.title, title_ar: show.title_ar ?? "", synopsis: show.synopsis, year: show.year?.toString() ?? "", credit: show.credit ?? "" });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF((x) => ({ ...x, [k]: e.target.value }));
  const ro = !show.can_edit;
  return (
    <Panel bare title="Details">
      <form className="grid gap-3" onSubmit={async (e) => { e.preventDefault(); if (await run(() => api.studio.updateShow(show.id, { title: f.title.trim(), title_ar: f.title_ar.trim() || null, synopsis: f.synopsis, year: f.year ? Number(f.year) : null, credit: f.credit || null }), "Show saved.")) onChange(); }}>
        <Field label="Title"><Input required readOnly={ro} value={f.title} onChange={set("title")} /></Field>
        <Field label="Title in Arabic"><Input dir="rtl" lang="ar" readOnly={ro} value={f.title_ar} onChange={set("title_ar")} /></Field>
        <Field label="Year"><Input type="number" readOnly={ro} value={f.year} onChange={set("year")} /></Field>
        <Field label="Synopsis"><Textarea rows={3} readOnly={ro} value={f.synopsis} onChange={set("synopsis")} /></Field>
        <Field label="Credit line"><Input readOnly={ro} value={f.credit} onChange={set("credit")} /></Field>
        {!ro && <Button type="submit" variant="secondary" busy={busy} className="justify-self-start">Save</Button>}
      </form>
    </Panel>
  );
}

function Poster({ show, onChange }: { show: StudioShowDetail; onChange: () => void }) {
  const { busy, run } = useRun();
  const [err, setErr] = useState<string | null>(null);
  return (
    <Panel bare title="Poster" className="border-t border-hair pt-8">
      <div className="flex gap-4"><Pic src={show.poster_url} alt={`Poster of ${show.title}`} className="h-36 w-24 shrink-0 rounded-frame" />
        {show.can_edit && (
          <div className="grid content-start gap-2">
            <Field label="Replace poster" hint="PNG, JPEG or WebP, up to 10 MB." error={err}>
              <Input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy} onChange={async (e) => {
                const f = e.target.files?.[0]; e.target.value = "";
                if (!f) return;
                const bad = imageError(f); setErr(bad); if (bad) return;
                if (await run(() => api.studio.poster(show.id, f), "Poster updated.")) onChange();
              }} />
            </Field>
          </div>
        )}
      </div>
    </Panel>
  );
}
