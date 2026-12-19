"use client";
import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { timecode, type StudioEpisode, type Timeline } from "@sceneseen/api-client";
import { Button, Field, Input, cx } from "@/components/ui";
import { api } from "@/lib/api";
import { addBoundary, boundariesOf, hasBoundary, removeBoundary, at } from "@/lib/work/boundaries";
import { useRun } from "@/lib/work/context";
import { ConfirmDialog, Pic, type ConfirmSpec } from "../kit";

export function SceneStrip({ ep, tl, t, onSeek, onTimeline, names }: { names: Map<string, string>; ep: StudioEpisode; tl: Timeline; t: number; onSeek: (s: number) => void; onTimeline: (t: Timeline) => void }) {
  const { busy, run } = useRun();
  const cur = at(tl.scenes, t);
  const [title, setTitle] = useState<{ id: string; v: string } | null>(null);
  const val = title && title.id === cur?.id ? title.v : cur?.title ?? "";
  return (
    <section aria-labelledby="scenes-h">
      <h3 id="scenes-h" className="mb-2 text-[13px] font-medium text-muted">Scenes <span className="font-normal text-muted">({tl.scenes.length})</span></h3>
      <ul className="strip" aria-label="Scenes">
        {tl.scenes.map((s) => (
          <li key={s.id} className="shrink-0">
            <button type="button" onClick={() => onSeek(s.start)} aria-current={cur?.id === s.id ? "true" : undefined} className={cx("block w-32 rounded-[14px] border-2 p-0.5 text-left transition-colors duration-150", cur?.id === s.id ? "border-gold" : "border-transparent hover:border-hair")}>
              <Pic src={s.thumb_url} alt="" className="aspect-video w-full rounded-[10px]" />
              <span className="mt-1 block truncate text-xs font-medium">{names.get(s.id) ?? `Scene ${s.number}`}</span>
              <span className="tc block text-muted">{timecode(s.start)}{s.corrected && " · edited"}</span>
            </button>
          </li>
        ))}
      </ul>
      {cur && ep.can_verify && (
        <form className="mt-2 flex flex-wrap items-end gap-2" onSubmit={async (e) => { e.preventDefault(); const r = await run(() => api.studio.renameScene(ep.id, cur.id, val.trim()), "Scene renamed."); if (r !== undefined) onTimeline({ ...tl, scenes: tl.scenes.map((s) => (s.id === cur.id ? { ...s, title: val.trim() } : s)) }); }}>
          <Field label={`Title of scene ${cur.number}`}><Input value={val} maxLength={120} onChange={(e) => setTitle({ id: cur.id, v: e.target.value })} className="sm:w-64" /></Field>
          <Button type="submit" size="sm" variant="secondary" busy={busy} disabled={val.trim() === cur.title}>Save title</Button>
        </form>
      )}
    </section>
  );
}

export function ShotStrip({ ep, tl, t, onSeek, onTimeline }: { ep: StudioEpisode; tl: Timeline; t: number; onSeek: (s: number) => void; onTimeline: (t: Timeline) => void }) {
  const { busy, run } = useRun();
  const [unique, setUnique] = useState(false);
  const [confirm, setConfirm] = useState<ConfirmSpec | null>(null);
  const cur = at(tl.shots, t);
  const bounds = boundariesOf(tl.scenes);
  const groups = new Map<string, number>();
  tl.shots.forEach((s) => { if (s.unique_group) groups.set(s.unique_group, (groups.get(s.unique_group) ?? 0) + 1); });
  const letters = [...groups.keys()].reduce((m, g, i) => m.set(g, i), new Map<string, number>());
  const shown = unique ? tl.shots.filter((s) => !s.unique_group || s.is_representative) : tl.shots;
  const save = async (b: number[], ok: string) => { const r = await run(() => api.studio.setBoundaries(ep.id, b), ok); if (r) onTimeline(r); };
  const sceneOf = (shotId: string) => tl.scenes.find((s) => s.id === tl.shots.find((x) => x.id === shotId)?.scene_id);
  return (
    <section aria-labelledby="shots-h">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
        <h3 id="shots-h" className="text-[13px] font-medium text-muted">Shots <span className="font-normal text-muted">({tl.shots.length}{groups.size ? `, ${tl.shots.filter((s) => !s.unique_group || s.is_representative).length} unique` : ""})</span></h3>
        <label className="flex min-h-9 items-center gap-2 text-sm"><input type="checkbox" checked={unique} onChange={(e) => setUnique(e.target.checked)} />Unique shots only</label>
      </div>
      <ul className="strip" aria-label="Shots">
        {shown.map((s) => {
          const g = s.unique_group ? groups.get(s.unique_group) ?? 1 : 1;
          const isCut = s.index > 0 && s.start > 0;
          const on = hasBoundary(bounds, s.start);
          return (
            <li key={s.id} className="w-24 shrink-0">
              <button type="button" onClick={() => onSeek(s.start)} aria-current={cur?.id === s.id ? "true" : undefined} className={cx("block w-full rounded-[12px] border-2 p-0.5 text-left transition-colors duration-150", cur?.id === s.id ? "border-gold" : "border-transparent hover:border-hair", on && !unique && "border-l-teal")}>
                <Pic src={s.thumb_url} alt="" className="aspect-video w-full rounded-[8px]" />
                <span className="flex items-center justify-between text-xs"><span>#{s.index + 1}</span><span className="tc text-muted">{timecode(s.start)}</span></span>
                {s.unique_group && g > 1 && <span className="block truncate text-xs text-muted" title="Shots that show the same view share a group">{unique ? `Same view ×${g}` : `View ${String.fromCharCode(65 + ((letters.get(s.unique_group) ?? 0) % 26))}`}</span>}
              </button>
              {ep.can_verify && !unique && isCut && (
                <button type="button" disabled={busy} aria-pressed={on} onClick={() => on
                  ? setConfirm({ title: "Join these two scenes?", body: <>Scene {sceneOf(s.id)?.number} is joined with the one before it. Its title is lost; objects stay.</>, confirm: "Join scenes", danger: true, onConfirm: () => save(removeBoundary(bounds, s.start), "Scenes joined.") })
                  : void save(addBoundary(bounds, s.start), "New scene started.")}
                  className={cx("mt-1 min-h-9 w-full rounded-full border px-1 text-[11px] leading-tight transition-colors duration-150", on ? "border-gold bg-gold-deep text-gold" : "border-hair text-muted hover:border-muted hover:text-text")}>{on ? "Scene starts here" : "Start scene here"}</button>
              )}
            </li>
          );
        })}
      </ul>
      {ep.can_verify && !unique && <p className="mt-1 text-xs text-muted">Scenes can only start at a cut between two shots.</p>}
      <ConfirmDialog spec={confirm} onClose={() => setConfirm(null)} />
    </section>
  );
}

/** The whole episode as one proportional strip: shots as segments, scene starts as ticks, a gold playhead. Click, drag or use arrows to move between shots. */
export function TimeBar({ tl, t, onSeek }: { tl: Timeline; t: number; onSeek: (s: number) => void }) {
  const dur = Math.max(0.001, ...tl.shots.map((s) => s.end), ...tl.scenes.map((s) => s.end ?? 0));
  const track = useRef<HTMLDivElement>(null);
  const drag = useRef(false);
  const pct = (v: number) => `${Math.min(100, Math.max(0, (v / dur) * 100))}%`;
  const from = (e: PointerEvent) => { const r = track.current!.getBoundingClientRect(); onSeek(Math.min(dur, Math.max(0, ((e.clientX - r.left) / r.width) * dur))); };
  const key = (e: KeyboardEvent) => {
    const i = tl.shots.findIndex((s) => t >= s.start && t < s.end);
    const n = e.key === "ArrowRight" ? Math.min(tl.shots.length - 1, i + 1) : e.key === "ArrowLeft" ? Math.max(0, i - 1) : e.key === "Home" ? 0 : e.key === "End" ? tl.shots.length - 1 : null;
    if (n === null || !tl.shots.length) return;
    e.preventDefault(); onSeek(tl.shots[n].start);
  };
  let lastAt = -1;
  const labels = tl.scenes.filter((s) => { const f = s.start / dur; if (f > 0.82 || f - lastAt < 0.1) return false; lastAt = f; return true; });
  return (
    <div className="mt-3">
      <div ref={track} role="slider" tabIndex={0} aria-label="Position in the episode, by shot" aria-valuemin={0} aria-valuemax={Math.round(dur)} aria-valuenow={Math.round(t)} aria-valuetext={timecode(t)}
        onPointerDown={(e) => { drag.current = true; e.currentTarget.setPointerCapture(e.pointerId); from(e); }} onPointerMove={(e) => { if (drag.current) from(e); }} onPointerUp={() => { drag.current = false; }} onKeyDown={key}
        className="relative h-10 cursor-pointer touch-none select-none rounded-[12px] bg-raised/70">
        {tl.shots.map((s) => <span key={s.id} aria-hidden className="absolute inset-y-1.5 rounded-[3px] bg-text/[.14]" style={{ left: pct(s.start), width: `calc(${pct(s.end - s.start)} - 1px)` }} />)}
        {tl.scenes.map((s) => s.start > 0 && <span key={s.id} aria-hidden className="absolute inset-y-0 w-px bg-teal/70" style={{ left: pct(s.start) }} />)}
        <span aria-hidden className="absolute -inset-y-1 w-0.5 rounded-full bg-gold" style={{ left: pct(t), transform: "translateX(-1px)" }} />
      </div>
      <div className="relative mt-1 h-4 text-[11px] text-muted" aria-hidden>
        {labels.map((s, i) => <span key={s.id} className="tc absolute" style={{ left: pct(s.start), transform: i === 0 ? undefined : "translateX(-30%)" }}>{timecode(s.start)}</span>)}
        <span className="tc absolute right-0">{timecode(dur)}</span>
      </div>
    </div>
  );
}
