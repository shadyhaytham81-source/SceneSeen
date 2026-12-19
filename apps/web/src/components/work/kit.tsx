"use client";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import Link from "next/link";
import { Check, Copy, Search, X } from "lucide-react";
import { BrandMark } from "@/components/brand/logo";
import { Button, ErrorNote, Field, Textarea, cx } from "@/components/ui";
import { PAGE } from "@/lib/work/hooks";

export function PageHead({ title, sub, actions, back }: { title: string; sub?: ReactNode; actions?: ReactNode; back?: ReactNode }) {
  return (
    <header className="mb-8 grid gap-1">
      {back}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0"><h1 className="title text-[1.75rem] sm:text-4xl [overflow-wrap:anywhere]">{title}</h1>{sub && <div className="mt-2 text-sm text-muted">{sub}</div>}</div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
    </header>
  );
}
export function Panel({ title, children, actions, className, id, bare }: { title?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string; id?: string; bare?: boolean }) {
  const h = useId();
  return (
    <section aria-labelledby={title ? h : undefined} id={id} className={cx(!bare && "rounded-[22px] border border-hair bg-text/[.035] p-4 sm:p-6", className)}>
      {(title || actions) && <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h2 id={h} className="text-[13px] font-medium text-muted">{title}</h2>{actions}</div>}
      {children}
    </section>
  );
}
type Tone = "good" | "warn" | "bad" | "idle" | "info";
const TONES: Record<Tone, string> = { good: "bg-go/15 text-go", warn: "bg-gold-deep text-gold", bad: "border border-stop/60 text-stop", idle: "bg-text/[.07] text-muted", info: "bg-teal-deep text-teal" };
export const Badge = ({ tone = "idle", children }: { tone?: Tone; children: ReactNode }) => <span className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium", TONES[tone])}>{children}</span>;

export function Progress({ value, label, tone, running }: { value: number; label: string; tone?: "bad"; running?: boolean }) {
  const p = Math.round(Math.min(1, Math.max(0, value)) * 100);
  return (
    <div className="grid gap-1">
      <div role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={p} className="h-2 overflow-hidden rounded-full bg-text/10">
        <div className={cx("h-full rounded-full transition-[width] duration-300", tone === "bad" ? "bg-stop" : "bg-gold", running && p < 100 && "sweep")} style={{ width: `${p}%` }} />
      </div>
      <p className="tc text-muted">{p}%</p>
    </div>
  );
}
/** Page-level loading: the mark, and only the mark. */
export const LoadMark = ({ label = "Loading", className }: { label?: string; className?: string }) => (
  <div role="status" aria-busy="true" className={cx("grid min-h-48 place-items-center", className)}><BrandMark animate="load" className="h-9 w-auto" /><span className="sr-only">{label}</span></div>
);
/** Loading / error / empty / content in one place. */
export function Gate<T>({ data, error, loading, retry, empty, children, rows: _rows = 4 }: { data: T | null; error: Error | null; loading: boolean; retry?: () => void; empty?: ReactNode; children: (d: T) => ReactNode; rows?: number }) {
  if (error && !data) return <ErrorNote error={error} retry={retry} />;
  if (!data) return <LoadMark />;
  return <div aria-busy={loading || undefined}>{error && <div className="mb-3"><ErrorNote error={error} retry={retry} /></div>}{empty ?? children(data)}</div>;
}
/** An empty state names what is missing and the next action. */
export const NoItems = ({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) => (
  <div className="grid justify-items-start gap-3 rounded-[22px] border border-dashed border-hair p-6 sm:p-8"><h2 className="title text-xl">{title}</h2>{children && <p className="max-w-prose text-sm text-muted">{children}</p>}{action}</div>
);

export function Pager({ total, offset, limit = PAGE, onChange }: { total: number; offset: number; limit?: number; onChange: (offset: number) => void }) {
  if (total <= limit) return null;
  const from = offset + 1, to = Math.min(total, offset + limit);
  return (
    <nav aria-label="Pages" className="mt-4 flex flex-wrap items-center justify-between gap-2 text-sm">
      <p aria-live="polite">{from}–{to} of {total}</p>
      <div className="flex gap-2">
        <Button size="sm" variant="secondary" disabled={offset <= 0} onClick={() => onChange(Math.max(0, offset - limit))}>Previous</Button>
        <Button size="sm" variant="secondary" disabled={to >= total} onClick={() => onChange(offset + limit)}>Next</Button>
      </div>
    </nav>
  );
}
export function SearchBox({ value, onChange, label = "Search", placeholder }: { value: string; onChange: (v: string) => void; label?: string; placeholder?: string }) {
  return (
    <label className="relative block min-w-[12rem] flex-1 sm:max-w-sm">
      <span className="sr-only">{label}</span>
      <Search aria-hidden className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 opacity-60" />
      <input type="search" value={value} placeholder={placeholder ?? label} onChange={(e) => onChange(e.target.value)} className="min-h-11 w-full rounded-full border border-hair bg-raised/60 pl-9 pr-3 text-base placeholder:text-muted" />
    </label>
  );
}

/** Tabs with roving focus and arrow keys. Panels are rendered by the caller under the matching id. */
export function Tabs<K extends string>({ tabs, value, onChange, label, bare }: { tabs: { id: K; label: string; badge?: number | null }[]; value: K; onChange: (k: K) => void; label: string; bare?: boolean }) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({});
  const key = (e: KeyboardEvent, i: number) => {
    const n = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? tabs.length - 1 : null;
    if (n === null) return;
    e.preventDefault();
    const t = tabs[(n + tabs.length) % tabs.length];
    onChange(t.id); refs.current[t.id]?.focus();
  };
  return (
    <div role="tablist" aria-label={label} className={cx("flex gap-1 overflow-x-auto", !bare && "mb-6 border-b border-hair")}>
      {tabs.map((t, i) => (
        <button key={t.id} ref={(el) => { refs.current[t.id] = el; }} role="tab" id={`tab-${t.id}`} aria-selected={value === t.id} aria-controls={`panel-${t.id}`} tabIndex={value === t.id ? 0 : -1}
          onClick={() => onChange(t.id)} onKeyDown={(e) => key(e, i)}
          className={cx("-mb-px min-h-11 whitespace-nowrap border-b-2 px-4 text-sm font-medium transition-colors duration-[190ms]", value === t.id ? "border-gold text-text" : "border-transparent text-muted hover:text-text")}>
          {t.label}{t.badge ? <span className="ml-1.5 rounded-full bg-gold px-1.5 text-xs text-gold-ink">{t.badge}</span> : null}
        </button>
      ))}
    </div>
  );
}
export const TabPanel = ({ id, children }: { id: string; children: ReactNode }) => <div role="tabpanel" id={`panel-${id}`} aria-labelledby={`tab-${id}`} tabIndex={-1}>{children}</div>;

/** Native <dialog>: focus trap, Escape and inert background come from the browser. */
export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const h = useId();
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} aria-labelledby={h} onClose={onClose} onClick={(e) => { if (e.target === ref.current) onClose(); }}
      className={cx("m-auto max-h-[90dvh] w-[min(94vw,34rem)] rounded-[26px] border border-hair bg-surface p-0 text-text max-sm:mb-0 max-sm:rounded-b-none", wide && "w-[min(94vw,60rem)]")}>
      {open && (
        <div className="grid gap-4 p-5">
          <div className="flex items-start justify-between gap-3"><h2 id={h} className="title text-xl">{title}</h2><button type="button" aria-label="Close" onClick={onClose} className="grid size-11 place-items-center rounded-full transition-colors duration-150 hover:bg-text/10"><X aria-hidden className="size-5" /></button></div>
          {children}
        </div>
      )}
    </dialog>
  );
}
export interface ConfirmSpec { title: string; body?: ReactNode; confirm: string; danger?: boolean; noteLabel?: string; noteRequired?: boolean; onConfirm: (note: string) => void | Promise<unknown> }
/** Destructive actions ask first. Pass a spec to open it, null to close. */
export function ConfirmDialog({ spec, onClose }: { spec: ConfirmSpec | null; onClose: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => setNote(""), [spec]);
  const need = !!spec?.noteRequired && !note.trim();
  return (
    <Modal open={!!spec} onClose={onClose} title={spec?.title ?? ""}>
      <form onSubmit={async (e) => { e.preventDefault(); if (!spec || need) return; setBusy(true); try { await spec.onConfirm(note.trim()); } finally { setBusy(false); onClose(); } }} className="grid gap-4">
        {spec?.body && <div className="text-sm">{spec.body}</div>}
        {spec?.noteLabel && <Field label={spec.noteLabel}><Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} required={spec.noteRequired} maxLength={2000} /></Field>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" variant={spec?.danger ? "danger" : "primary"} busy={busy} disabled={need}>{spec?.confirm}</Button>
        </div>
      </form>
    </Modal>
  );
}
export function CopyButton({ text, label = "Copy" }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <Button size="sm" variant="secondary" onClick={async () => { try { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 2000); } catch { /* clipboard blocked */ } }}>
      {done ? <Check aria-hidden className="size-4" /> : <Copy aria-hidden className="size-4" />}<span aria-live="polite">{done ? "Copied" : label}</span>
    </Button>
  );
}
/** Image that tells the truth when it cannot load. */
export function Pic({ src, alt, className }: { src: string | null | undefined; alt: string; className?: string }) {
  const [bad, setBad] = useState(false);
  if (!src || bad) return <div role="img" aria-label={alt || "No image"} className={cx("grid place-items-center bg-raised text-xs text-muted", className)}>No image</div>;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt} loading="lazy" onError={() => setBad(true)} className={cx("object-cover", className)} />;
}
/** A number set as type on the canvas. */
export const Stat = ({ label, value, hint, size = "md" }: { label: string; value: ReactNode; hint?: string; size?: "md" | "lg" }) => (
  <div className="min-w-0"><p className="text-[13px] text-muted">{label}</p><p className={cx("figure mt-2", size === "lg" ? "text-5xl" : "text-4xl")}>{value}</p>{hint && <p className="mt-2 text-xs text-muted">{hint}</p>}</div>
);
export const BackLink = ({ href, children }: { href: string; children: ReactNode }) => <Link href={href} className="mb-2 inline-flex min-h-9 items-center text-sm text-muted transition-colors duration-150 hover:text-text">← {children}</Link>;
export const DL = ({ items }: { items: [string, ReactNode][] }) => <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">{items.map(([k, v]) => <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="min-w-0 [overflow-wrap:anywhere]">{v}</dd></div>)}</dl>;

/** An editorial form row: what it is and why on the left, the fields on the right. */
export function FormRow({ title, note, children, id }: { title: string; note?: ReactNode; children: ReactNode; id?: string }) {
  const h = useId();
  return (
    <section aria-labelledby={h} id={id} className="grid gap-x-16 gap-y-5 border-t border-hair py-8 first:border-t-0 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)]">
      <div><h2 id={h} className="text-[15px] font-medium">{title}</h2>{note && <p className="mt-2 text-sm text-muted">{note}</p>}</div>
      <div className="grid min-w-0 max-w-2xl content-start gap-4">{children}</div>
    </section>
  );
}
/** Steps that advance: done, current, upcoming. */
export function Steps({ steps }: { steps: { label: string; state: "done" | "current" | "todo" }[] }) {
  return (
    <ol className="mb-4 flex flex-wrap gap-x-8 gap-y-3" aria-label="Steps">
      {steps.map((s, i) => (
        <li key={s.label} aria-current={s.state === "current" ? "step" : undefined} className="flex items-center gap-3 text-sm">
          <span aria-hidden className={cx("grid size-7 place-items-center rounded-full border text-xs font-semibold tabular-nums transition-colors duration-150", s.state === "done" ? "border-gold bg-gold text-gold-ink" : s.state === "current" ? "border-gold text-gold" : "border-hair text-muted")}>{s.state === "done" ? <Check className="size-4" /> : i + 1}</span>
          <span className={s.state === "todo" ? "text-muted" : "text-text"}>{s.label}<span className="sr-only">{s.state === "done" ? ", done" : s.state === "current" ? ", current step" : ", not started"}</span></span>
        </li>
      ))}
    </ol>
  );
}

/** A photo at no more than its own pixels, centred on a raised tile, so a small picture is never blown up. */
export function FitImage({ src, alt, ratio = "aspect-[4/3]" }: { src: string | null | undefined; alt: string; ratio?: string }) {
  const [nat, setNat] = useState<{ w: number; h: number } | null>(null);
  if (!src) return <Pic src={null} alt={alt} className={cx(ratio, "w-full")} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <div className={cx("grid w-full place-items-center bg-raised", ratio)}><img src={src} alt={alt} onLoad={(e) => setNat({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })} className="max-h-full max-w-full object-contain" style={nat ? { maxWidth: nat.w, maxHeight: nat.h } : undefined} /></div>;
}

/** Product thumbnail: the whole picture, filling a small tile. */
export function Thumb({ src, alt = "", className }: { src: string | null | undefined; alt?: string; className?: string }) {
  if (!src) return <Pic src={null} alt={alt} className={className} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <div className={cx("overflow-hidden bg-raised", className)}><img src={src} alt={alt} loading="lazy" className="size-full object-cover" /></div>;
}
