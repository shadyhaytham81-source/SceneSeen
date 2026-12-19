"use client";
import { VtLink as Link } from "./vt-link";
import { useCallback, useState, type ReactNode } from "react";
import { cx } from "@/components/ui";

export interface Hot { id: string; label: string; box: readonly [number, number, number, number] }
const pct = (n: number) => `${(n * 100).toFixed(2)}%`;

/** A real frame with real, tappable hotspots (boxes are fractions of the frame, so they stay exact at any size). One gold box marks the selected item and travels to the next one. */
export function HotspotFrame({ src, alt, hots, selectedId, onSelect, hrefs, tc, priority, className, name, fit, children }: {
  src: string | null | undefined; alt: string; hots: Hot[]; selectedId?: string | null; onSelect?: (id: string) => void; hrefs?: Record<string, string>;
  tc?: string; priority?: boolean; className?: string; name?: string; fit?: "cover" | "contain"; children?: ReactNode;
}) {
  const sel = hots.find((h) => h.id === selectedId);
  // The picture and its boxes live in one layer with the film's own shape, so a cropped widescreen frame can never shift a box off its object.
  const [a, setA] = useState(16 / 9);
  const measure = useCallback((im: HTMLImageElement | null) => { if (im?.complete && im.naturalHeight) setA(im.naturalWidth / im.naturalHeight); }, []);
  return (
    <div className={cx("frame aspect-video max-lg:!rounded-none", className)} style={{ containerType: "size" }}>
      <div className="absolute top-1/2" dir="ltr" style={{ aspectRatio: a, width: `${fit === "contain" ? "min" : "max"}(100cqw, ${a} * 100cqh)`, left: "50%", transform: "translate(-50%, -50%)" }}>
        {src
          // eslint-disable-next-line @next/next/no-img-element
          ? <img ref={measure} onLoad={(e) => measure(e.currentTarget)} src={src} alt={alt} loading={priority ? "eager" : "lazy"} decoding="async" fetchPriority={priority ? "high" : undefined} className="size-full max-w-none" />
          : <div className="grid size-full place-items-center p-3 text-center text-sm text-muted">{alt}</div>}
      </div>
      {tc && <span className="tc absolute bottom-2 start-2 z-[1] rounded-[4px] bg-canvas/85 px-1.5 py-0.5 text-text">{tc}</span>}
      {children}
      <div className="absolute top-1/2" dir="ltr" role="group" aria-label={name} style={{ aspectRatio: a, width: `${fit === "contain" ? "min" : "max"}(100cqw, ${a} * 100cqh)`, left: "50%", transform: "translate(-50%, -50%)" }}>
        {hots.map((h) => {
          const [x1, y1, x2, y2] = h.box;
          const on = h.id === selectedId;
          const pos = { left: pct((x1 + x2) / 2), top: pct((y1 + y2) / 2), width: `max(${pct(x2 - x1)}, 2.75rem)`, height: `max(${pct(y2 - y1)}, 2.75rem)` };
          const inner = !on && <span aria-hidden className="spot-dot" />;
          return (
            <span key={h.id}>
              {!on && <span aria-hidden className="spot-ring" style={{ left: pct(x1), top: pct(y1), width: pct(x2 - x1), height: pct(y2 - y1), opacity: 0.55 }} />}
              {hrefs?.[h.id]
                ? <Link href={hrefs[h.id]!} aria-label={h.label} className="spot" style={pos}>{inner}</Link>
                : <button type="button" aria-label={h.label} aria-pressed={on} onClick={() => onSelect?.(h.id)} className="spot" style={pos}>{inner}</button>}
            </span>
          );
        })}
        {sel && (
          <div aria-hidden className="detbox" data-tag={sel.box[1] < 0.12 ? "in" : "out"} style={{ left: pct(sel.box[0]), top: pct(sel.box[1]), width: pct(sel.box[2] - sel.box[0]), height: pct(sel.box[3] - sel.box[1]) }}>
            <span className="dettag">{sel.label}</span>
          </div>
        )}
      </div>
    </div>
  );
}
