"use client";
import Link from "next/link";
import { totalOf } from "@/lib/work/screen-time";
import { useState } from "react";
import type { BrandPlacement, BrandReport } from "@sceneseen/api-client";
import { api } from "@/lib/api";
import { Button, ExactStamp, btn, cx } from "@/components/ui";
import { useData } from "@/lib/use-data";
import { useRun } from "@/lib/work/context";
import { fmtInt, jobActive, presetRange } from "@/lib/work/format";
import { Badge, Gate, Modal, Progress } from "../kit";
import { JobCard } from "../studio/overview";

/* ------------------------------------------------------------------ helpers */

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const secs = (s: number) => (s >= 60 ? `${Math.floor(s / 60)} min ${String(Math.round(s % 60)).padStart(2, "0")} s` : `${s < 10 ? s.toFixed(1) : Math.round(s)} s`);
const onScreen = (p: BrandPlacement) => p.observed_seconds ?? (p.spans ?? []).reduce((a, [x, y]) => a + (y - x), 0);
const where = (p: BrandPlacement) => `${p.show.title} · S${p.episode.season} E${p.episode.number}`;

/** The episode as a line, with the product's time on screen in gold. The signature of the Brand space. */
export function Runtime({ spans, duration, big = false, label }: { spans: [number, number][]; duration: number; big?: boolean; label: string }) {
  return (
    <div role="img" aria-label={label} className={cx("relative overflow-hidden bg-hair", big ? "h-2.5 rounded-[5px]" : "h-1.5 rounded-[3px]")}>
      {spans.map(([a, z], i) => (
        <i key={i} className="absolute inset-y-0 min-w-[3px] rounded-[inherit] bg-gold" style={{ left: `${(a / duration) * 100}%`, width: `${((z - a) / duration) * 100}%` }} />
      ))}
    </div>
  );
}

export function Still({ p, className }: { p: BrandPlacement; className?: string }) {
  // pad the box so small items (jewellery) still read as a marked area
  const [bx1, by1, bx2, by2] = p.box ?? [0, 0, 0, 0];
  const pad = (a: number, z: number) => { const m = Math.max(0.012, (0.07 - (z - a)) / 2); return [Math.max(0, a - m), Math.min(1, z + m)]; };
  const [x1, x2] = pad(bx1, bx2), [y1, y2] = pad(by1, by2);
  return (
    <span className={cx("relative block aspect-video overflow-hidden rounded-[20px] bg-raised", className)}>
      {/* eslint-disable-next-line @next/next/no-img-element -- signed, expiring frame from the API */}
      {p.frame_url ? <img src={p.frame_url} alt={`Scene from ${p.show.title}`} className="size-full object-cover" /> : null}
      {p.box && <span aria-hidden className="absolute rounded-[6px] ring-2 ring-gold shadow-[0_0_0_9999px_rgba(9,9,9,.28)]" style={{ left: `${x1 * 100}%`, top: `${y1 * 100}%`, width: `${(x2 - x1) * 100}%`, height: `${(y2 - y1) * 100}%` }} />}
      {p.first_seen != null && <span className="absolute bottom-3 start-3 rounded-full bg-canvas/80 px-2.5 py-1 text-xs tabular-nums text-text">{clock(p.first_seen)}</span>}
    </span>
  );
}

/* ------------------------------------------------------------------ page */

export function ScreenCredits({ id }: { id: string }) {
  const d = useData(() => api.brand.get(id), [id], { poll: (b) => (jobActive(b.job) ? 2500 : null) });
  const place = useData(() => api.brand.placements(id).catch(() => null), [id]);
  const month = useData(() => api.brand.report(id, presetRange(30)).catch(() => null), [id]);
  const prods = useData(() => api.brand.products(id, { limit: 100 }).catch(() => null), [id]);
  const [open, setOpen] = useState<BrandPlacement | null>(null);

  return (
    <Gate {...d} retry={d.reload}>{(b) => {
      const credits = (place.data?.items ?? []).filter((p) => p.status === "approved").sort((x, y) => onScreen(y) - onScreen(x));
      const productCount = new Set(credits.flatMap(p => p.product ? [p.product.id] : [])).size;
      const total = [...new Set(credits.map(p => p.episode.id))].reduce((sum, id) => {
        const rows = credits.filter(p => p.episode.id === id);
        return sum + totalOf(rows.flatMap(p => p.spans ?? []));
      }, 0);
      const episodes = new Set(credits.map((p) => p.episode.id)).size;
      const r = month.data;
      const img = (pid?: string) => prods.data?.items.find((x) => x.id === pid)?.image_url ?? null;
      const f = credits[0];
      return (
        <div className="grid gap-14">
          <header className="grid max-w-4xl gap-3">
            <p className="kicker">Screen credits</p>
            {!place.data ? <h1 className="title text-3xl sm:text-4xl">{b.name}</h1> : credits.length ? (
              <h1 className="title text-3xl leading-[1.12] sm:text-[2.6rem]">{b.name} was on screen for up to <span className="text-gold">{secs(total)}</span>, in {episodes} {episodes === 1 ? "episode" : "episodes"}.</h1>
            ) : <h1 className="title text-3xl sm:text-4xl">{b.name} is not on screen yet.</h1>}
            {credits.length > 0 && r && (
              <p className="text-muted">{productCount} {productCount === 1 ? "product" : "products"} confirmed by a person, and {fmtInt(r.engagement_exact.store_click)} {r.engagement_exact.store_click === 1 ? "visit" : "visits"} to your shop from those scenes in the last 30 days.{r.demo ? " Viewer numbers are demo data, not real viewers." : ""}</p>
            )}
            {!b.visible && <span><Badge tone="warn">Hidden from viewers</Badge></span>}
          </header>

          {place.data && !credits.length && (
            <section className="grid gap-4 rounded-[26px] border border-dashed border-hair p-8 sm:p-10">
              <h2 className="title text-2xl">How your products get here</h2>
              <ol className="grid gap-3 text-sm text-muted sm:grid-cols-3">
                <li><b className="block text-text">1. Your catalogue is on SceneSeen</b>{b.catalogue.products ? `${b.catalogue.products} products listed.` : "Import it from a CSV, Shopify or WooCommerce file."}</li>
                <li><b className="block text-text">2. A production finds them in a scene</b>The AI suggests matches; the production team confirms the product identity.</li>
                <li><b className="block text-text">3. Viewers see the exact item</b>Each confirmed scene shows here, with how long it was on screen.</li>
              </ol>
              {b.catalogue.products === 0 && <Link href={`/business/${id}/import`} className={btn("primary") + " justify-self-start"}>Import your catalogue</Link>}
            </section>
          )}

          {f && (
            <section aria-label="Longest on screen" className="grid items-center gap-9 lg:grid-cols-[1.35fr_1fr]">
              <button type="button" onClick={() => setOpen(f)} className="group text-start" aria-label={`Open ${f.product?.title ?? f.object}`}><Still p={f} className="transition-transform duration-300 group-hover:scale-[1.01]" /></button>
              <div className="grid content-start gap-5">
                <p className="text-[13px] font-medium uppercase tracking-[.2em] text-muted">Longest on screen</p>
                <div className="flex items-center gap-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  {img(f.product?.id) ? <img src={img(f.product?.id)!} alt="" className="size-16 shrink-0 rounded-[14px] object-cover" /> : null}
                  <div className="min-w-0"><h2 className="title text-2xl [overflow-wrap:anywhere]">{f.product?.title ?? f.object}</h2><p className="text-sm text-muted">{where(f)}{f.episode.title ? ` “${f.episode.title}”` : ""}</p></div>
                </div>
                {f.spans && f.duration ? <div><Runtime big spans={f.spans} duration={f.duration} label={`On screen at ${f.spans.map(([a]) => clock(a)).join(", ")} of ${clock(f.duration)}`} />
                  <div className="mt-1.5 flex justify-between text-xs tabular-nums text-muted"><span>0:00</span><span>{clock(f.duration)}</span></div></div> : null}
                <dl className="grid grid-cols-2 gap-6 border-t border-hair pt-5">
                  <div><dt className="text-[13px] text-muted">On screen</dt><dd className="mt-1 text-2xl font-semibold tabular-nums">{secs(onScreen(f))}</dd></div>
                  <div><dt className="text-[13px] text-muted">Verification</dt><dd className="mt-1 text-lg font-semibold">{f.product ? "Exact match" : "Brand confirmed"}</dd></div>
                </dl>
              </div>
            </section>
          )}

          {credits.length > 0 && (
            <section aria-labelledby="every-h">
              <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2"><h2 id="every-h" className="title text-xl">Every scene</h2><span className="text-[13px] text-muted">Longest on screen first</span></div>
              <div aria-hidden className="hidden grid-cols-[8.5rem_minmax(0,1.1fr)_minmax(0,1.4fr)_6rem] gap-6 border-b border-hair px-2 pb-2 text-xs text-muted lg:grid"><span /><span>Product</span><span>Where in the episode</span><span className="text-end">On screen</span></div>
              <ul>{credits.map((p) => {
                return (
                  <li key={p.id}>
                    <button type="button" onClick={() => setOpen(p)} className="grid w-full grid-cols-[6rem_minmax(0,1fr)_4.5rem] items-center gap-4 border-b border-hair px-2 py-4 text-start transition-colors duration-150 hover:bg-surface lg:grid-cols-[8.5rem_minmax(0,1.1fr)_minmax(0,1.4fr)_6rem] lg:gap-6">
                      <span className="relative block aspect-video overflow-hidden rounded-[10px] bg-raised">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        {p.crop_url ? <img src={p.crop_url} alt="" className="size-full object-cover" />
                          : p.frame_url ? <img src={p.frame_url} alt="" className="size-full scale-150 object-cover" style={p.box ? { objectPosition: `${((p.box[0] + p.box[2]) / 2) * 100}% ${((p.box[1] + p.box[3]) / 2) * 100}%`, transformOrigin: `${((p.box[0] + p.box[2]) / 2) * 100}% ${((p.box[1] + p.box[3]) / 2) * 100}%` } : undefined} /> : null}
                      </span>
                      <span className="min-w-0"><span className="block truncate font-medium">{p.product?.title ?? "Brand only"}</span><span className="block truncate text-[13px] text-muted">{where(p)}</span></span>
                      <span className="hidden min-w-0 lg:block">{p.spans && p.duration ? <><Runtime spans={p.spans} duration={p.duration} label={`On screen at ${p.spans.map(([a]) => clock(a)).join(", ")}`} />
                        <span className="mt-1.5 flex justify-between text-[11.5px] tabular-nums text-muted"><span className="truncate">at {p.spans.map(([a]) => clock(a)).join(", ")}</span><span>of {clock(p.duration)}</span></span></> : null}</span>
                      <span className="text-end font-semibold tabular-nums">{secs(onScreen(p))}<small className="block text-[11.5px] font-normal text-muted">{p.spans?.length ?? 0} {(p.spans?.length ?? 0) === 1 ? "stretch" : "stretches"}</small></span>
                    </button>
                  </li>
                );
              })}</ul>
            </section>
          )}

          <Unplaced r={r} credited={new Set(credits.map((p) => p.product?.id))} img={img} />
          <Health id={id} b={b} reload={d.reload} />
          <Credit p={open} onClose={() => setOpen(null)} img={img} />
        </div>
      );
    }}</Gate>
  );
}

/** Products that earned attention only as "Similar": never shown as the item on screen. */
function Unplaced({ r, credited, img }: { r: BrandReport | null | undefined; credited: Set<string | undefined>; img: (id?: string) => string | null }) {
  const rows = (r?.products ?? []).filter((x) => !credited.has(x.product_id) && (x.similar_impressions ?? 0) > 0).slice(0, 6);
  if (!rows.length) return null;
  return (
    <section aria-labelledby="sim-h" className="grid gap-4">
      <div><h2 id="sim-h" className="title text-xl">Similar recommendations</h2>
        <p className="mt-1 max-w-prose text-sm text-muted">SceneSeen showed these as <b className="font-semibold text-teal">Similar</b> to something in a scene. These recommendations do not verify a product identity.</p></div>
      <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{rows.map((x) => (
        <li key={x.product_id} className="flex items-center gap-3 rounded-[16px] border border-hair p-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {img(x.product_id) ? <img src={img(x.product_id)!} alt="" className="size-12 shrink-0 rounded-[10px] object-cover" /> : <span className="size-12 shrink-0 rounded-[10px] bg-raised" />}
          <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium">{x.title}</span><span className="text-xs text-muted">Shown as Similar {fmtInt(x.similar_impressions)} times</span></span>
          <span className="rounded-full bg-teal-deep px-2 py-0.5 text-[11px] font-semibold text-teal">Similar</span>
        </li>))}</ul>
    </section>
  );
}

/** Catalogue readiness and the latest job: quiet, at the bottom, only loud when something needs doing. */
function Health({ id, b, reload }: { id: string; b: import("@sceneseen/api-client").BrandWork; reload: () => void }) {
  const { busy, run } = useRun();
  const c = b.catalogue;
  const failedJob = b.job && b.job.status === "failed";
  return (
    <section aria-labelledby="cat-h" className="grid gap-5 border-t border-hair pt-8 lg:grid-cols-[1fr_1fr]">
      <div className="grid content-start gap-2">
        <h2 id="cat-h" className="text-[13px] font-medium text-muted">Catalogue</h2>
        {c.products === 0 ? <p>No products yet. <Link className="underline underline-offset-4" href={`/business/${id}/import`}>Import your catalogue</Link>.</p> : <>
          <p className="text-lg">{c.searchable_products} of {c.products} products can be matched to scenes.</p>
          {c.searchable_products < c.products && <Progress value={c.searchable_products / c.products} label="Products ready for matching" />}
          {c.images_failed > 0 && <p className="text-sm text-muted">{c.images_failed} {c.images_failed === 1 ? "product image" : "product images"} could not be loaded. <Link className="text-text underline underline-offset-4" href={`/business/${id}/products`}>Fix them in the catalogue</Link>.</p>}
          {c.searchable_products < c.products && !jobActive(b.job) && <Button className="justify-self-start" variant="secondary" size="sm" busy={busy} onClick={() => void run(() => api.brand.embed(id), "Preparing the catalogue.").then((x) => x && reload())}>Prepare products for matching</Button>}
          <div className="mt-1 flex flex-wrap gap-4 text-sm"><Link className="text-muted underline-offset-4 hover:text-text hover:underline" href={`/business/${id}/products`}>Open catalogue</Link><Link className="text-muted underline-offset-4 hover:text-text hover:underline" href={`/business/${id}/import`}>Import more products</Link></div>
        </>}
      </div>
      {b.job && (jobActive(b.job) || failedJob) && <div><p className="mb-3 text-[13px] font-medium text-muted">{failedJob ? "Last import failed" : "In progress"}</p><JobCard job={b.job} canAct={false} onChanged={reload} /></div>}
    </section>
  );
}

function Credit({ p, onClose, img }: { p: BrandPlacement | null; onClose: () => void; img: (id?: string) => string | null }) {
  return (
    <Modal open={!!p} onClose={onClose} title={p?.product?.title ?? p?.object ?? ""}>
      {p && <div className="grid gap-5">
        <Still p={p} />
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {img(p.product?.id) ? <img src={img(p.product?.id)!} alt="" className="size-12 rounded-[10px] object-cover" /> : null}
          <div className="min-w-0 flex-1"><p className="font-medium">{where(p)}</p><p className="text-sm text-muted">{p.variant ? `${p.variant} · ` : ""}{p.object}</p></div>
          {p.product ? <ExactStamp small /> : <Badge>Brand confirmed</Badge>}
        </div>
        {p.spans && p.duration ? <div><Runtime big spans={p.spans} duration={p.duration} label="Where in the episode" />
          <p className="mt-2 text-sm tabular-nums text-muted">At {p.spans.map(([a, z]) => `${clock(a)}–${clock(z)}`).join(", ")} of {clock(p.duration)}</p></div> : null}
        <dl className="border-t border-hair pt-4 text-sm">
          <div><dt className="text-muted">On screen</dt><dd className="text-lg font-semibold tabular-nums">{secs(onScreen(p))}</dd></div>
        </dl>
        <p className="text-xs text-muted">Confirmed by a person{p.verified_at ? ` on ${new Date(p.verified_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}` : ""}. Time on screen is estimated from the shots in this appearance.</p>
      </div>}
    </Modal>
  );
}
