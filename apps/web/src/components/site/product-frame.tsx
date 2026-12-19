"use client";
import { useEffect, useRef, useState } from "react";
import { cx } from "@/components/ui";

/** Every product picture in a row or wall is the same 4:5 frame. A photo smaller than 160px on its short side is shown at its natural size on the surface, never upscaled. */
export function ProductFrame({ src, alt = "", noImage, className, style, eager }: { src: string | null | undefined; alt?: string; noImage?: string; className?: string; style?: React.CSSProperties; eager?: boolean }) {
  const img = useRef<HTMLImageElement>(null);
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  const check = (el: HTMLImageElement | null) => { if (el && el.naturalWidth) setNat((p) => (p && p.w === el.naturalWidth ? p : { w: el.naturalWidth, h: el.naturalHeight })); };
  useEffect(() => { check(img.current); }, [src]);
  const small = !!nat && Math.min(nat.w, nat.h) < 160;
  return (
    <div style={style} className={cx("relative grid aspect-[4/5] place-items-center overflow-hidden rounded-[14px] bg-surface", className)}>
      {src
        // eslint-disable-next-line @next/next/no-img-element
        ? <img ref={img} src={src} alt={alt} loading={eager ? "eager" : "lazy"} fetchPriority={eager ? "high" : undefined} decoding="async" onLoad={(e) => check(e.currentTarget)}
            className={small ? "absolute inset-0 m-auto h-auto max-h-full w-auto max-w-full object-contain" : "size-full object-cover"} style={small && nat ? { width: nat.w } : undefined} />
        : <span className="p-3 text-center text-sm text-muted">{noImage}</span>}
    </div>
  );
}
