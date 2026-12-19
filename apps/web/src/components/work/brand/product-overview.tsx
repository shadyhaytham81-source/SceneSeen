"use client";
import Link from "next/link";
import type { BrandPlacement, BrandProduct, BrandReport, Counts } from "@sceneseen/api-client";
import { btn, ExactStamp } from "@/components/ui";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";
import { fmtInt, presetRange } from "@/lib/work/format";
import { clock, onScreen } from "@/lib/work/screen-time";
import { DL, Gate, Modal, Pic } from "../kit";
import { Runtime, Still } from "./credits";

export function ProductOverview({ brand, selected, onClose }: { brand: string; selected: BrandProduct | null; onClose: () => void }) {
  return (
    <Modal open={selected !== null} onClose={onClose} title={selected?.title ?? "Product"} wide>
      {selected && <OverviewContent key={brand + ":" + selected.id} brand={brand} selected={selected} />}
    </Modal>
  );
}

function OverviewContent({ brand, selected }: { brand: string; selected: BrandProduct }) {
  const product = selected.id;
  const credits = useData(() => api.brand.placements(brand), [brand, product]);
  const report = useData(() => api.brand.report(brand, { ...presetRange(30), product_id: product }), [brand, product]);
  const images = [...new Set([selected.image_url, ...selected.images].filter((url): url is string => !!url))];
  return (
    <div className="grid gap-6 pb-2">
      <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,13rem)_1fr]">
        <Pic src={images[0]} alt={selected.title} className="aspect-square w-full rounded-xl" />
        <div className="grid gap-4">
          <DL items={[
            ["Price", selected.price === null ? "No price listed" : `${selected.price} ${selected.currency}`],
            ["Availability", selected.available ? "In stock" : "Out of stock"],
            ["SKU", selected.sku || "No SKU"],
          ]} />
          {selected.description && <p className="whitespace-pre-line text-sm text-muted">{selected.description}</p>}
          <Link href={`/business/${brand}/products/${product}`} className={btn("secondary") + " justify-self-start"}>Edit product</Link>
        </div>
      </div>
      {images.length > 1 && <ul aria-label="More product photos" className="flex gap-2 overflow-auto">
        {images.slice(1).map((url, i) => <li key={url} className="size-20 shrink-0"><Pic src={url} alt={`${selected.title}, photo ${i + 2}`} className="size-full rounded-lg" /></li>)}
      </ul>}
      <section aria-label="Verified screen appearances" className="grid gap-3 border-t border-hair pt-5">
        <h3 className="title text-lg">Verified screen appearances</h3>
        <Gate {...credits} retry={credits.reload}>{({ items }) => <Appearances rows={productAppearances(items, product)} />}</Gate>
      </section>
      <section aria-label="Product engagement" className="grid gap-3 border-t border-hair pt-5">
        <h3 className="title text-lg">Engagement · last 30 days</h3>
        <Gate {...report} retry={report.reload}>{(data) => <Engagement data={data} />}</Gate>
      </section>
    </div>
  );
}

export function productAppearances(rows: BrandPlacement[], product: string) {
  return rows.filter((row) => row.status === "approved" && row.product?.id === product);
}

function Appearances({ rows }: { rows: BrandPlacement[] }) {
  if (!rows.length) return <p className="text-sm text-muted">No verified appearances in published scenes yet. Credits appear here after a production verifies and publishes this product.</p>;
  return (
    <>
      <ol className="grid gap-4 sm:grid-cols-2">
        {rows.map((row) => <li key={row.id} className="grid content-start gap-2">
          <Still p={row} />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Link href={`/episodes/${row.episode.id}`} className="font-medium underline-offset-2 hover:underline">{row.show.title}{row.show.kind === "series" ? ` · S${row.episode.season} E${row.episode.number}` : ""}</Link>
            <ExactStamp small />
          </div>
          {row.episode.title && <p className="text-sm text-muted">{row.episode.title}</p>}
          {!!row.spans?.length && <div className="grid gap-2">
            {!!row.duration && <Runtime spans={row.spans} duration={row.duration} label="Where the product appears in the episode" />}
            <p className="text-xs tabular-nums text-muted">{row.spans.map(([start, end]) => `${clock(start)}–${clock(end)}`).join(", ")}</p>
          </div>}
          {row.observed_seconds != null && <p className="text-xs tabular-nums text-muted">Up to {onScreen(row.observed_seconds)} on screen</p>}
        </li>)}
      </ol>
      <p className="text-xs text-muted">Timing is estimated from the shots in each verified appearance.</p>
    </>
  );
}

function Engagement({ data }: { data: BrandReport }) {
  return (
    <>
      {data.demo && <p className="text-sm text-muted">Demo activity</p>}
      <EventCounts counts={data.engagement} />
      <details className="grid gap-3 rounded-xl border border-hair p-3">
        <summary className="cursor-pointer font-medium text-teal">Similar recommendations</summary>
        <p className="my-2 text-sm text-muted">Activity from AI recommendations that viewers saw as alternatives.</p>
        <EventCounts counts={data.engagement_similar} />
      </details>
    </>
  );
}

function EventCounts({ counts }: { counts: Counts }) {
  const stats = [
    ["Times shown", counts.impression],
    ["Product views", counts.product_view],
    ["Saves", counts.save],
    ["Shop visits", counts.store_click],
  ] as const;
  if (!stats.some(([, value]) => value > 0)) return <p className="text-sm text-muted">No activity recorded in this period.</p>;
  return <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">{stats.map(([label, value]) => (
    <div key={label}><dt className="text-xs text-muted">{label}</dt><dd className="num text-lg font-semibold">{fmtInt(value)}</dd></div>
  ))}</dl>;
}
