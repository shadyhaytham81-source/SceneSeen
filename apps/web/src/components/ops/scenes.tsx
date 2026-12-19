"use client";
import { Pause, Play } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { timecode, type Instance, type StudioEpisode, type Timeline } from "@sceneseen/api-client";
import { Button } from "@/components/ui";
import { api } from "@/lib/api";
import { epLabel, useEpisodeParam, useEpisodes } from "@/lib/ops/episodes";
import { useData } from "@/lib/use-data";
import { at } from "@/lib/work/boundaries";
import { bestAppearance, middleOf, overlayFor } from "@/lib/work/frame";
import { sceneNames } from "@/lib/work/scenes";
import { cx } from "@/components/ui";
import { Badge, Gate, NoItems, PageHead, Panel, Pic } from "../work/kit";
import { EpisodeSelect } from "./common";
import { reviewText, reviewTone } from "../work/studio/inspector";

export function SceneExplorer() {
  const [id, setId] = useEpisodeParam();
  const eps = useEpisodes();
  const ep = useData(() => (id ? api.studio.episode(id) : Promise.resolve(null)), [id]);
  return (
    <>
      <PageHead title="Scene Explorer" sub="Walk an episode scene by scene. A box is drawn only on a frame where the detector actually saw the object." />
      <Gate {...eps} retry={eps.reload}>{(r) => (
        <div className="grid gap-8">
          <div className="max-w-xl"><EpisodeSelect episodes={r.items.filter((e) => e.status !== "draft" || e.id === id)} total={r.total} value={id} onChange={setId} /></div>
          {!id ? (r.items.some((e) => e.status !== "draft") ? <p className="text-muted">Choose an episode to explore.</p> : <NoItems title="Nothing to explore yet">Episodes appear here after their video has been analysed.</NoItems>) : (
            <Gate {...ep} retry={ep.reload}>{(e) => e && <Explorer key={e.id} ep={e} label={epLabel({ show_title: e.show.title, show_kind: e.show.kind, season: e.season, number: e.number, title: e.title })} />}</Gate>
          )}
        </div>
      )}</Gate>
    </>
  );
}

function Explorer({ ep, label }: { ep: StudioEpisode; label: string }) {
  const tlq = useData(() => api.studio.timeline(ep.id), [ep.id]);
  const objs = useData(() => api.studio.objects(ep.id, { limit: 200 }), [ep.id]);
  const tl = tlq.data;
  if (tlq.error && !tl) return <Gate data={null} error={tlq.error} loading={false} retry={tlq.reload}>{() => null}</Gate>;
  if (!tl) return <Gate data={null} error={null} loading>{() => null}</Gate>;
  if (tl.scenes.length === 0) return <NoItems title="This episode has no scenes yet">{ep.has_video ? "Run the analysis from Content Library to find shots and scenes." : "Upload the video first."}</NoItems>;
  return <Body ep={ep} tl={tl} items={objs.data?.items ?? []} loading={objs.loading && !objs.data} label={label} />;
}

function Body({ ep, tl, items, loading, label }: { ep: StudioEpisode; tl: Timeline; items: Instance[]; loading: boolean; label: string }) {
  const video = useRef<HTMLVideoElement>(null);
  const [t, setT] = useState(0); const [paused, setPaused] = useState(true); const [seeking, setSeeking] = useState(false);
  const [dim, setDim] = useState<{ w: number; h: number } | null>(null); const [dur, setDur] = useState(0);
  const [sel, setSel] = useState<string | null>(null);
  const names = useMemo(() => sceneNames(tl.scenes, items), [tl.scenes, items]);
  const scene = at(tl.scenes, t) ?? tl.scenes[0];
  const shotScene = useMemo(() => new Map(tl.shots.map((s) => [s.id, s.scene_id])), [tl.shots]);
  const inScene = useCallback((sid: string) => items.filter((i) => i.shot_ids.some((h) => shotScene.get(h) === sid)), [items, shotScene]);
  const here = inScene(scene.id);
  const det = useData(() => (sel ? api.studio.object(ep.id, sel) : Promise.resolve(null)), [ep.id, sel]);
  const seek = useCallback((s: number) => { const v = video.current; if (!v) return; v.pause(); if (Math.abs(v.currentTime - s) > 0.02) setSeeking(true); v.currentTime = s; setT(s); }, []);
  const want = useRef<string | null>(null);
  useEffect(() => { const d = det.data; if (!d || want.current !== d.id) return; want.current = null; const o = bestAppearance(d.occurrences); if (o) seek(middleOf(o)); }, [det.data, seek]);
  const inst = det.data;
  const overlay = inst ? overlayFor(inst.occurrences, { paused, seeking, t }) : null;
  const toggle = () => { const v = video.current; if (v) void (v.paused ? v.play() : v.pause()); };
  return (
    <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_22rem]">
      <div className="grid min-w-0 content-start gap-5">
        {ep.video_url ? (
          <div className="relative mx-auto w-full overflow-hidden rounded-[20px] border border-hair bg-black" style={{ aspectRatio: dim ? `${dim.w} / ${dim.h}` : "16 / 9" }}>
            <video ref={video} src={ep.video_url} preload="metadata" playsInline onClick={toggle} aria-label={`Video, ${label}`} className="absolute inset-0 size-full"
              onLoadedMetadata={(e) => setDim({ w: e.currentTarget.videoWidth || 16, h: e.currentTarget.videoHeight || 9 })} onDurationChange={(e) => setDur(e.currentTarget.duration || 0)}
              onTimeUpdate={(e) => setT(e.currentTarget.currentTime)} onSeeking={() => setSeeking(true)} onSeeked={(e) => { setSeeking(false); setT(e.currentTarget.currentTime); }} onPlay={() => setPaused(false)} onPause={() => setPaused(true)} />
            <div className="pointer-events-none absolute inset-0">
              {overlay?.kind === "box" && inst && <div className="detbox" aria-hidden style={{ left: `${overlay.box[0] * 100}%`, top: `${overlay.box[1] * 100}%`, width: `${(overlay.box[2] - overlay.box[0]) * 100}%`, height: `${(overlay.box[3] - overlay.box[1]) * 100}%` }}><span className="dettag" style={overlay.box[1] < 0.1 ? { bottom: "auto", top: 6, left: 6 } : undefined}>{inst.label}</span></div>}
              {overlay?.kind === "repeat" && <p className="absolute left-3 top-3 rounded-lg bg-canvas/85 px-3 py-1.5 text-xs text-muted">Repeated camera set-up. {inst?.label} is not marked on this frame.</p>}
            </div>
            <div className="scrim-b absolute inset-x-0 bottom-0 flex items-center gap-2 px-3 pb-2 pt-10">
              <button type="button" aria-label={paused ? "Play" : "Pause"} onClick={toggle} className="pointer-events-auto grid size-11 place-items-center rounded-full hover:bg-text/10">{paused ? <Play aria-hidden className="size-5 fill-current" /> : <Pause aria-hidden className="size-5 fill-current" />}</button>
              <span className="tc text-sm">{timecode(t)} <span className="text-muted">/ {timecode(dur || tl.duration || 0)}</span></span>
            </div>
          </div>
        ) : <NoItems title="No video to play">Scenes and objects are still listed from the analysis.</NoItems>}
        <p className="flex flex-wrap items-baseline gap-x-3"><span className="tc text-xl font-semibold">{timecode(t)}</span><span className="text-sm text-muted">{names.get(scene.id)} · {timecode(scene.start)}–{timecode(scene.end)}</span></p>
        {!paused || !inst ? null : overlay === null && !seeking && <p className="text-xs text-muted">The box appears when the video is paused on a frame where {inst.label} was observed. Choose the object again to jump there.</p>}
        <Panel bare title={`Scenes (${tl.scenes.length})`}>
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-label="Scenes">{tl.scenes.map((s) => { const n = inScene(s.id).length; return (
            <li key={s.id}><button type="button" onClick={() => seek(s.start)} aria-current={s.id === scene.id ? "true" : undefined} className={cx("grid w-full gap-1.5 rounded-[14px] border p-1.5 text-left text-sm transition-colors duration-150", s.id === scene.id ? "border-gold bg-gold-deep" : "border-hair hover:bg-text/[.04]")}>
              <Pic src={s.thumb_url} alt="" className="aspect-video w-full rounded-[10px]" /><span className="truncate px-1 font-medium">{names.get(s.id)}</span><span className="tc px-1 text-muted">{timecode(s.start)} · {n} {n === 1 ? "object" : "objects"}</span></button></li>); })}</ul>
        </Panel>
      </div>
      <div className="grid min-w-0 content-start gap-6 xl:sticky xl:top-6 xl:max-h-[calc(100dvh-3rem)] xl:overflow-y-auto">
        <Panel bare title={`Objects in scene ${scene.number}`}>
          {loading ? <p role="status" className="text-sm text-muted">Loading objects…</p> : here.length === 0 ? <p className="text-sm text-muted">No objects were found in this scene.</p> : (
            <ul className="grid gap-1" aria-label="Objects in this scene">{here.map((i) => (
              <li key={i.id}><button type="button" aria-current={sel === i.id ? "true" : undefined} onClick={() => { want.current = i.id; setSel(i.id); if (sel === i.id && det.data) { const o = bestAppearance(det.data.occurrences); if (o) seek(middleOf(o)); } }} className={cx("flex min-h-12 w-full items-center gap-3 rounded-[14px] p-1.5 text-left text-sm", sel === i.id ? "bg-gold-deep text-gold" : "hover:bg-text/[.04]")}>
                <Pic src={i.crop_url} alt="" className="size-11 shrink-0 rounded-[10px]" /><span className="min-w-0 grow"><span className="block truncate font-medium">{i.label}</span><span className="tc text-muted">{i.observed} observed of {i.appearances} · {i.category}</span></span><Badge tone={reviewTone(i.review)}>{reviewText[i.review]}</Badge></button></li>))}</ul>
          )}
        </Panel>
        {sel && <Panel bare title="Where it was seen">
          <Gate {...det} retry={det.reload}>{(d) => d && (
            <div className="grid gap-3 text-sm">
              <p className="font-medium">{d.label} <span className="font-normal text-muted">· detector confidence {d.detection_confidence === null ? "–" : d.detection_confidence.toFixed(2)}</span></p>
              <ul className="grid gap-1">{d.occurrences.map((o) => <li key={o.id}><button type="button" onClick={() => seek(middleOf(o))} className="flex min-h-10 w-full items-center justify-between gap-2 rounded-[10px] px-2 text-left hover:bg-text/[.04]"><span className="tc">{timecode(o.start)}–{timecode(o.end)}</span><span className={o.observed ? "text-go" : "text-muted"}>{o.observed ? "Observed, box shown" : "Repeat, no box"}</span></button></li>)}</ul>
              {d.occurrences.every((o) => !o.observed) && <p className="text-muted">No frame was observed for this object, so no box can be shown.</p>}
              <Button size="sm" variant="secondary" onClick={() => setSel(null)}>Clear</Button>
            </div>
          )}</Gate>
        </Panel>}
      </div>
    </div>
  );
}
