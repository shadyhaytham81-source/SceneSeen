"use client";
import { useRef } from "react";
import { timecode, type Instance, type Timeline } from "@sceneseen/api-client";
import { cx } from "@/components/ui";
import { COUNTED, mergeIntervals, type Interval } from "@/lib/work/screen-time";

/** Quiet, distinct fills for scene segments: dark enough that gold markers and the playhead stay on top. */
const FILLS = ["#3a2c10", "#1d3b39", "#2d2638", "#3a2420", "#1e2d40", "#2c3320", "#3b2a31", "#22323a"];

/** The episode at a glance: coloured scenes, a marker where each object first appears, the selected object's spans and the playhead. */
export function SceneTimeline({ tl, t, objects, selected, names, onSeek, onChoose }: {
  tl: Timeline; t: number; objects: Instance[]; selected: Instance | null; names: Map<string, string>;
  onSeek: (s: number) => void; onChoose: (id: string) => void;
}) {
  const track = useRef<HTMLDivElement>(null);
  const end = tl.duration || Math.max(1, ...tl.shots.map((s) => s.end));
  const pct = (s: number) => `${Math.min(100, Math.max(0, (s / end) * 100))}%`;
  const marks = objects.filter((o) => COUNTED.includes(o.review) && o.first_seen !== null);
  const spans: Interval[] = selected ? mergeIntervals(selected.shot_ids.map((id) => tl.shots.find((s) => s.id === id)).filter((s): s is NonNullable<typeof s> => !!s).map((s) => [s.start, s.end])) : [];
  const ticks = Array.from({ length: 6 }, (_, i) => (end * i) / 5);
  const seekAt = (clientX: number) => { const r = track.current?.getBoundingClientRect(); if (r) onSeek(((clientX - r.left) / r.width) * end); };
  return (
    <section aria-labelledby="tl-h" className="mt-4">
      <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="tl-h" className="text-sm font-medium">Scene timeline <span className="tc ml-2 text-muted">{tl.scenes.length} {tl.scenes.length === 1 ? "scene" : "scenes"} · {marks.length} {marks.length === 1 ? "object" : "objects"}</span></h2>
        <p className="tc flex items-center gap-4 text-muted" aria-hidden><span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-gold" />Confirmed</span><span className="flex items-center gap-1.5"><span className="size-2 rounded-full bg-text/50" />Needs review</span><span className="flex items-center gap-1.5"><span className="h-2 w-3 rounded-sm bg-text/20" />Scene</span></p>
      </div>
      <div ref={track} className="relative select-none">
        {/* object markers: first appearance */}
        <div className="relative h-5" role="group" aria-label="Objects by first appearance">
          {marks.map((o) => (
            <button key={o.id} type="button" title={`${o.label} · ${timecode(o.first_seen!)}`} aria-label={`${o.label}, first at ${timecode(o.first_seen!)}`} onClick={() => onChoose(o.id)}
              className={cx("absolute top-1 size-3 -translate-x-1/2 rounded-full ring-2 ring-canvas transition-transform hover:scale-125 focus-visible:scale-125", o.review === "confirmed" || o.placement ? "bg-gold" : "bg-text/50", selected?.id === o.id && "scale-150 bg-gold ring-gold/40")}
              style={{ left: pct(o.first_seen!) }} />
          ))}
        </div>
        {/* scenes */}
        <div className="relative flex h-12 overflow-hidden rounded-lg" onClick={(e) => { if (e.target === e.currentTarget) seekAt(e.clientX); }}>
          {tl.scenes.map((s, i) => {
            const on = t >= s.start && t < s.end;
            return (
              <button key={s.id} type="button" onClick={(e) => seekAt(e.clientX)} aria-label={`Scene ${s.number}: ${names.get(s.id) ?? ""}, ${timecode(s.start)} to ${timecode(s.end)}`}
                className={cx("absolute inset-y-0 overflow-hidden border-r border-canvas px-2 text-left transition-[filter]", on ? "brightness-150" : "hover:brightness-125")}
                style={{ left: pct(s.start), width: `calc(${pct(s.end - s.start)})`, background: FILLS[i % FILLS.length] }}>
                <span className="tc block truncate pt-1.5 text-text/90">{String(s.number).padStart(2, "0")}</span>
                <span className="block truncate text-xs text-text/70">{names.get(s.id) ?? s.title}</span>
              </button>
            );
          })}
          {spans.map(([a, b]) => <span key={a} aria-hidden className="pointer-events-none absolute bottom-0 h-1 rounded-full bg-gold" style={{ left: pct(a), width: `max(3px, ${pct(b - a)})` }} />)}
        </div>
        <span aria-hidden className="pointer-events-none absolute bottom-0 top-3 w-0.5 -translate-x-1/2 rounded-full bg-text shadow-[0_0_0_1px_rgba(0,0,0,.6)]" style={{ left: pct(t) }} />
      </div>
      <div className="tc mt-1.5 flex justify-between text-muted" aria-hidden>{ticks.map((x) => <span key={x}>{timecode(x)}</span>)}</div>
      {selected && spans.length > 0 && <p className="tc mt-1 text-muted"><span className="text-gold">▬</span> {selected.label}: {spans.map(([a, b]) => `${timecode(a)}–${timecode(b)}`).join(", ")}</p>}
    </section>
  );
}
