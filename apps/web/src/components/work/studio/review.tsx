"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BadgeCheck, Check, ChevronLeft, ChevronRight, Clock, Keyboard, Maximize, Minus, Pause, Play, Plus, Search, SquareDashedMousePointer, Volume2, VolumeX } from "lucide-react";
import { timecode, type Instance, type Occurrence, type StudioEpisode } from "@sceneseen/api-client";
import { Button, Field, Input, Select, cx } from "@/components/ui";
import { api } from "@/lib/api";
import { at } from "@/lib/work/boundaries";
import { bestAppearance, middleOf, overlayFor } from "@/lib/work/frame";
import { sceneNames } from "@/lib/work/scenes";
import { useRun } from "@/lib/work/context";
import { humanize } from "@/lib/work/format";
import { nextUndecided } from "@/lib/work/review-flow";
import { SHORTCUT_HELP, shortcutFor, step } from "@/lib/work/shortcuts";
import { useData } from "@/lib/use-data";
import { Gate, Modal, NoItems, Pager, Panel, Pic } from "../kit";
import type { IdentifyHandle } from "./identify";
import { Inspector, reviewText } from "./inspector";
import { SceneStrip, ShotStrip } from "./strips";
import { SceneTimeline } from "./timeline";

type Box = [number, number, number, number];
const LIMIT = 100;
const clamp = (v: number) => Math.min(1, Math.max(0, v));

export function Review({ ep, onChanged, goOverview, initial }: { ep: StudioEpisode; onChanged: () => void; goOverview: () => void; initial?: string }) {
  const tlq = useData(() => api.studio.timeline(ep.id), [ep.id, ep.analysis_version]);
  const types = useData(() => api.studio.objectTypes(), []);
  const [f, setF] = useState({ scene: "", review: "", category: "", identified: "" });
  const [offset, setOffset] = useState(0);
  const scenes = tlq.data?.scenes;
  /** Open on the first scene with work left, and stay there while its count goes down. */
  const [opened, setOpened] = useState("");
  if (!opened && scenes?.length) setOpened((scenes.find(s => (s.remaining ?? 0) > 0) ?? scenes[0]!).id);
  const active = f.scene === "all" || (initial && !f.scene) ? undefined :
    scenes?.find(s => s.id === (f.scene || opened)) ?? scenes?.[0];
  const sceneId = active?.id;
  const objs = useData(() => api.studio.objects(ep.id, { scene_id: sceneId, review: (f.review || undefined) as Instance["review"] | undefined, category: f.category || undefined, identified: f.identified === "" ? undefined : f.identified === "yes", limit: LIMIT, offset }), [ep.id, sceneId, f.review, f.category, f.identified, offset, ep.analysis_version]);
  const [selected, setSelected] = useState<string | null>(null);
  const det = useData(() => (selected ? api.studio.object(ep.id, selected) : Promise.resolve(null)), [ep.id, selected]);
  const items = useMemo(() => objs.data?.items ?? [], [objs.data]);
  const everything = useData(() => api.studio.objects(ep.id, { limit: 200 }), [ep.id, ep.analysis_version]);
  const [q, setQ] = useState("");
  const shown = useMemo(() => (q.trim() ? items.filter((i) => i.label.toLowerCase().includes(q.trim().toLowerCase())) : items), [items, q]);
  const [dur, setDur] = useState(0);
  const [muted, setMuted] = useState(false);
  const stage = useRef<HTMLDivElement>(null);
  const video = useRef<HTMLVideoElement>(null);
  const identify = useRef<IdentifyHandle>(null);
  const [t, setT] = useState(0);
  const [paused, setPaused] = useState(true);
  const [dim, setDim] = useState<{ w: number; h: number } | null>(null);
  const [seeking, setSeeking] = useState(false);
  const [draw, setDraw] = useState<{ on: boolean; box: Box | null; from: [number, number] | null }>({ on: false, box: null, from: null });
  const [adding, setAdding] = useState<Box | null>(null);
  const [help, setHelp] = useState(false);
  const { run } = useRun();
  const lastBox = useRef<Box>([0.35, 0.35, 0.65, 0.65]);
  const wantSeek = useRef<string | null>(null);
  /** Choosing an object takes the picture to its first appearance, and the box travels there. */
  const [selectionVersion, bump] = useState(0);
  const choose = useCallback((id: string) => { wantSeek.current = id; setSelected(id); bump(n => n + 1); }, []);
  const tl = tlq.data;
  useEffect(() => { if (initial) choose(initial); }, [initial, choose]);

  useEffect(() => { if (!objs.loading && !objs.error && !shown.some(i => i.id === selected)) {
      if (shown.length) choose((shown.find(i => i.review === "suggested") ?? shown[0]).id);
      else setSelected(null);
    }
  }, [shown, objs.loading, objs.error, choose, selected]);
  const refresh = useCallback(() => { objs.reload(); det.reload(); tlq.reload(); everything.reload(); onChanged(); }, [objs, det, tlq, everything, onChanged]);
  const seek = useCallback((s: number) => { const v = video.current; if (!v) return; v.pause(); const to = Math.max(0, s); if (Math.abs(v.currentTime - to) > 0.02) setSeeking(true); v.currentTime = to; setT(to); }, []);
  useEffect(() => {
    const d = det.data;
    if (!dim || !d || wantSeek.current !== d.id) return;
    wantSeek.current = null;
    const local = sceneId ? d.occurrences.filter(o => tl?.shots.some(s => s.scene_id === sceneId && s.id === o.shot_id)) : d.occurrences;
    const o = bestAppearance(local);
    if (o) seek(middleOf(o));
  }, [det.data, seek, dim, selectionVersion, sceneId, tl]);
  const toggle = useCallback(() => { const v = video.current; if (v) void (v.paused ? v.play() : v.pause()); }, []);
  const index = shown.findIndex((i) => i.id === selected);
  const [deciding, setDeciding] = useState(false);
  /** Record the decision, then move on: the next undecided object here, else the next scene that still has some. */
  const decide = useCallback(async (review: "confirmed" | "not_commercial") => {
    if (!selected || deciding) return;
    setDeciding(true);
    const r = await run(() => api.studio.updateObject(ep.id, selected, { review }), review === "confirmed" ? "Confirmed." : "Marked not commercial.");
    setDeciding(false);
    if (!r) return;
    const to = nextUndecided(shown, selected, scenes ?? [], sceneId);
    if (to?.object) choose(to.object);
    else if (to?.scene) { setF({ scene: to.scene, review: "", category: "", identified: "" }); setQ(""); setOffset(0); setSelected(null); objs.setData(null); }
    refresh();
  }, [selected, deciding, run, ep.id, shown, scenes, sceneId, choose, objs, refresh]);

  // keyboard shortcuts
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const a = shortcutFor({ key: e.key, ctrlKey: e.ctrlKey, metaKey: e.metaKey, altKey: e.altKey, tag: el?.tagName, editable: !!el?.isContentEditable, dialogOpen: !!document.querySelector("dialog[open]") });
      if (!a) return;
      e.preventDefault();
      if (a === "next" || a === "prev") { const n = step(shown.length, index, a === "next" ? 1 : -1); if (n >= 0) choose(shown[n].id); }
      else if (a === "play") toggle();
      else if (a === "help") setHelp((h) => !h);
      else if (a === "identify") identify.current?.focus();
      else if ((a === "confirm" || a === "notCommercial") && selected && ep.can_verify) void decide(a === "confirm" ? "confirmed" : "not_commercial");
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, [shown, index, selected, ep.can_verify, toggle, decide, choose]);

  const inst = det.data;
  const overlay = useMemo(() => (inst ? overlayFor(inst.occurrences.filter(o => !o.observed || Math.abs(middleOf(o) - t) < .05), { paused, seeking, t }) : null), [inst, paused, seeking, t]);
  const cats = useMemo(() => [...new Map((types.data?.items ?? []).map((x) => [x.category, x.category_name])).entries()], [types.data]);
  if (overlay?.kind === "box") lastBox.current = overlay.box;
  const shot = tl ? at(tl.shots, t) : null;
  const names = sceneNames(tl?.scenes ?? [], everything.data?.items ?? []);

  if (tlq.error && !tl) return <Gate data={null} error={tlq.error} loading={false} retry={tlq.reload}>{() => null}</Gate>;
  if (!tl) return <Gate data={null} error={null} loading rows={5}>{() => null}</Gate>;
  if (tl.shots.length === 0) return <NoItems title="Nothing to review yet" action={<Button onClick={goOverview}>Open video and rights</Button>}>Upload the episode video and run the analysis first. Shots, scenes and objects appear here when it finishes.</NoItems>;

  const pos = (e: React.PointerEvent<HTMLDivElement>): [number, number] => { const r = e.currentTarget.getBoundingClientRect(); return [clamp((e.clientX - r.left) / r.width), clamp((e.clientY - r.top) / r.height)]; };
  const norm = (a: [number, number], b: [number, number]): Box => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  const drawBox = draw.box;
  const selectScene = (id: string) => {
    setF({ scene: id, review: "", category: "", identified: "" });
    setQ(""); setOffset(0); setSelected(null); setDraw({ on: false, box: null, from: null });
    objs.setData(null);
    const scene = tl.scenes.find(s => s.id === id);
    if (scene) seek(scene.start);
  };
  const nextScene = active && tl.scenes[tl.scenes.indexOf(active) + 1];
  return (
    <div className="grid gap-5 lg:grid-cols-[16rem_minmax(0,1fr)]">
      <nav aria-label="Review scenes" className="min-w-0 lg:sticky lg:top-5 lg:max-h-[85dvh] lg:self-start lg:overflow-auto">
        <div className="mb-3 flex items-center justify-between"><h2 className="font-semibold">Scenes · {tl.scenes.length}</h2>
          <button className="min-h-11 text-sm text-gold" aria-pressed={!active} onClick={() => selectScene("all")}>All objects</button>
        </div>
        <ol className="flex gap-1 overflow-x-auto lg:grid">
          {tl.scenes.map(s => <li key={s.id}>
            <button onClick={() => selectScene(s.id)} aria-current={s.id === sceneId ? "step" : undefined}
              className={cx("grid w-60 grid-cols-[5rem_1fr] items-center gap-3 rounded-xl p-2 text-start lg:w-full", s.id === sceneId ? "bg-gold-deep text-gold" : "hover:bg-text/[.05]")}>
              <Pic src={s.thumb_url ?? tl.shots.find(sh => sh.scene_id === s.id)?.thumb_url ?? null} alt="" className="aspect-video w-full rounded-md" />
              <span className="min-w-0 text-xs">
                <span className="block truncate text-sm font-semibold">{names.get(s.id)}</span>
                <span className="block tabular-nums">{timecode(s.start)} – {timecode(s.end)}</span>
                <span className="block text-muted">{Math.round(s.end - s.start)}s · {s.objects ?? "—"} {s.objects === 1 ? "object" : "objects"}</span>
                <span>{s.remaining == null ? "" : s.remaining ? s.remaining + " to review" : s.objects ? "Reviewed" : "No detections"}</span>
              </span>
            </button>
          </li>)}
        </ol>
      </nav>
      <div className="grid min-w-0 content-start gap-5">
        <div>
          {ep.video_url ? (
            <div ref={stage} className="relative mx-auto w-full overflow-hidden rounded-lg border border-hair bg-black" style={{ aspectRatio: dim ? `${dim.w} / ${dim.h}` : "16 / 9", maxWidth: `calc(max(16rem, 100dvh - 25rem) * ${dim ? dim.w / dim.h : 16 / 9})` }}>
              <video ref={video} src={ep.video_url} preload="metadata" playsInline onClick={toggle} onDurationChange={(e) => setDur(e.currentTarget.duration || 0)} className="absolute inset-0 size-full" aria-label={`Episode video, ${ep.title || `episode ${ep.number}`}`}
                onLoadedMetadata={(e) => setDim({ w: e.currentTarget.videoWidth || 16, h: e.currentTarget.videoHeight || 9 })}
                onTimeUpdate={(e) => setT(e.currentTarget.currentTime)} onSeeking={() => setSeeking(true)} onSeeked={(e) => { setSeeking(false); setT(e.currentTarget.currentTime); }}
                onPlay={() => setPaused(false)} onPause={() => setPaused(true)} />
              <div className={cx("absolute inset-0", draw.on ? "cursor-crosshair touch-none" : "pointer-events-none")}
                onPointerDown={(e) => { if (!draw.on) return; e.currentTarget.setPointerCapture(e.pointerId); const p = pos(e); setDraw({ on: true, from: p, box: [...p, ...p] }); }}
                onPointerMove={(e) => { if (draw.on && draw.from) setDraw({ ...draw, box: norm(draw.from, pos(e)) }); }}
                onPointerUp={(e) => { if (!draw.on || !draw.from) return; const b = norm(draw.from, pos(e)); setDraw({ on: false, from: null, box: null }); if (b[2] - b[0] > 0.02 && b[3] - b[1] > 0.02) setAdding(b); }}>
                {inst && !draw.on && (() => { const on = overlay?.kind === "box", b = overlay?.kind === "box" ? overlay.box : lastBox.current; return <div className="detbox" aria-hidden style={{ left: `${b[0] * 100}%`, top: `${b[1] * 100}%`, width: `${(b[2] - b[0]) * 100}%`, height: `${(b[3] - b[1]) * 100}%`, visibility: on ? "visible" : "hidden" }}><span className="dettag" style={b[1] < 0.1 ? { bottom: "auto", top: 6, left: 6 } : undefined}>{inst.label}</span></div>; })()}
                {overlay?.kind === "repeat" && !draw.on && <p className="pointer-events-none absolute left-3 top-3 rounded-lg bg-canvas/85 px-3 py-1.5 text-xs text-muted">Repeated camera set-up. {inst?.label} is not marked on this frame.</p>}
                {drawBox && <div className="absolute border-2 border-dashed border-teal bg-teal/10" style={{ left: `${drawBox[0] * 100}%`, top: `${drawBox[1] * 100}%`, width: `${(drawBox[2] - drawBox[0]) * 100}%`, height: `${(drawBox[3] - drawBox[1]) * 100}%` }} />}
              </div>
              <div className="scrim-b absolute inset-x-0 bottom-0 z-10 flex items-center gap-1 px-3 pb-2 pt-10">
                <button type="button" aria-label={paused ? "Play" : "Pause"} onClick={toggle} className="grid size-11 place-items-center rounded-full transition-colors duration-150 hover:bg-text/10">{paused ? <Play aria-hidden className="size-5 fill-current" /> : <Pause aria-hidden className="size-5 fill-current" />}</button>
                <span className="tc text-sm tabular-nums">{timecode(t)} <span className="text-muted">/ {timecode(dur)}</span></span>
                <span className="grow" />
                <button type="button" aria-label={muted ? "Unmute" : "Mute"} aria-pressed={muted} onClick={() => { const v = video.current; if (v) { v.muted = !v.muted; setMuted(v.muted); } }} className="grid size-11 place-items-center rounded-full transition-colors duration-150 hover:bg-text/10">{muted ? <VolumeX aria-hidden className="size-5" /> : <Volume2 aria-hidden className="size-5" />}</button>
                <button type="button" aria-label="Full screen" onClick={() => { const el = stage.current; if (!el) return; if (document.fullscreenElement) void document.exitFullscreen(); else void el.requestFullscreen?.(); }} className="grid size-11 place-items-center rounded-full transition-colors duration-150 hover:bg-text/10"><Maximize aria-hidden className="size-5" /></button>
              </div>
            </div>
          ) : <NoItems title="No video to play">The preview video is not available. Shots and objects can still be reviewed from their thumbnails.</NoItems>}
          <Decision inst={items.find((i) => i.id === selected) ?? null} position={index + 1} of={shown.length} left={active?.remaining ?? ep.objects.suggested ?? 0} can={ep.can_verify} busy={deciding}
            onDecide={decide} onStep={(d) => { const n = step(shown.length, index, d); if (n >= 0) choose(shown[n].id); }} />
          <details><summary className="cursor-pointer py-2 text-sm text-muted">Advanced timeline</summary><SceneTimeline tl={tl} t={t} objects={everything.data?.items ?? []} selected={(everything.data?.items ?? []).find((i) => i.id === selected) ?? items.find((i) => i.id === selected) ?? null} names={names} onSeek={seek} onChoose={choose} /></details>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
            <p aria-live="off" className="flex items-baseline gap-3"><span className="tc text-xl font-semibold text-text">{timecode(t)}</span> <span className="text-muted">Scene {at(tl.scenes, t)?.number ?? "–"} · Shot {shot ? shot.index + 1 : "–"} of {tl.shots.length}</span></p>
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {ep.can_verify && ep.video_url && <>
                <Button size="sm" variant={draw.on ? "primary" : "secondary"} aria-pressed={draw.on} onClick={() => { video.current?.pause(); setDraw({ on: !draw.on, box: null, from: null }); }}><SquareDashedMousePointer aria-hidden className="size-4" />{draw.on ? "Drag on the frame…" : "Draw a box"}</Button>
                <Button size="sm" variant="secondary" onClick={() => { video.current?.pause(); setAdding([0.35, 0.35, 0.65, 0.65]); }}><Plus aria-hidden className="size-4" />Add object</Button></>}
              <div className="relative">
                <Button size="sm" variant="ghost" aria-expanded={help} aria-controls="kb-help" onClick={() => setHelp((h) => !h)}><Keyboard aria-hidden className="size-4" />Shortcuts</Button>
                {help && <div id="kb-help" role="region" aria-label="Keyboard shortcuts" onKeyDown={(e) => { if (e.key === "Escape") setHelp(false); }} className="absolute right-0 top-full z-20 mt-1 w-64 rounded-[20px] border border-hair bg-raised p-4 shadow-lg">
                  <dl className="grid gap-1.5 text-sm">{SHORTCUT_HELP.map((s) => <div key={s.keys} className="flex justify-between gap-3"><dt><kbd className="tc rounded-md border border-hair px-1.5">{s.keys}</kbd></dt><dd className="text-right">{s.text}</dd></div>)}</dl>
                  <p className="mt-2 text-xs text-muted">Shortcuts are off while you type in a field.</p></div>}
              </div>
            </div>
          </div>
        </div>
        <div className="min-w-0">
        <Panel bare title={active ? "Objects in scene " + active.number : "All objects"} actions={<span className="tc text-muted">{objs.data ? `${objs.data.total} ${objs.data.total === 1 ? "item" : "items"}` : ""}</span>}>
          <div className="mb-4 grid gap-3">
            <label className="relative block"><span className="sr-only">Search objects</span><Search aria-hidden className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-muted" /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search objects" className="min-h-11 w-full rounded-full border border-hair bg-raised/60 pl-10 pr-4 text-base placeholder:text-muted" /></label>
            <div role="group" aria-label="Show" className="flex flex-wrap gap-2">
              <button type="button" aria-pressed={f.review === "suggested"} onClick={() => { setF({ ...f, review: "suggested", identified: "" }); setOffset(0); }} className={cx("min-h-9 rounded-full border px-3 text-sm transition-colors duration-150", f.review === "suggested" ? "border-gold bg-gold-deep text-gold" : "border-hair text-muted hover:text-text")}>Needs review ({active?.remaining ?? ep.objects.suggested ?? 0})</button>
              <button type="button" aria-pressed={f.review !== "suggested" && f.identified !== "yes"} onClick={() => { setF({ ...f, review: f.review === "suggested" ? "" : f.review, identified: "" }); setOffset(0); }} className={cx("min-h-9 rounded-full border px-3 text-sm transition-colors duration-150", f.review !== "suggested" && f.identified !== "yes" ? "border-gold bg-gold-deep text-gold" : "border-hair text-muted hover:text-text")}>All</button>
              <button type="button" aria-pressed={f.identified === "yes"} onClick={() => { setF({ ...f, review: "", identified: "yes" }); setOffset(0); }} className={cx("min-h-9 rounded-full border px-3 text-sm transition-colors duration-150", f.identified === "yes" ? "border-gold bg-gold-deep text-gold" : "border-hair text-muted hover:text-text")}>Identified</button>
            </div>
          </div>
          <details className="mb-4" open={!!(f.category || f.identified || (f.review && f.review !== "suggested")) || undefined}><summary className="flex min-h-11 items-center text-sm text-muted transition-colors duration-150 hover:text-text">More filters</summary><div className="mt-2 grid grid-cols-2 gap-2">
            <Field label="Status"><Select value={f.review} onChange={(e) => { setF({ ...f, review: e.target.value }); setOffset(0); }}><option value="">Not removed</option>{(Object.keys(reviewText) as Instance["review"][]).map((r) => <option key={r} value={r}>{reviewText[r]}</option>)}</Select></Field>
            <Field label="Category"><Select value={f.category} onChange={(e) => { setF({ ...f, category: e.target.value }); setOffset(0); }}><option value="">All</option>{cats.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</Select></Field>
            <Field label="Identified"><Select value={f.identified} onChange={(e) => { setF({ ...f, identified: e.target.value }); setOffset(0); }}><option value="">Any</option><option value="yes">Identified</option><option value="no">Not identified</option></Select></Field>
          </div></details>
          <Gate {...objs} retry={objs.reload} rows={3} empty={objs.data && items.length === 0 ? <NoItems title="No objects match">{Object.values(f).some(Boolean) ? "Clear a filter to see more." : "The analysis found nothing in this episode. Add objects by drawing a box on the frame."}</NoItems> : undefined}>
            {() => (
              <>
                <ul className="grid max-h-[min(36rem,calc(100dvh-20rem))] gap-1 overflow-y-auto pr-1" aria-label="Objects">
                  {shown.map((i) => (
                    <li key={i.id}><button type="button" onClick={() => choose(i.id)} aria-current={selected === i.id ? "true" : undefined} className={cx("flex min-h-12 w-full items-center gap-3 rounded-[14px] p-1.5 text-left text-sm transition-colors duration-150", selected === i.id ? "bg-gold-deep text-gold" : "hover:bg-text/[.05]")}>
                      <Pic src={i.crop_url} alt="" className="size-11 shrink-0 rounded-[10px]" />
                      <span className="min-w-0 grow"><span className="block truncate font-medium">{i.label}</span><span className={cx("tc", selected === i.id ? "text-gold/80" : "text-muted")}>{i.first_seen !== null ? timecode(i.first_seen) : "–"} · ×{i.appearances}</span></span>
                      <span className="shrink-0">{i.placement?.product?.id && i.placement.status === "approved" ? <><BadgeCheck aria-hidden className="size-[18px] text-gold" /><span className="sr-only">Exact match</span></> : i.pending ? <><Clock aria-hidden className="size-4 text-muted" /><span className="sr-only">{humanize(i.pending.status)}</span></> : i.review === "confirmed" ? <><Check aria-hidden className="size-4 text-muted" /><span className="sr-only">Confirmed</span></> : i.review === "not_commercial" || i.review === "removed" ? <><Minus aria-hidden className="size-4 text-muted" /><span className="sr-only">{reviewText[i.review]}</span></> : null}</span>
                    </button></li>
                  ))}
                </ul>
                <Pager total={objs.data?.total ?? 0} offset={offset} limit={LIMIT} onChange={setOffset} />
              </>
            )}
          </Gate>
        </Panel>

      </div>
        {nextScene && <Button variant="secondary" onClick={() => selectScene(nextScene.id)}>Next scene → {nextScene.number}</Button>}
        <div className="border-t border-hair pt-5">
        <Panel bare title={inst ? `Inspect · ${inst.label}` : "Inspect"}>
            {!selected ? <p className="text-sm text-muted">Choose an object from the list.</p> : (
              <Gate {...det} retry={det.reload} rows={3}>{(d) => d.id !== selected ? <p role="status" className="text-sm text-muted">Opening the object…</p> : (
                <Inspector key={d.id} ep={ep} inst={d} others={items} types={types.data?.items ?? []} identifyRef={identify} onChanged={refresh} onSelect={choose}
                  onSeek={(o) => seek(middleOf(o))} />
              )}</Gate>
            )}
          </Panel>
        </div>
        <details className="border-t border-hair pt-4"><summary className="flex min-h-11 cursor-pointer items-center text-sm text-muted hover:text-text">Edit scenes and shots</summary><div className="mt-4 grid gap-6"><SceneStrip names={names} ep={ep} tl={tl} t={t} onSeek={seek} onTimeline={(n) => { tlq.setData(n); setF((x) => ({ ...x, scene: "" })); objs.reload(); }} /><ShotStrip ep={ep} tl={tl} t={t} onSeek={seek} onTimeline={(n) => { tlq.setData(n); setF((x) => ({ ...x, scene: "" })); objs.reload(); }} /></div></details>
      </div>

      <AddObject open={!!adding} initial={adding} onClose={() => setAdding(null)} shotId={shot?.id ?? null} shotLabel={shot ? `Shot ${shot.index + 1} at ${timecode(t)}` : ""} types={types.data?.items ?? []}
        onAdd={async (b) => { if (!shot) return; const r = await run(() => api.studio.addObject(ep.id, { shot_id: shot.id, type_id: b.type_id, box: b.box, label: b.label || undefined }), "Object added."); if (r) { setAdding(null); choose(r.id); refresh(); } }} />
    </div>
  );
}

/** The one question of this page, next to the picture: is this object right? Everything else about it is in Inspect below. */
function Decision({ inst, position, of, left, can, busy, onDecide, onStep }: { inst: Instance | null; position: number; of: number; left: number; can: boolean; busy: boolean; onDecide: (r: "confirmed" | "not_commercial") => void; onStep: (d: 1 | -1) => void }) {
  if (!inst) return null;
  const arrow = "grid size-11 shrink-0 place-items-center rounded-full border border-hair text-muted transition-colors duration-150 hover:text-text disabled:opacity-40";
  return (
    <section aria-label="Decide on this object" className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-[16px] border border-hair bg-raised/50 p-2.5">
      <Pic src={inst.crop_url} alt="" className="size-12 shrink-0 rounded-[10px]" />
      <div className="min-w-0 flex-1">
        <p className="truncate font-semibold">{inst.label}</p>
        <p className="text-sm text-muted" aria-live="polite">{inst.review === "suggested" ? "Is this right?" : reviewText[inst.review]} · <span className="tabular-nums">{position} of {of}</span>{left > 0 && <span className="tabular-nums"> · {left} left to decide</span>}</p>
      </div>
      {can && <div className="order-3 flex w-full gap-2 *:flex-1 sm:order-none sm:w-auto sm:*:flex-none">
        <Button size="sm" variant={inst.review === "suggested" ? "primary" : "secondary"} disabled={busy || inst.review === "confirmed"} onClick={() => onDecide("confirmed")}><Check aria-hidden className="size-4" />Confirm <kbd aria-hidden className="tc hidden opacity-60 sm:inline">c</kbd></Button>
        <Button size="sm" variant="secondary" disabled={busy || inst.review === "not_commercial"} onClick={() => onDecide("not_commercial")}>Not commercial <kbd aria-hidden className="tc hidden opacity-60 sm:inline">x</kbd></Button>
      </div>}
      <div className="flex gap-1.5">
        <button type="button" aria-label="Previous object" disabled={position <= 1} onClick={() => onStep(-1)} className={arrow}><ChevronLeft aria-hidden className="size-4" /></button>
        <button type="button" aria-label="Next object" disabled={position >= of} onClick={() => onStep(1)} className={arrow}><ChevronRight aria-hidden className="size-4" /></button>
      </div>
    </section>
  );
}

function AddObject({ open, initial, onClose, shotId, shotLabel, types, onAdd }: { open: boolean; initial: Box | null; onClose: () => void; shotId: string | null; shotLabel: string; types: { id: string; label: string; category_name: string }[]; onAdd: (b: { type_id: string; box: number[]; label: string }) => Promise<void> }) {
  const [box, setBox] = useState<string[]>(["35", "35", "65", "65"]);
  const [type, setType] = useState("");
  const [label, setLabel] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (initial) setBox(initial.map((v) => String(Math.round(v * 100)))); }, [initial]);
  const n = box.map((v) => Number(v) / 100);
  const ok = n.every((v) => Number.isFinite(v) && v >= 0 && v <= 1) && n[2] - n[0] >= 0.02 && n[3] - n[1] >= 0.02;
  const names = ["Left", "Top", "Right", "Bottom"];
  return (
    <Modal open={open} onClose={onClose} title="Add an object">
      <form className="grid gap-3" onSubmit={async (e) => { e.preventDefault(); setBusy(true); try { await onAdd({ type_id: type || types[0]?.id, box: n, label: label.trim() }); } finally { setBusy(false); } }}>
        <p className="text-sm text-muted">The object is added to the shot being shown: {shotLabel || "no shot found"}. Pause on a frame where it is clearly visible.</p>
        <Field label="Kind"><Select value={type || types[0]?.id || ""} onChange={(e) => setType(e.target.value)} required>{types.map((x) => <option key={x.id} value={x.id}>{x.category_name}: {x.label}</option>)}</Select></Field>
        <Field label="Name (optional)"><Input value={label} maxLength={120} onChange={(e) => setLabel(e.target.value)} /></Field>
        <fieldset className="grid gap-2"><legend className="mb-1 text-sm font-medium">Box, in percent of the frame</legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">{names.map((nm, i) => <Field key={nm} label={nm}><Input type="number" min={0} max={100} value={box[i]} onChange={(e) => setBox((b) => b.map((x, j) => (j === i ? e.target.value : x)))} /></Field>)}</div>
          {!ok && <p role="alert" className="text-sm text-stop">The box must stay inside the frame and be at least 2% wide and tall.</p>}
        </fieldset>
        <div className="flex justify-end gap-2"><Button variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" busy={busy} disabled={!ok || !shotId || !types.length}>Add object</Button></div>
      </form>
    </Modal>
  );
}
