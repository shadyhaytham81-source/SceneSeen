"use client";
import { ImageUp } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent } from "react";
import { Button, cx } from "@/components/ui";
import { imageError } from "@/lib/work/io";

/** Drop or pick one image. Validates type and size and shows a local preview. */
export function ImageDrop({ file, onFile, label, disabled }: { file: File | null; onFile: (f: File | null) => void; label: string; disabled?: boolean }) {
  const pick = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => { if (!file) { setUrl(null); return; } const u = URL.createObjectURL(file); setUrl(u); return () => URL.revokeObjectURL(u); }, [file]);
  const take = (f: File | undefined) => { if (!f) return; const e = imageError(f); setErr(e); if (!e) onFile(f); };
  const drop = (e: DragEvent) => { e.preventDefault(); setDrag(false); if (!disabled) take(e.dataTransfer.files?.[0]); };
  return (
    <div className="grid gap-2">
      <div role="group" aria-label={label} onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={drop}
        className={cx("grid justify-items-center gap-2 rounded-[18px] border border-dashed p-4 text-center transition-colors duration-150", drag ? "border-gold bg-gold-deep" : "border-muted/50", disabled && "opacity-50")}>
        {url ? /* eslint-disable-next-line @next/next/no-img-element */ <img src={url} alt={`Selected: ${file?.name}`} className="max-h-56 max-w-full rounded-[12px] object-contain" /> : <ImageUp aria-hidden className="size-6 text-muted" />}
        <p className="text-sm text-muted">{file ? `${file.name} · ${(file.size / 1048576).toFixed(1)} MB` : "Drop a PNG, JPEG or WebP image here"}</p>
        <input ref={pick} type="file" className="sr-only" tabIndex={-1} accept="image/png,image/jpeg,image/webp" disabled={disabled} onChange={(e) => { take(e.target.files?.[0]); e.target.value = ""; }} data-testid="image-input" />
        <Button size="sm" variant="secondary" disabled={disabled} onClick={() => pick.current?.click()}>{file ? "Choose another" : "Choose an image"}</Button>
      </div>
      {err && <p role="alert" className="text-sm text-stop">{err}</p>}
    </div>
  );
}
