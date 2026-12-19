/** Exact geometry of the film's mark (118 x 74; panes 0-34% and 42-100%; corner 14). Never mirrored in RTL. */
export function BrandMark({ className, animate }: { className?: string; animate?: "reveal" | "load" }) {
  return (
    <svg viewBox="0 0 118 74" className={className} aria-hidden focusable="false" data-mark={animate} style={{ direction: "ltr" }}>
      <rect className="mark-gold" x="0" y="0" width="40.12" height="74" rx="14" fill="var(--color-gold)" />
      <rect className="mark-pane" x="49.56" y="0" width="68.44" height="74" rx="14" fill="var(--color-text)" />
    </svg>
  );
}
export function Wordmark({ className }: { className?: string }) {
  return <span dir="ltr" className={`wordmark ${className ?? ""}`}>SCENESEEN</span>;
}
/** Lock-up used in headers. */
export function Logo({ className, animate }: { className?: string; animate?: "reveal" }) {
  return <span dir="ltr" className={`inline-flex items-center gap-2.5 ${className ?? ""}`}><BrandMark animate={animate} className="h-[1.05em] w-auto" /><Wordmark className="text-[.82em]" /></span>;
}
