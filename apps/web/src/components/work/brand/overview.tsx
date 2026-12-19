"use client";
import Link from "next/link";
import { api } from "@/lib/api";
import { Button, btn } from "@/components/ui";
import { useData } from "@/lib/use-data";
import { useRun } from "@/lib/work/context";
import { ctrLabel, fmtInt, jobActive, presetRange } from "@/lib/work/format";
import { ExactStamp } from "@/components/ui";
import { fmtSeconds } from "@/lib/work/format";
import { Badge, FitImage, Gate, Progress, Stat } from "../kit";
import { JobCard } from "../studio/overview";

export function BrandOverview({ id }: { id: string }) {
  const d = useData(() => api.brand.get(id), [id], { poll: (b) => (jobActive(b.job) ? 2500 : null) });
  const week = useData(() => api.brand.report(id, presetRange(7)).catch(() => null), [id]);
  const place = useData(() => api.brand.placements(id).catch(() => null), [id]);
  const prods = useData(() => api.brand.products(id, { limit: 100 }).catch(() => null), [id]);
  const { busy, run } = useRun();
  return (
    <Gate {...d} retry={d.reload}>{(b) => {
      const c = b.catalogue;
      const pendingImgs = c.images - c.images_ready - c.images_failed;
      const latest = place.data?.items.filter((p) => p.status === "approved").sort((x, y) => (y.verified_at ?? "").localeCompare(x.verified_at ?? ""))[0] ?? null;
      const img = latest?.product ? prods.data?.items.find((p) => p.id === latest.product!.id)?.image_url ?? null : null;
      const w = week.data?.engagement;
      const anyJob = b.job && (jobActive(b.job) || b.job.status === "failed");
      return (
        <div className="grid gap-x-14 gap-y-12 lg:grid-cols-[58fr_34fr]">
          <section aria-label="Latest verified placement" className="min-w-0">
            {latest ? (
              <figure className="overflow-hidden rounded-[26px] border border-hair bg-raised">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {img ? <img src={img} alt={latest.product ? `Photo of ${latest.product.title}` : ""} className="aspect-video w-full object-cover" /> : null}
                <figcaption className="grid gap-1 border-t border-hair bg-canvas/60 p-6 sm:p-8">
                  <span className="kicker">Latest verified placement</span>
                  <span className="text-2xl font-semibold tracking-tight sm:text-3xl [overflow-wrap:anywhere]">{latest.product?.title ?? "Brand only"}</span>
                  <span className="text-sm text-text/80">{latest.show.title} · S{latest.episode.season} E{latest.episode.number}</span>
                </figcaption>
              </figure>
            ) : (
              <div className="grid min-h-72 content-center justify-items-start gap-3 rounded-[26px] border border-dashed border-hair p-8">
                <h2 className="title text-2xl">No verified placement yet</h2>
                <p className="max-w-prose text-sm text-muted">When a production identifies one of your products in an episode and a verifier approves it, it appears here with the episode it is in.</p>
                {c.products === 0 && <Link href={`/business/${id}/import`} className={btn("primary", "sm")}>Import your catalogue</Link>}
              </div>
            )}
          </section>
          <section className="grid min-w-0 content-start gap-10">
            <header>
              <h1 className="title text-3xl [overflow-wrap:anywhere] sm:text-4xl">{b.name}</h1>
              <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted">{!b.visible && <Badge tone="warn">Hidden from viewers</Badge>}{b.website && <span className="[overflow-wrap:anywhere]">{b.website}</span>}</p>
            </header>
            <div aria-label="Last 7 days">
              <p className="mb-5 text-[13px] text-muted">Last 7 days{week.data?.demo ? " · demo data, not real viewers" : ""}</p>
              {w ? (w.impression + w.product_view + w.store_click > 0 ? (
                <div className="grid gap-6"><Stat size="lg" label="Store clicks" value={fmtInt(w.store_click)} />
                  <div className="grid grid-cols-2 gap-6"><Stat label="Impressions" value={fmtInt(w.impression)} /><Stat label="Click-through rate" value={ctrLabel(w) === "No clicks yet" ? <span className="text-2xl font-medium tracking-normal text-muted">No clicks yet</span> : ctrLabel(w)} /></div></div>
              ) : <p className="text-sm text-muted">No activity yet. Numbers start when viewers open an episode that shows your products.</p>) : null}
              <Link href={`/business/${id}/report`} className={`${btn("primary")} mt-6`}>Open report</Link>
            </div>
            <div>
              <p className="text-[13px] text-muted">Catalogue</p>
              {c.products === 0 ? <p className="mt-2 text-sm">No products yet. <Link className="underline underline-offset-4" href={`/business/${id}/import`}>Import your catalogue</Link> or <Link className="underline underline-offset-4" href={`/business/${id}/products/new`}>add a product</Link>.</p> : (
                <>
                  <p className="mt-2 text-lg">{c.searchable_products} of {c.products} {c.products === 1 ? "product is" : "products are"} ready for visual search.</p>
                  {c.searchable_products < c.products && <div className="mt-3"><Progress value={c.searchable_products / c.products} label="Searchable products" /></div>}
                  {c.images_failed > 0 && <p className="mt-3 text-sm text-muted">{c.images_failed} {c.images_failed === 1 ? "image" : "images"} could not be loaded{pendingImgs > 0 ? `, ${pendingImgs} waiting` : ""}. <Link className="text-text underline underline-offset-4" href={`/business/${id}/products`}>Find them in Products</Link>.</p>}
                  {c.searchable_products < c.products && !jobActive(b.job) && <Button className="mt-4" variant="secondary" size="sm" busy={busy} onClick={() => void run(() => api.brand.embed(id), "Preparing the catalogue.").then((r) => r && d.reload())}>Prepare catalogue for visual search</Button>}
                </>
              )}
            </div>
            {anyJob && b.job && <div><p className="mb-3 text-[13px] text-muted">Latest job</p><JobCard job={b.job} canAct={false} onChanged={d.reload} /></div>}
          </section>
          <section aria-labelledby="pl-h" className="min-w-0 border-t border-hair pt-8 lg:col-span-2">
            <div className="mb-4 flex flex-wrap items-baseline justify-between gap-2"><h2 id="pl-h" className="text-[13px] font-medium text-muted">Placements</h2><Link href={`/business/${id}/placements`} className="text-sm text-muted transition-colors duration-150 hover:text-text">All placements</Link></div>
            {!place.data ? null : place.data.items.length === 0 ? <p className="text-sm text-muted">None yet. Your products appear here once a production identifies them and a verifier approves it.</p> : (
              <ul>{place.data.items.slice(0, 8).map((p) => (
                <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 border-b border-hair py-3 text-sm sm:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_6rem_8.5rem]">
                  <span className="min-w-0 truncate font-medium">{p.product?.title ?? "Brand only"}</span>
                  <span className="min-w-0 truncate text-muted">{p.show.title} · S{p.episode.season} E{p.episode.number}</span>
                  <span className="hidden text-right tabular-nums text-muted sm:block" title="An upper bound">{p.observed_seconds ? `up to ${fmtSeconds(p.observed_seconds)}` : ""}</span>
                  {p.status === "approved" ? <span className="justify-self-end"><ExactStamp small /></span> : <span className="text-muted">{p.status}</span>}
                </li>))}</ul>
            )}
          </section>
        </div>
      );
    }}</Gate>
  );
}

