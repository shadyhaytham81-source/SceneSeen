"use client";
import Link from "next/link";
import { useState } from "react";
import { Button, Field, Input, Select, Textarea, btn } from "@/components/ui";
import { opsApi } from "@/lib/ops/api";
import type { OpsEpisodeRow, ShowKind } from "@/lib/ops/types";
import { useData } from "@/lib/use-data";
import { useRun } from "@/lib/work/context";
import { fmtDate, humanize } from "@/lib/work/format";
import { PAGE, useDebounced } from "@/lib/work/hooks";
import { EpisodeWorkspace } from "../work/studio/episode";
import { statusTone } from "../work/studio/show";
import { BackLink, Badge, Gate, NoItems, PageHead, Pager, Panel, Pic, SearchBox } from "../work/kit";

const KIND: Record<ShowKind, string> = { series: "Series", movie: "Movie", standalone: "Standalone" };
const mbOf = (n: number | null) => (n ? `${(n / 1048576).toFixed(n > 1e8 ? 0 : 1)} MB` : "–");

export function Library() {
  const [q, setQ] = useState(""); const [kind, setKind] = useState(""); const [offset, setOffset] = useState(0);
  const dq = useDebounced(q);
  const d = useData(() => opsApi.shows({ q: dq || undefined, kind: (kind || undefined) as ShowKind | undefined, limit: PAGE, offset }), [dq, kind, offset]);
  return (
    <>
      <PageHead title="Content Library" sub="Every series, movie and standalone video on the platform, across productions." actions={<Link href="/studio/upload" className={btn("primary")}>Upload content</Link>} />
      <div className="mb-4 flex flex-wrap items-end gap-3"><SearchBox value={q} onChange={(v) => { setQ(v); setOffset(0); }} label="Search by title (English or Arabic)" />
        <div className="w-44"><Field label="Type"><Select value={kind} onChange={(e) => { setKind(e.target.value); setOffset(0); }}><option value="">All</option>{(Object.keys(KIND) as ShowKind[]).map((k) => <option key={k} value={k}>{KIND[k]}</option>)}</Select></Field></div></div>
      <Gate {...d} retry={d.reload} empty={d.data && d.data.items.length === 0 ? <NoItems title={dq || kind ? "Nothing matches" : "No content yet"} action={<Link href="/studio/upload" className={btn("primary")}>Upload content</Link>}>{dq || kind ? "Try another title or type." : "Create a title and upload its video."}</NoItems> : undefined}>{(r) => (
        <>
          <div className="w-scroll" tabIndex={0} role="region" aria-label="Content table"><table className="w-table"><caption className="sr-only">Series, movies and standalone videos</caption>
            <thead><tr><th scope="col">Title</th><th scope="col">Type</th><th scope="col">Release</th><th scope="col" className="num">Episodes</th><th scope="col">Production</th></tr></thead>
            <tbody>{r.items.map((s) => (
              <tr key={s.id}><td><Link href={`/studio/library/shows/${s.id}`} className="flex items-center gap-3 font-medium"><Pic src={s.poster_url} alt="" className="h-14 w-10 shrink-0 rounded-frame" /><span className="min-w-0"><span className="block [overflow-wrap:anywhere] hover:underline">{s.title}</span>{s.title_ar && <span dir="rtl" lang="ar" className="block text-xs font-normal text-muted">{s.title_ar}</span>}</span></Link></td>
                <td>{KIND[s.kind]}</td><td className="tabular-nums">{s.release_date ? fmtDate(s.release_date) : s.year ?? "–"}</td><td className="num">{s.episodes ?? "–"}</td><td>{s.org_name ?? "–"}</td></tr>))}</tbody></table></div>
          <Pager total={r.total} offset={offset} onChange={setOffset} />
        </>
      )}</Gate>
    </>
  );
}

export function ShowDetail({ showId }: { showId: string }) {
  const d = useData(() => opsApi.show(showId), [showId]);
  const { busy, run } = useRun();
  const [f, setF] = useState<{ title: string; title_ar: string; description: string; release_date: string; year: string; credit: string } | null>(null);
  const [ne, setNe] = useState({ season: "1", number: "", title: "", title_ar: "", release: "" });
  return (
    <Gate {...d} retry={d.reload}>{(s) => {
      const form = f ?? { title: s.title, title_ar: s.title_ar ?? "", description: s.description, release_date: s.release_date?.slice(0, 10) ?? "", year: s.year ? String(s.year) : "", credit: s.credit ?? "" };
      const all = s.seasons.flatMap((x) => x.episodes);
      return (
        <>
          <PageHead back={<BackLink href="/studio/library">Content Library</BackLink>} title={s.title} sub={<>{KIND[s.kind]}{s.year ? ` · ${s.year}` : ""}{s.org_name ? ` · ${s.org_name}` : ""}{s.title_ar && <> · <span dir="rtl" lang="ar">{s.title_ar}</span></>}</>} />
          <div className="grid gap-x-16 gap-y-12 xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
            <Panel bare title="Details">
              <form className="grid gap-4" onSubmit={async (e) => { e.preventDefault(); if (await run(() => opsApi.updateShow(s.id, { title: form.title.trim(), title_ar: form.title_ar.trim() || null, description: form.description, release_date: form.release_date || null, year: form.year ? Number(form.year) : null, credit: form.credit.trim() || null }), "Saved.")) { setF(null); d.reload(); } }}>
                <Field label="Title"><Input required value={form.title} maxLength={200} onChange={(e) => setF({ ...form, title: e.target.value })} /></Field>
                <Field label="Arabic title"><Input dir="rtl" lang="ar" value={form.title_ar} maxLength={200} onChange={(e) => setF({ ...form, title_ar: e.target.value })} /></Field>
                <Field label="Description"><Textarea value={form.description} maxLength={4000} onChange={(e) => setF({ ...form, description: e.target.value })} /></Field>
                <div className="grid grid-cols-2 gap-3"><Field label="Release date"><Input type="date" value={form.release_date} onChange={(e) => setF({ ...form, release_date: e.target.value })} /></Field><Field label="Year"><Input type="number" min={1900} max={2100} value={form.year} onChange={(e) => setF({ ...form, year: e.target.value })} /></Field></div>
                <Field label="Credit"><Input value={form.credit} maxLength={500} onChange={(e) => setF({ ...form, credit: e.target.value })} /></Field>
                <div><Button type="submit" busy={busy} disabled={!f}>Save details</Button></div>
              </form>
            </Panel>
            <div className="grid content-start gap-10">
              <Panel bare title={`Episodes (${all.length})`}>
                {all.length === 0 ? <p className="text-sm text-muted">No episodes yet.{s.kind === "series" ? " Add one below." : ""}</p> : <EpisodeTable rows={all} kind={s.kind} />}
              </Panel>
              {s.kind === "series" && (
                <Panel bare title="Add an episode">
                  <form className="grid gap-3 sm:grid-cols-2" onSubmit={async (e) => { e.preventDefault(); if (await run(() => opsApi.createEpisode(s.id, { season: Number(ne.season), number: Number(ne.number), title: ne.title.trim() || undefined, title_ar: ne.title_ar.trim() || null, release_at: ne.release ? new Date(ne.release).toISOString() : null }), "Episode added.")) { setNe({ ...ne, number: "", title: "", title_ar: "", release: "" }); d.reload(); } }}>
                    <Field label="Season"><Input type="number" min={1} required value={ne.season} onChange={(e) => setNe({ ...ne, season: e.target.value })} /></Field>
                    <Field label="Episode number"><Input type="number" min={1} required value={ne.number} onChange={(e) => setNe({ ...ne, number: e.target.value })} /></Field>
                    <Field label="Title (optional)"><Input value={ne.title} maxLength={200} onChange={(e) => setNe({ ...ne, title: e.target.value })} /></Field>
                    <Field label="Arabic title (optional)"><Input dir="rtl" lang="ar" value={ne.title_ar} maxLength={200} onChange={(e) => setNe({ ...ne, title_ar: e.target.value })} /></Field>
                    <Field label="Release date (optional)"><Input type="date" value={ne.release} onChange={(e) => setNe({ ...ne, release: e.target.value })} /></Field>
                    <div className="self-end"><Button type="submit" variant="secondary" busy={busy}>Add episode</Button></div>
                  </form>
                </Panel>
              )}
            </div>
          </div>
        </>
      );
    }}</Gate>
  );
}

function EpisodeTable({ rows, kind }: { rows: OpsEpisodeRow[]; kind: ShowKind }) {
  return (
    <div className="w-scroll" tabIndex={0} role="region" aria-label="Episodes"><table className="w-table"><caption className="sr-only">Episodes</caption><thead><tr><th scope="col">Episode</th><th scope="col">Status</th><th scope="col">Video</th><th scope="col">Length</th><th scope="col">Release</th></tr></thead>
      <tbody>{rows.map((e) => <tr key={e.id}><td><Link className="font-medium hover:underline" href={`/studio/library/episodes/${e.id}`}>{kind === "series" ? `S${e.season} E${e.number}${e.title ? ` ${e.title}` : ""}` : e.title || e.show_title}</Link></td><td><Badge tone={statusTone(e.status)}>{humanize(e.status)}</Badge></td>
        <td>{e.has_video ? mbOf(e.video_bytes) : <Link className="underline underline-offset-4" href={`/studio/upload?episode=${e.id}`}>Upload</Link>}</td><td className="tabular-nums">{e.duration ? `${Math.floor(e.duration / 60)}:${String(Math.round(e.duration % 60)).padStart(2, "0")}` : "–"}</td><td className="tabular-nums">{e.release_at ? fmtDate(e.release_at) : "–"}</td></tr>)}</tbody></table></div>
  );
}

export function EpisodePage({ episodeId }: { episodeId: string }) {
  const d = useData(() => opsApi.episode(episodeId), [episodeId]);
  const { busy, run } = useRun();
  const [f, setF] = useState<{ title: string; title_ar: string; description: string; release: string } | null>(null);
  return (
    <>
      <div className="mb-4"><BackLink href={d.data ? `/studio/library/shows/${d.data.show_id}` : "/studio/library"}>{d.data?.show_title ?? "Content Library"}</BackLink></div>
      {d.data && (
        <details className="mb-6 rounded-[18px] border border-hair px-4 py-1 open:pb-4">
          <summary className="min-h-11 cursor-pointer text-sm font-medium">Titles, description and release date{d.data.title_ar ? <span dir="rtl" lang="ar" className="ms-3 font-normal text-muted">{d.data.title_ar}</span> : null}</summary>
          {(() => { const e = d.data; const v = f ?? { title: e.title, title_ar: e.title_ar ?? "", description: e.description, release: e.release_at?.slice(0, 10) ?? "" };
            return (
              <form className="mt-3 grid gap-3 sm:grid-cols-2" onSubmit={async (ev) => { ev.preventDefault(); if (await run(() => opsApi.updateEpisode(e.id, { title: v.title.trim(), title_ar: v.title_ar.trim() || null, description: v.description, release_at: v.release ? new Date(v.release).toISOString() : null }), "Saved.")) { setF(null); d.reload(); } }}>
                <Field label="Title"><Input value={v.title} maxLength={200} onChange={(x) => setF({ ...v, title: x.target.value })} /></Field>
                <Field label="Arabic title"><Input dir="rtl" lang="ar" value={v.title_ar} maxLength={200} onChange={(x) => setF({ ...v, title_ar: x.target.value })} /></Field>
                <div className="sm:col-span-2"><Field label="Description"><Textarea rows={3} value={v.description} maxLength={4000} onChange={(x) => setF({ ...v, description: x.target.value })} /></Field></div>
                <Field label="Release date"><Input type="date" value={v.release} onChange={(x) => setF({ ...v, release: x.target.value })} /></Field>
                <div className="self-end"><Button type="submit" variant="secondary" busy={busy} disabled={!f}>Save</Button></div>
              </form>); })()}
        </details>
      )}
      <EpisodeWorkspace episodeId={episodeId} />
    </>
  );
}
