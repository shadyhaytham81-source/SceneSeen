"use client";
import { useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { api } from "@/lib/api";
import { useData } from "@/lib/use-data";

import { opsApi } from "./api";
import type { OpsEpisodeRow } from "./types";
export type OpsEpisode = OpsEpisodeRow;
export const EPISODE_CAP = 100;

/** "Show · S1 E2 Title"; a movie or standalone video is just its title. */
export function epLabel(e: { show_title: string; show_kind: string; season: number; number: number; title: string }): string {
  if (e.show_kind !== "series") return e.title && e.title !== e.show_title ? `${e.show_title} · ${e.title}` : e.show_title;
  return `${e.show_title} · S${e.season} E${e.number}${e.title ? ` ${e.title}` : ""}`;
}

/** Every episode on the platform (first 100), across organisations. */
export function useEpisodes(status?: string) {
  return useData(() => opsApi.episodes({ status: status || undefined, limit: EPISODE_CAP, offset: 0 }), [status]);
}

/** The chosen episode lives in the address (?episode=), so a page can be linked and reloaded. */
export function useEpisodeParam(): [string | null, (id: string | null) => void] {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const id = sp.get("episode");
  const set = useCallback((v: string | null) => router.replace(v ? `${path}?episode=${encodeURIComponent(v)}` : path), [router, path]);
  return [id, set];
}

/** "2 min 05 s" between two instants; the end defaults to now. Never negative. */
export function elapsed(from: string, to?: string | null, now = Date.now()): string {
  const s = Math.max(0, Math.round(((to ? new Date(to).getTime() : now) - new Date(from).getTime()) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), x = s % 60;
  return h ? `${h} h ${String(m).padStart(2, "0")} min` : m ? `${m} min ${String(x).padStart(2, "0")} s` : `${x} s`;
}

/** Workspace detail (object counts, publication, rights) for each episode that has been analysed or published. One request each. */
export function useEpisodeDetails(episodes: OpsEpisode[] | undefined) {
  const ids = (episodes ?? []).filter((e) => e.status !== "draft").slice(0, 40).map((e) => e.id);
  return useData(async () => {
    const rows = await Promise.allSettled(ids.map((id) => api.studio.episode(id)));
    return new Map(rows.flatMap((r) => (r.status === "fulfilled" ? [[r.value.id, r.value] as const] : [])));
  }, [ids.join(",")]);
}
