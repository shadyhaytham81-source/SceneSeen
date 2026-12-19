"use client";
import Link from "next/link";
import { RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { timecode } from "@sceneseen/api-client";
import { api } from "@/lib/api";
import { Button, Field, Input, Select } from "@/components/ui";
import { opsApi } from "@/lib/ops/api";
import { OpsError } from "@/lib/ops/http";
import { epLabel, useEpisodes } from "@/lib/ops/episodes";
import type { IndexEpisode, RecognitionResult, RecognitionScene } from "@/lib/ops/types";
import { useData } from "@/lib/use-data";
import { useRun } from "@/lib/work/context";
import { errMsg, fmtInt, humanize, relTime } from "@/lib/work/format";
import { Badge, Gate, Modal, PageHead, Panel, Pic } from "../work/kit";
import { ImageDrop } from "./imagedrop";

const tone = (o: string) => (o === "recognised" ? "good" : o === "ambiguous" ? "warn" : "idle") as "good" | "warn" | "idle";

export function RecognitionLab() {
  return (
    <>
      <PageHead title="Recognition Lab" sub="Find out why a photo was, or was not, matched to a scene." />
      <div className="grid gap-14"><PhotoTest /><IndexPanel /></div>
    </>
  );
}

function PhotoTest() {
  const eps = useEpisodes();
  const [file, setFile] = useState<File | null>(null);
  const [episode, setEpisode] = useState(""); const [pub, setPub] = useState(false);
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const [res, setRes] = useState<RecognitionResult | null>(null);
  const [wall, setWall] = useState<number | null>(null);
  const go = async () => {
    if (!file) return;
    setBusy(true); setErr(null); setRes(null);
    const t = performance.now();
    try { const r = await opsApi.recognition(file, { episode_id: episode || undefined, published_only: pub }); setWall(Math.round(performance.now() - t)); setRes(r); }
    catch (e) { setErr(e instanceof OpsError && e.status === 503 ? "The AI models are not available on this server." : errMsg(e)); }
    finally { setBusy(false); }
  };
  return (
    <section aria-labelledby="pt-h">
      <h2 id="pt-h" className="mb-4 text-[13px] font-medium text-muted">Test a photo</h2>
      <div className="grid gap-x-12 gap-y-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <form className="grid content-start gap-4" onSubmit={(e) => { e.preventDefault(); void go(); }}>
          <ImageDrop file={file} onFile={(f) => { setFile(f); setRes(null); setErr(null); }} label="Photo to recognise" disabled={busy} />
          <Field label="Search in"><Select value={episode} onChange={(e) => setEpisode(e.target.value)}><option value="">Every episode</option>{(eps.data?.items ?? []).map((x) => <option key={x.id} value={x.id}>{epLabel(x)} ({humanize(x.status)})</option>)}</Select></Field>
          <label className="flex min-h-11 items-center gap-3 text-sm"><input type="checkbox" className="size-5" checked={pub} onChange={(e) => setPub(e.target.checked)} />Published episodes only (what viewers’ scans search)</label>
          <div><Button type="submit" busy={busy} disabled={!file}>Run recognition</Button></div>
          <p className="text-xs text-muted">The photo is processed in memory and is not stored.</p>
        </form>
        <div aria-live="polite">
          {busy && <p role="status" className="text-sm text-muted">Analysing the photo…</p>}
          {err && <p role="alert" className="rounded-card border border-stop/60 bg-stop/10 px-3 py-2 text-sm">{err}</p>}
          {!busy && !err && !res && <p className="text-sm text-muted">Choose a photo and run it. Each step the scanner takes is shown here.</p>}
          {res && file && <Result r={res} file={file} wall={wall} />}
        </div>
      </div>
    </section>
  );
}

const ms = (n: number) => `${n.toFixed(n < 10 ? 1 : 0)} ms`;

function Result({ r, file, wall }: { r: RecognitionResult; file: File; wall: number | null }) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => { const u = URL.createObjectURL(file); setSrc(u); return () => URL.revokeObjectURL(u); }, [file]);
  const top = r.candidates[0] ?? r.scenes[0];
  const pre = r.preprocess;
  const [w, h] = pre?.input_size ?? [0, 0];
  return (
    <div className="grid gap-10">
      <div className="grid gap-2 border-b border-hair pb-6">
        <p className="flex flex-wrap items-center gap-3"><Badge tone={tone(r.outcome)}>{humanize(r.outcome)}</Badge><span className="text-lg">{r.decision.reason}</span></p>
        {top && r.outcome !== "unknown" && <p className="text-sm text-muted">Best match: <b className="text-text">{top.show_title} · S{top.season} E{top.episode}{top.scene_number ? ` · scene ${top.scene_number}` : ""}</b> at <b className="tc text-text">{timecode(r.estimated_time ?? top.time)}</b>{r.estimated_time === null ? "" : " (estimated position of the photo in the episode)"}.</p>}
        <p className="text-xs text-muted">Searched {r.searched}. {fmtInt(r.frames_searched)} indexed frames compared. Decision rule: accept at {r.decision.rule.accept_matched_points}+ matched points with a lead of {r.decision.rule.margin}, suggest at {r.decision.rule.suggest_matched_points}+, minimum cosine {r.decision.rule.min_cosine}. This photo: top scene {r.decision.top_matched_points} points, next {r.decision.second_matched_points}.</p>
      </div>

      <Panel bare title="Preprocessing">
        <div className="grid gap-4 sm:grid-cols-2">
          <figure className="grid gap-1.5"><div className="relative w-full overflow-hidden rounded-[12px] bg-raised">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {src && <img src={src} alt="The photo you sent" className="w-full" />}
            {pre && w > 0 && <svg aria-hidden viewBox={`0 0 ${w} ${h}`} className="pointer-events-none absolute inset-0 size-full">{pre.screens.map((s, i) => <polygon key={i} points={s.quad.map((p) => p.join(",")).join(" ")} fill="none" stroke="var(--color-gold)" strokeWidth={Math.max(2, w / 300)} />)}</svg>}
          </div><figcaption className="text-xs text-muted">Photo{pre ? `, ${w}×${h} px after resizing` : ""}. {pre?.screens.length ? `${pre.screens.length} screen${pre.screens.length === 1 ? "" : "s"} outlined.` : "No screen found; the whole photo is used."}</figcaption></figure>
          {pre?.screens.map((s, i) => <figure key={i} className="grid gap-1.5">{/* eslint-disable-next-line @next/next/no-img-element */}<img src={s.rectified_jpeg} alt={`Screen ${i + 1}, straightened`} className="w-full rounded-[12px] bg-raised object-contain" /><figcaption className="text-xs text-muted">Screen {i + 1} straightened, {s.rectified_size[0]}×{s.rectified_size[1]} px</figcaption></figure>)}
        </div>
        {pre && <div className="w-scroll mt-4" tabIndex={0} role="region" aria-label="Views searched"><table className="w-table"><caption className="sr-only">Views the scanner searched with</caption><thead><tr><th scope="col">View</th><th scope="col">Size</th><th scope="col">Black bars trimmed</th></tr></thead><tbody>{pre.views.map((v, i) => <tr key={i}><td>{v.kind === "screen" ? "Straightened screen" : "Whole photo"}</td><td className="tabular-nums">{v.size[0]}×{v.size[1]}</td><td className="tc">{v.letterbox_trim ? `kept ${v.letterbox_trim.join(", ")}` : "none"}</td></tr>)}</tbody></table></div>}
      </Panel>

      <Panel bare title={`Candidate scenes (${r.scenes.length})`}>
        {r.scenes.length === 0 ? <p className="text-sm text-muted">Nothing indexed looks like this photo.</p> : <SceneTable rows={r.scenes} />}
        <p className="mt-2 text-xs text-muted">“Cosine” is visual similarity between vectors, not a probability. Matched points are geometric agreements and decide the outcome.</p>
      </Panel>

      {r.top_frames.length > 0 && <Panel bare title="Nearest indexed frames"><div className="w-scroll" tabIndex={0} role="region" aria-label="Nearest frames"><table className="w-table"><caption className="sr-only">Nearest indexed frames</caption><thead><tr><th scope="col">Episode</th><th scope="col">Scene</th><th scope="col" className="num">Time</th><th scope="col" className="num">Cosine</th><th scope="col" className="num">Matched points</th><th scope="col">View</th></tr></thead>
        <tbody>{r.top_frames.map((f) => <tr key={f.frame_id}><td>{f.show_title}</td><td>{f.scene_number ?? "–"}</td><td className="num tc">{timecode(f.time)}</td><td className="num">{f.cosine.toFixed(3)}</td><td className="num">{f.matched_points}</td><td>{f.view ? humanize(f.view) : "–"}</td></tr>)}</tbody></table></div></Panel>}

      <Panel bare title="Time spent">
        <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">{Object.entries(r.timings_ms).map(([k, v]) => <div key={k}><dt className="text-xs text-muted">{humanize(k.replace("query_features", "query features"))}</dt><dd className="tabular-nums">{ms(v)}</dd></div>)}{wall !== null && <div><dt className="text-xs text-muted">Round trip in your browser</dt><dd className="tabular-nums">{ms(wall)}</dd></div>}</dl>
      </Panel>

      {top && r.outcome !== "unknown" && top.scene_id && <SceneObjects scene={top} />}
    </div>
  );
}

function SceneTable({ rows }: { rows: RecognitionScene[] }) {
  return (
    <div className="w-scroll" tabIndex={0} role="region" aria-label="Candidate scenes"><table className="w-table"><caption className="sr-only">Candidate scenes, best first</caption><thead><tr><th scope="col">#</th><th scope="col">Episode</th><th scope="col">Scene</th><th scope="col" className="num">Time</th><th scope="col" className="num">Cosine</th><th scope="col" className="num">Matched points</th></tr></thead>
      <tbody>{rows.map((s, i) => <tr key={`${s.scene_id}-${i}`}><td className="tabular-nums">{i + 1}</td><td><Link className="hover:underline" href={`/studio/library/episodes/${s.episode_id}`}>{s.show_title} · S{s.season} E{s.episode}</Link></td><td>{s.scene_number ?? "–"}</td><td className="num tc">{timecode(s.time)}</td><td className="num">{s.visual_similarity.toFixed(3)}</td><td className="num">{s.matched_points}</td></tr>)}</tbody></table></div>
  );
}

function SceneObjects({ scene }: { scene: RecognitionScene }) {
  const d = useData(() => api.studio.objects(scene.episode_id, { scene_id: scene.scene_id ?? undefined, limit: 50 }), [scene.episode_id, scene.scene_id]);
  return (
    <Panel bare title={`Objects and products in scene ${scene.scene_number ?? ""}`}>
      <Gate {...d} retry={d.reload} empty={d.data && d.data.items.length === 0 ? <p className="text-sm text-muted">The analysis found no objects in this scene.</p> : undefined}>{(r) => (
        <ul className="grid gap-2 sm:grid-cols-2">{r.items.map((o) => (
          <li key={o.id} className="flex items-center gap-3 rounded-[14px] border border-hair p-2 text-sm"><Pic src={o.crop_url} alt="" className="size-14 shrink-0 rounded-[10px]" />
            <span className="min-w-0"><span className="block truncate font-medium">{o.label}</span><span className="block text-xs text-muted">{o.category} · {o.review.replace("_", " ")}</span>
              {o.placement ? <span className="block truncate text-gold">Exact: {o.placement.product?.title ?? o.placement.brand ?? "identified"}</span> : o.pending ? <span className="block text-xs text-muted">Identification pending</span> : <span className="block text-xs text-muted">Not identified</span>}</span></li>))}</ul>
      )}</Gate>
    </Panel>
  );
}

function IndexPanel() {
  const d = useData(() => opsApi.indexHealth(), [], { poll: () => 15000 });
  const [rebuild, setRebuild] = useState<IndexEpisode | null>(null);
  return (
    <section aria-labelledby="ix-h">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h2 id="ix-h" className="text-[13px] font-medium text-muted">Index health</h2><Button size="sm" variant="ghost" onClick={d.reload}><RefreshCw aria-hidden className="size-4" />Refresh</Button></div>
      <Gate {...d} retry={d.reload}>{(h) => (
        <div className="grid gap-6">
          <p className="flex flex-wrap gap-x-6 gap-y-1 text-sm tabular-nums text-muted"><span><b className="text-text">{fmtInt(h.totals.frames)}</b> frames in <b className="text-text">{h.totals.episodes}</b> episodes</span><span><b className="text-text">{h.totals.episodes_without_index}</b> without an index</span><span>one frame every {h.sampling.every_seconds} s</span><span>index scheme <span className="tc">{h.index_version}</span></span><span>product vectors: {h.product_embeddings.version}{h.product_embeddings.stale ? <b className="text-gold"> · {fmtInt(h.product_embeddings.stale)} out of date</b> : " · up to date"}</span></p>
          {h.failed_jobs.length > 0 && <div role="alert" className="rounded-[14px] border border-stop/60 bg-stop/10 px-4 py-3 text-sm"><p className="mb-1 font-medium">{h.failed_jobs.length} indexing {h.failed_jobs.length === 1 ? "job" : "jobs"} failed</p><ul className="grid gap-1">{h.failed_jobs.slice(0, 5).map((j) => <li key={j.id} className="tc [overflow-wrap:anywhere]">{relTime(j.at)} · {j.error ?? "no message"}</li>)}</ul><Link className="mt-2 inline-block underline underline-offset-4" href="/control/queue">Open the queue</Link></div>}
          <div className="w-scroll" tabIndex={0} role="region" aria-label="Recognition index by episode"><table className="w-table"><caption className="sr-only">Recognition index by episode</caption>
            <thead><tr><th scope="col">Episode</th><th scope="col">Status</th><th scope="col" className="num">Frames</th><th scope="col" className="num">Seconds per frame</th><th scope="col" className="num">Largest gap</th><th scope="col">Index</th><th scope="col">Problems</th><th scope="col"><span className="sr-only">Rebuild</span></th></tr></thead>
            <tbody>{h.episodes.map((e) => (
              <tr key={e.episode_id}><td className="font-medium">{e.show} · S{e.season} E{e.episode}</td><td><Badge tone={e.published ? "good" : "idle"}>{humanize(e.status)}</Badge></td><td className="num">{fmtInt(e.frames)}</td><td className="num">{e.coverage_seconds_per_frame ?? "–"}</td><td className="num">{e.largest_gap_s !== null ? `${e.largest_gap_s} s` : "–"}</td>
                <td>{e.frames === 0 ? <Badge tone="bad">None</Badge> : e.up_to_date ? <Badge tone="good">Current</Badge> : <Badge tone="warn">Old</Badge>}{e.indexed_at && <span className="ml-2 text-xs text-muted">{relTime(e.indexed_at)}</span>}</td>
                <td className="max-w-64 text-xs [overflow-wrap:anywhere]">{e.problems.length ? e.problems.join("; ") : <span className="text-muted">None</span>}</td>
                <td><Button size="sm" variant="secondary" onClick={() => setRebuild(e)}>Rebuild<span className="sr-only"> index for {e.show} S{e.season} E{e.episode}</span></Button></td></tr>))}</tbody></table></div>
          <RebuildDialog ep={rebuild} defaultEvery={h.sampling.every_seconds} onClose={() => setRebuild(null)} onDone={d.reload} />
        </div>
      )}</Gate>
    </section>
  );
}

function RebuildDialog({ ep, defaultEvery, onClose, onDone }: { ep: IndexEpisode | null; defaultEvery: number; onClose: () => void; onDone: () => void }) {
  const { busy, run } = useRun();
  const [every, setEvery] = useState("");
  const [job, setJob] = useState<string | null>(null);
  useEffect(() => { setEvery(""); setJob(null); }, [ep]);
  return (
    <Modal open={!!ep} onClose={onClose} title="Rebuild the recognition index">
      {ep && (
        <form className="grid gap-4" onSubmit={async (e) => { e.preventDefault(); const r = await run(() => opsApi.rebuildIndex(ep.episode_id, every ? { every_seconds: Number(every) } : {}), "Rebuild queued."); if (r) { setJob(r.job_id); onDone(); } }}>
          <p className="text-sm">{ep.show} · S{ep.season} E{ep.episode} has {fmtInt(ep.frames)} indexed frames. The index is rebuilt from the stored video; recognition keeps working on the old index until the job finishes.</p>
          <Field label="Seconds between frames (optional)" hint={`Platform default: ${defaultEvery}. Smaller means a denser, slower index.`}><Input type="number" min={0.25} max={30} step="0.25" value={every} onChange={(e) => setEvery(e.target.value)} /></Field>
          {job ? <p role="status" className="text-sm">Queued. <Link className="underline underline-offset-4" href="/control/queue">Watch it in the queue</Link></p> : null}
          <div className="flex flex-wrap justify-end gap-2"><Button variant="secondary" onClick={onClose}>{job ? "Close" : "Cancel"}</Button>{!job && <Button type="submit" busy={busy}>Rebuild index</Button>}</div>
        </form>
      )}
    </Modal>
  );
}
