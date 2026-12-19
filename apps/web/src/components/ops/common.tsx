"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { Field, Select } from "@/components/ui";
import { epLabel, EPISODE_CAP, type OpsEpisode } from "@/lib/ops/episodes";
import { humanize } from "@/lib/work/format";
import { Badge } from "../work/kit";
import { statusTone } from "../work/studio/show";

export const EpisodeStatus = ({ status }: { status: OpsEpisode["status"] }) => <Badge tone={statusTone(status)}>{humanize(status)}</Badge>;

export function EpisodeSelect({ episodes, total, value, onChange, label = "Episode" }: { episodes: OpsEpisode[]; total: number; value: string | null; onChange: (id: string | null) => void; label?: string }) {
  return (
    <div className="grid gap-1">
      <Field label={label}><Select value={value ?? ""} onChange={(e) => onChange(e.target.value || null)}><option value="">Choose an episode</option>{episodes.map((e) => <option key={e.id} value={e.id}>{epLabel(e)} ({humanize(e.status)})</option>)}</Select></Field>
      {total > EPISODE_CAP && <p className="text-xs text-muted">Showing the first {EPISODE_CAP} of {total} episodes. Use the Content Library to find the rest.</p>}
    </div>
  );
}

/** A labelled number with a link, for dense overview rows. */
export const Row = ({ href, children, right }: { href?: string; children: ReactNode; right?: ReactNode }) => (
  <li className="flex flex-wrap items-center justify-between gap-3 border-b border-hair py-3 text-sm">
    <div className="min-w-0">{href ? <Link href={href} className="font-medium underline-offset-4 hover:underline">{children}</Link> : children}</div>{right}
  </li>
);
