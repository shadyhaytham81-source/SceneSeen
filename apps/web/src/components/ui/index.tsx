import { cloneElement, isValidElement, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactElement, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes, useId } from "react";
import { BadgeCheck, CircleDashed, HelpCircle } from "lucide-react";
import { EVIDENCE, type EvidenceKind } from "@sceneseen/api-client";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

type Variant = "primary" | "secondary" | "ghost" | "danger";
const V: Record<Variant, string> = {
  primary: "bg-gold font-semibold text-gold-ink hover:brightness-110 active:scale-[.98]", secondary: "border border-current/30 hover:border-current/60", ghost: "hover:bg-current/10", danger: "bg-stop text-stop-ink hover:brightness-105",
};
/** Works on night and on paper: uses currentColor for neutral variants. */
export const btn = (v: Variant = "primary", size: "sm" | "md" = "md") =>
  cx("inline-flex items-center justify-center gap-2 rounded-full font-medium transition duration-150 disabled:opacity-45", size === "sm" ? "min-h-10 px-4 text-sm" : "min-h-12 px-6", V[v]);
export function Button({ variant = "primary", size = "md", busy, children, className, disabled, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; size?: "sm" | "md"; busy?: boolean }) {
  return <button type="button" {...p} disabled={disabled || busy} aria-busy={busy || undefined} className={cx(btn(variant, size), className)}>{busy && <Spinner />}{children}</button>;
}
export const Spinner = () => <span aria-hidden className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" />;

const control = "w-full min-h-11 rounded-card border border-hair bg-raised/60 px-3 py-2 text-base placeholder:text-current/45 aria-[invalid=true]:border-stop";
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input {...p} className={cx(control, p.className)} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea rows={4} {...p} className={cx(control, p.className)} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select {...p} className={cx(control, "[&>option]:text-text", p.className)} />;
/** Label, hint and error wired to the control with ids. */
export function Field({ label, hint, error, children }: { label: string; hint?: string; error?: string | null; children: ReactElement<Record<string, unknown>> }) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">{label}</label>
      {isValidElement(children) && cloneElement(children, { id, "aria-invalid": !!error || undefined, "aria-describedby": hint || error ? `${id}-d` : undefined })}
      {(error || hint) && <p id={`${id}-d`} className={cx("text-sm", error ? "text-stop" : "opacity-70")}>{error || hint}</p>}
    </div>
  );
}

/** Solid gold, with a check and the words. Only ever rendered for a verified placement. */
export function ExactStamp({ by, small }: { by?: EvidenceKind; small?: boolean }) {
  return <span className="inline-grid justify-items-start gap-1"><span className={cx("inline-flex items-center gap-1.5 rounded-full bg-gold font-bold text-gold-ink", small ? "px-2.5 py-0.5 text-xs" : "px-3 py-1 text-sm")}><BadgeCheck aria-hidden className="size-4" />Exact match</span>{by && !small && <span className="text-sm text-gold">{EVIDENCE[by]}</span>}</span>;
}
export function SimilarTag({ small }: { small?: boolean }) {
  return <span className={cx("inline-flex items-center gap-1.5 rounded-full border border-teal/40 bg-teal-deep font-semibold text-teal", small ? "px-2.5 py-0.5 text-xs" : "px-3 py-1 text-sm")}><CircleDashed aria-hidden className="size-3.5" />{small ? "Similar" : "Similar, not the same item"}</span>;
}
export function UnknownTag() { return <span className="inline-flex items-center gap-1.5 text-sm text-muted"><HelpCircle aria-hidden className="size-4" />We don’t know this one yet</span>; }
export const Timecode = ({ s, className }: { s: string; className?: string }) => <span className={cx("tc rounded-md bg-canvas/85 px-1.5 py-0.5 text-text", className)}>{s}</span>;

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <div className="grid justify-items-start gap-3 rounded-card border border-dashed border-current/25 p-6"><p className="title text-lg">{title}</p>{children && <div className="max-w-prose opacity-80">{children}</div>}{action}</div>;
}
export function ErrorNote({ error, retry }: { error: Error | null; retry?: () => void }) {
  if (!error) return null;
  return <div role="alert" className="flex flex-wrap items-center gap-3 rounded-card border border-stop/60 bg-stop/10 px-4 py-3"><span>{error.message}</span>{retry && <Button size="sm" variant="secondary" onClick={retry}>Try again</Button>}</div>;
}
export const Skeleton = ({ className }: { className?: string }) => <div aria-hidden className={cx("animate-pulse rounded-frame bg-current/10", className)} />;
