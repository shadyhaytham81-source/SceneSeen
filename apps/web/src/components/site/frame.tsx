import type { CSSProperties, ReactNode } from "react";
import { cx } from "@/components/ui";

/** Every picture is a film frame: fixed ratio so nothing shifts while loading, optional timecode, never stretched past its pixels (callers cap the width). */
export function Frame({ src, alt, ratio = "frame", tc, className, children, priority, noImage, fit = "cover", style }: {
  src: string | null | undefined; alt: string; ratio?: "frame" | "poster" | "product"; tc?: string; className?: string; children?: ReactNode; priority?: boolean; noImage?: string; fit?: "cover" | "contain"; style?: CSSProperties;
}) {
  const [w, h] = ratio === "frame" ? [854, 480] : ratio === "poster" ? [400, 600] : [480, 600];
  return (
    <div style={style} className={cx("frame", ratio === "frame" ? "aspect-video" : ratio === "poster" ? "aspect-[2/3]" : "aspect-[4/5]", className)}>
      {src
        // eslint-disable-next-line @next/next/no-img-element
        ? <img src={src} alt={alt} width={w} height={h} loading={priority ? "eager" : "lazy"} decoding="async" fetchPriority={priority ? "high" : undefined} className={cx("size-full", fit === "cover" ? "object-cover" : "object-contain")} />
        : <div className="grid size-full place-items-center p-3 text-center text-sm text-muted">{noImage}</div>}
      {tc && <span className="tc absolute bottom-2 start-2 rounded-[4px] bg-canvas/85 px-1.5 py-0.5 text-text">{tc}</span>}
      {children}
    </div>
  );
}
