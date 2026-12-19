"use client";
import { useEffect, useId, useRef, useState } from "react";
import { cx } from "@/components/ui";
import { fitMax, linePath, nearestIndex, ticks, xAt, yAt, type Box } from "@/lib/work/chart";
import { fmtInt } from "@/lib/work/format";
import { markerIndex } from "@/lib/work/insight";

export interface Point { label: string; value: number }
export interface Marker { date: string; label: string }
const shortDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

function useWidth<T extends HTMLElement>(live: boolean) {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setW(Math.round(e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, [live]);
  return [ref, w] as const;
}

/** Gold line over a gold fade, hairline grid, dashed event markers. Real numbers only. The line draws once, on the first data; hover, touch or arrow keys read a day; the table holds the same numbers. */
export function LineChart({ points, series, unit, markers = [], tall }: { points: Point[]; series: string; unit: string; markers?: Marker[]; tall?: boolean }) {
  const id = useId();
  const [table, setTable] = useState(false);
  const [wrap, width] = useWidth<HTMLDivElement>(points.length > 0 && !table);
  const [hit, setHit] = useState<number | null>(null);
  const [intro, setIntro] = useState(true);
  useEffect(() => { if (points.length) { const t = setTimeout(() => setIntro(false), 700); return () => clearTimeout(t); } }, [points.length]);
    const ms = markers.map((m) => ({ m, i: markerIndex(m.date, points.map((p) => ({ date: p.label }))) })).filter((x): x is { m: Marker; i: number } => x.i !== null);
  const lane = new Map<number, number>();
  const lanes = ms.map(({ i }) => { const n = lane.get(i) ?? 0; lane.set(i, n + 1); return n; });
  const stack = Math.max(1, ...lanes.map((n) => n + 1));
  const w = Math.max(280, width || 640), h = tall ? (w < 520 ? 270 : 400) : 240;
  const C: Box = { w, h, l: 40, r: 12, t: 28 + (stack - 1) * 24, b: 28 };
  const max = fitMax(Math.max(0, ...points.map((p) => p.value)));
  const lone = points.filter((p) => p.value > 0).length <= 1;
  const total = points.reduce((a, p) => a + p.value, 0);
  const tk = ticks(max, 4);
  const sel = hit !== null ? points[hit] : null;
  const every = Math.max(1, Math.ceil(points.length / (w < 520 ? 4 : 7)));
  const base = yAt(0, max, C);
  const d = linePath(points.map((p) => p.value), max, C);
  return (
    <figure className="grid gap-3">
      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted">
        <span>{series} per day · <span className="tabular-nums text-text">{fmtInt(total)}</span> in total{points.length > 0 && <> · Latest <span className="tabular-nums text-text">{fmtInt(points[points.length - 1].value)}</span> on {shortDate(points[points.length - 1].label)}</>}</span>
        <button type="button" aria-pressed={table} onClick={() => setTable((t) => !t)} className="min-h-9 rounded-full border border-hair px-3 transition-colors duration-150 hover:border-muted hover:text-text">{table ? "Show chart" : "Show data table"}</button>
      </figcaption>
      {points.length === 0 ? <p className="rounded-[20px] border border-dashed border-hair p-6 text-sm text-muted">No days in this range.</p> : table ? (
        <div className="w-scroll max-h-72" tabIndex={0} role="region" aria-label="Table"><table className="w-table"><caption className="sr-only">{series} per day</caption><thead><tr><th scope="col">Day</th><th scope="col" className="num">{unit}</th></tr></thead><tbody>{points.map((p) => <tr key={p.label}><th scope="row" className="font-normal">{p.label}</th><td className="num">{fmtInt(p.value)}</td></tr>)}</tbody></table></div>
      ) : (
        <div ref={wrap} className="relative">
          <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} className="block max-w-full touch-pan-y select-none" role="group" aria-labelledby={`${id}-t`}
            onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); setHit(nearestIndex(e.clientX - r.left, points.length, C)); }} onPointerLeave={() => setHit(null)}>
            <title id={`${id}-t`}>{series} per day, from {points[0].label} to {points[points.length - 1].label}. Highest {fmtInt(Math.max(...points.map((p) => p.value)))}. Focus the chart and use the arrow keys to read each day.{ms.length ? ` Marked: ${ms.map((x) => `${x.m.label}, ${x.m.date.slice(0, 10)}`).join("; ")}.` : ""}</title>
            <defs><linearGradient id={`${id}-g`} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="var(--color-gold)" stopOpacity=".34" /><stop offset="1" stopColor="var(--color-gold)" stopOpacity="0" /></linearGradient></defs>
            {tk.map((v) => <g key={v}><line x1={C.l} x2={w - C.r} y1={yAt(v, max, C)} y2={yAt(v, max, C)} stroke="var(--color-hair)" strokeWidth="1" opacity={v === 0 ? 1 : .6} /><text x={C.l - 8} y={yAt(v, max, C) + 4} textAnchor="end" fontSize="11" fill="var(--color-muted)" className="tabular-nums">{fmtInt(Math.round(v))}</text></g>)}
            {points.map((p, i) => (i % every === 0 || i === points.length - 1) && !(i !== points.length - 1 && points.length - 1 - i < every * 0.6) && <text key={p.label} x={xAt(i, points.length, C)} y={h - 8} textAnchor={i === 0 ? "start" : i === points.length - 1 ? "end" : "middle"} fontSize="11" fill="var(--color-muted)">{shortDate(p.label)}</text>)}
            {lone ? points.map((p, i) => p.value > 0 && <rect key={p.label} x={xAt(i, points.length, C) - 7} y={yAt(p.value, max, C)} width="14" height={base - yAt(p.value, max, C)} rx="5" fill="var(--color-gold)" className={cx(intro && "fade-in")} />) : <>
            <path d={`${d} L${xAt(points.length - 1, points.length, C).toFixed(1)} ${base.toFixed(1)} L${xAt(0, points.length, C).toFixed(1)} ${base.toFixed(1)} Z`} fill={`url(#${id}-g)`} className={cx(intro && "fade-in")} />
            </>}
            {ms.map(({ m, i }, k) => { const dy = (stack - 1 - lanes[k]) * 24, x = xAt(i, points.length, C), t = m.label, bw = Math.min(t.length * 6.4 + 16, w - C.l - C.r), left = x + bw > w - C.r; const rx = Math.max(C.l, Math.min(left ? x - bw - 4 : x + 4, w - C.r - bw)); const shownT = t.length * 6.4 + 16 > bw ? `${t.slice(0, Math.max(3, Math.floor((bw - 16) / 6.4) - 1))}…` : t; return (
              <g key={m.date + m.label}><line x1={x} x2={x} y1={C.t - 6 - dy} y2={base} stroke="var(--color-muted)" strokeDasharray="4 4" /><rect x={rx} y={C.t - 20 - dy} width={bw} height="22" rx="8" fill="var(--color-raised)" stroke="var(--color-hair)" /><text x={rx + 8} y={C.t - 5 - dy} fontSize="11.5" fill="var(--color-text)">{shownT}</text></g>); })}
            {!lone && <path d={d} fill="none" stroke="var(--color-gold)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" pathLength={1} className={cx(intro && "draw-once")} style={{ ["--len" as string]: 1 }} />}
            {!lone && points.length <= 45 && points.map((p, i) => <circle key={p.label} cx={xAt(i, points.length, C)} cy={yAt(p.value, max, C)} r={hit === i ? 5 : 2.5} fill="var(--color-gold)" className={cx(intro && "fade-in")} />)}
            {hit !== null && <line x1={xAt(hit, points.length, C)} x2={xAt(hit, points.length, C)} y1={C.t} y2={base} stroke="var(--color-text)" strokeOpacity=".5" strokeDasharray="3 3" />}
            <rect x={C.l} y={0} width={w - C.l - C.r} height={base} fill="transparent" tabIndex={0} role="img" aria-label={sel ? `${sel.label}: ${fmtInt(sel.value)} ${unit}` : `${series} chart. Use the arrow keys to read values.`}
              className="outline-none focus-visible:stroke-gold focus-visible:[stroke-width:2]" stroke="transparent"
              onFocus={() => setHit((x) => x ?? points.length - 1)} onBlur={() => setHit(null)}
              onKeyDown={(e) => { const k = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : e.key === "Home" ? -999 : e.key === "End" ? 999 : 0; if (!k) return; e.preventDefault(); setHit((x) => Math.min(points.length - 1, Math.max(0, (x ?? 0) + k))); }} />
          </svg>
          <p aria-live="polite" className={cx("pointer-events-none absolute right-2 top-0 rounded-lg border border-hair bg-raised px-2.5 py-1 text-xs tabular-nums", sel ? "" : "invisible")}>{sel ? `${shortDate(sel.label)}: ${fmtInt(sel.value)} ${unit}` : "."}</p>
        </div>
      )}
    </figure>
  );
}
